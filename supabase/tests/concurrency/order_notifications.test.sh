#!/usr/bin/env bash
set -euo pipefail

DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
RUN_ID="$(cat /proc/sys/kernel/random/uuid)"
PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"
TOKEN_A="$(cat /proc/sys/kernel/random/uuid)"
TOKEN_B="$(cat /proc/sys/kernel/random/uuid)"
ORDER_ID=""
FIRST_PID=""
SECOND_PID=""
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp/opencode}/order-notifications.XXXXXXXX")"
db() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq "$@"; }

cleanup() {
  local exit_code=$? count expected=0 has_session
  trap - EXIT
  if [[ -n "$FIRST_PID" ]]; then kill "$FIRST_PID" 2>/dev/null || true; wait "$FIRST_PID" 2>/dev/null || true; fi
  if [[ -n "$SECOND_PID" ]]; then kill "$SECOND_PID" 2>/dev/null || true; wait "$SECOND_PID" 2>/dev/null || true; fi
  [[ -n "$ORDER_ID" ]] && expected=1
  count="$(db -c "SELECT count(*) FROM public.order_items WHERE product_id = '$PRODUCT_ID'::uuid;")" || { echo "Preserve fixture product $PRODUCT_ID" >&2; exit 1; }
  has_session="$(db -c "SELECT EXISTS (SELECT 1 FROM public.orders o JOIN public.order_items i ON i.order_id = o.id WHERE i.product_id = '$PRODUCT_ID'::uuid AND o.stripe_checkout_session_id IS NOT NULL);")" || { echo "Preserve fixture product $PRODUCT_ID" >&2; exit 1; }
  if [[ "$count" != "$expected" || "$has_session" != f ]]; then
    echo "Unexpected fixture state; preserve product $PRODUCT_ID" >&2
    exit_code=1
  elif ! db -c "BEGIN; DELETE FROM public.orders WHERE id = NULLIF('$ORDER_ID', '')::uuid; DELETE FROM public.products WHERE id = '$PRODUCT_ID'::uuid; COMMIT;"; then
    echo "Fixture cleanup failed; preserve product $PRODUCT_ID" >&2
    exit_code=1
  fi
  rm -rf "$TEMP_DIR"
  exit "$exit_code"
}
trap cleanup EXIT

[[ "$(db -c "SELECT count(*) FROM public.order_notification_outbox WHERE status = 'pending' AND next_attempt_at < '1901-01-01'::timestamptz;")" == 0 ]] || { echo "Unexpected existing notification priority" >&2; exit 1; }
db -c "INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('$PRODUCT_ID', 'email-concurrency-$RUN_ID', 'Test Bible', 'Test', 'Test', 3300, 1, true);"
ORDER_ID="$(db -c "SELECT public.create_checkout_order('$PRODUCT_ID'::uuid, 1, encode(sha256(convert_to('$RUN_ID', 'UTF8')), 'hex'), 472, NULL)->>'order_id';")"
[[ "$(db -c "SELECT public.consume_reservation('$ORDER_ID'::uuid);")" == paid ]]
db -c "UPDATE public.order_notification_outbox SET next_attempt_at = CASE WHEN kind = 'customer_confirmation' THEN '1900-01-01'::timestamptz ELSE '1900-01-02'::timestamptz END WHERE order_id = '$ORDER_ID'::uuid;"

LOCK_KEY="email-concurrency:$RUN_ID"
db -c "BEGIN; SELECT pg_advisory_xact_lock(hashtextextended('$LOCK_KEY', 0)); SELECT notification_id FROM public.claim_order_notifications('$TOKEN_A'::uuid, 1); SELECT pg_sleep(3); COMMIT;" >"$TEMP_DIR/first" &
FIRST_PID=$!
LOCKED=false
for ((i = 0; i < 100; i++)); do
  if [[ "$(db -c "SELECT pg_try_advisory_xact_lock(hashtextextended('$LOCK_KEY', 0));")" == f ]]; then LOCKED=true; break; fi
  sleep 0.05
done
[[ "$LOCKED" == true ]] || { echo "Synchronization lock was not acquired" >&2; exit 1; }
db -c "SELECT notification_id FROM public.claim_order_notifications('$TOKEN_B'::uuid, 1);" >"$TEMP_DIR/second" &
SECOND_PID=$!
wait "$FIRST_PID"; FIRST_PID=""
wait "$SECOND_PID"; SECOND_PID=""

CLAIM_A="$(grep -E '^[0-9a-f-]{36}$' "$TEMP_DIR/first")"
CLAIM_B="$(grep -E '^[0-9a-f-]{36}$' "$TEMP_DIR/second")"
[[ "$CLAIM_A" != "$CLAIM_B" ]]
[[ "$(db -c "SELECT count(*) FROM public.order_notification_outbox WHERE order_id = '$ORDER_ID'::uuid AND id IN ('$CLAIM_A'::uuid, '$CLAIM_B'::uuid) AND claim_token IS NOT NULL AND status = 'pending';")" == 2 ]]
echo "PASS: Concurrent notification workers claim distinct messages."
