#!/usr/bin/env bash
set -euo pipefail

DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
RUN_ID="$(cat /proc/sys/kernel/random/uuid)"
PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"
TOKEN_A="$(cat /proc/sys/kernel/random/uuid)"
TOKEN_B="$(cat /proc/sys/kernel/random/uuid)"
ORDER_A=""
ORDER_B=""
FIRST_PID=""
SECOND_PID=""
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp/opencode}/reconciliation-concurrency.XXXXXXXX")"
db() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq "$@"; }

cleanup() {
  local exit_code=$? count expected=0 has_session
  trap - EXIT
  if [[ -n "$FIRST_PID" ]]; then kill "$FIRST_PID" 2>/dev/null || true; wait "$FIRST_PID" 2>/dev/null || true; fi
  if [[ -n "$SECOND_PID" ]]; then kill "$SECOND_PID" 2>/dev/null || true; wait "$SECOND_PID" 2>/dev/null || true; fi
  [[ -n "$ORDER_A" ]] && expected=$((expected + 1))
  [[ -n "$ORDER_B" ]] && expected=$((expected + 1))
  count="$(db -c "SELECT count(*) FROM public.order_items WHERE product_id = '$PRODUCT_ID'::uuid;")" || { echo "Preserve fixture product $PRODUCT_ID" >&2; exit 1; }
  has_session="$(db -c "SELECT EXISTS (SELECT 1 FROM public.orders o JOIN public.order_items i ON i.order_id = o.id WHERE i.product_id = '$PRODUCT_ID'::uuid AND o.stripe_checkout_session_id IS NOT NULL);")" || { echo "Preserve fixture product $PRODUCT_ID" >&2; exit 1; }
  if [[ "$count" != "$expected" || "$has_session" != f ]]; then
    echo "Unexpected fixture state; preserve product $PRODUCT_ID" >&2
    exit_code=1
  elif ! db -c "BEGIN; DELETE FROM public.orders WHERE id IN (NULLIF('$ORDER_A', '')::uuid, NULLIF('$ORDER_B', '')::uuid); DELETE FROM public.products WHERE id = '$PRODUCT_ID'::uuid; COMMIT;"; then
    echo "Fixture cleanup failed; preserve product $PRODUCT_ID" >&2
    exit_code=1
  fi
  rm -rf "$TEMP_DIR"
  exit "$exit_code"
}
trap cleanup EXIT

# Only fixtures from this test may have this priority; never claim an existing order.
[[ "$(db -c "SELECT count(*) FROM public.orders WHERE status IN ('pending_payment', 'payment_failed') AND reconciliation_after < '1901-01-01'::timestamptz;")" == 0 ]] || { echo "Unexpected existing queue priority" >&2; exit 1; }
db -c "INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active) VALUES ('$PRODUCT_ID', 'reconcile-concurrency-$RUN_ID', 'Test Bible', 'Test', 'Test', 3300, 2, true);"
ORDER_A="$(db -c "SELECT public.create_checkout_order('$PRODUCT_ID'::uuid, 1, encode(sha256(convert_to('$RUN_ID-a', 'UTF8')), 'hex'), 472, NULL)->>'order_id';")"
ORDER_B="$(db -c "SELECT public.create_checkout_order('$PRODUCT_ID'::uuid, 1, encode(sha256(convert_to('$RUN_ID-b', 'UTF8')), 'hex'), 472, NULL)->>'order_id';")"
db -c "UPDATE public.orders SET created_at = now() - interval '1 hour', reconciliation_after = '1900-01-01'::timestamptz WHERE id = '$ORDER_A'::uuid;
  UPDATE public.orders SET created_at = now() - interval '1 hour', reconciliation_after = '1900-01-02'::timestamptz WHERE id = '$ORDER_B'::uuid;"

LOCK_KEY="reconcile-concurrency:$RUN_ID"
db -c "BEGIN; SELECT pg_advisory_xact_lock(hashtextextended('$LOCK_KEY', 0)); SELECT order_id FROM public.claim_checkout_reconciliation('$TOKEN_A'::uuid, 1); SELECT pg_sleep(3); COMMIT;" >"$TEMP_DIR/first" &
FIRST_PID=$!
LOCKED=false
for ((i = 0; i < 100; i++)); do
  if [[ "$(db -c "SELECT pg_try_advisory_xact_lock(hashtextextended('$LOCK_KEY', 0));")" == f ]]; then LOCKED=true; break; fi
  sleep 0.05
done
[[ "$LOCKED" == true ]] || { echo "Synchronization lock was not acquired" >&2; exit 1; }
db -c "SELECT order_id FROM public.claim_checkout_reconciliation('$TOKEN_B'::uuid, 1);" >"$TEMP_DIR/second" &
SECOND_PID=$!
wait "$FIRST_PID"; FIRST_PID=""
wait "$SECOND_PID"; SECOND_PID=""

CLAIM_A="$(grep -E '^[0-9a-f-]{36}$' "$TEMP_DIR/first")"
CLAIM_B="$(grep -E '^[0-9a-f-]{36}$' "$TEMP_DIR/second")"
[[ "$CLAIM_A" != "$CLAIM_B" ]]
[[ "$CLAIM_A" == "$ORDER_A" || "$CLAIM_A" == "$ORDER_B" ]]
[[ "$CLAIM_B" == "$ORDER_A" || "$CLAIM_B" == "$ORDER_B" ]]
[[ "$(db -c "SELECT count(*) FROM public.orders WHERE id IN ('$ORDER_A'::uuid, '$ORDER_B'::uuid) AND reconciliation_claim_token IS NOT NULL AND status = 'pending_payment';")" == 2 ]]
[[ "$(db -c "SELECT stock FROM public.products WHERE id = '$PRODUCT_ID'::uuid;")" == 2 ]]
[[ "$(db -c "SELECT count(*) FROM public.stock_reservations WHERE order_id IN ('$ORDER_A'::uuid, '$ORDER_B'::uuid) AND status = 'active';")" == 2 ]]
echo "PASS: Concurrent reconcilers claim different orders and leave stock unchanged."
