#!/usr/bin/env bash
set -euo pipefail

# This test uses synthetic session IDs and talks only to local PostgreSQL.
DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
RUN_ID="$(cat /proc/sys/kernel/random/uuid)"
PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"
ATTEMPT_ID="$(cat /proc/sys/kernel/random/uuid)"
EVENT_ID="evt_local_fixture_$RUN_ID"
SESSION_ID="local_fixture_$RUN_ID"
ORDER_ID=""
FIRST_PID=""
SECOND_PID=""
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp/opencode}/webhook-concurrency.XXXXXXXX")"

db() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq "$@"; }
cleanup() {
  local exit_code=$? count
  trap - EXIT
  if [[ -n "$FIRST_PID" ]]; then kill "$FIRST_PID" 2>/dev/null || true; wait "$FIRST_PID" 2>/dev/null || true; fi
  if [[ -n "$SECOND_PID" ]]; then kill "$SECOND_PID" 2>/dev/null || true; wait "$SECOND_PID" 2>/dev/null || true; fi
  count="$(db -c "SELECT count(*) FROM public.order_items WHERE product_id = '$PRODUCT_ID'::uuid;")" || {
    echo "Could not verify fixtures; preserve product $PRODUCT_ID" >&2
    exit 1
  }
  if [[ ( -n "$ORDER_ID" && "$count" != 1 ) || ( -z "$ORDER_ID" && "$count" != 0 ) ]]; then
    echo "Unexpected fixture state; preserve product $PRODUCT_ID" >&2
    exit_code=1
  elif ! db -c "BEGIN;
      DELETE FROM public.stripe_events WHERE id = '$EVENT_ID';
      DELETE FROM public.orders WHERE id = NULLIF('$ORDER_ID', '')::uuid
        AND stripe_checkout_session_id IS NOT DISTINCT FROM '$SESSION_ID';
      DELETE FROM public.products WHERE id = '$PRODUCT_ID'::uuid;
      COMMIT;"; then
    echo "Fixture cleanup failed; preserve product $PRODUCT_ID" >&2
    exit_code=1
  fi
  rm -rf "$TEMP_DIR"
  exit "$exit_code"
}
trap cleanup EXIT

db -c "INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
  VALUES ('$PRODUCT_ID', 'webhook-concurrency-$RUN_ID', 'Test Bible', 'Test', 'Test', 3300, 2, true);"
ORDER_ID="$(db -c "SELECT public.create_idempotent_checkout_order(
  '$PRODUCT_ID'::uuid, 2, repeat('a',64), 472, '$ATTEMPT_ID'::uuid, repeat('b',64),
  '{\"firstName\":\"Test\",\"lastName\":\"Customer\",\"email\":\"test@example.com\",\"phone\":\"+34600000000\"}'::jsonb,
  '{\"addressLine1\":\"Test 1\",\"city\":\"Madrid\",\"province\":\"Madrid\",\"postalCode\":\"28001\",\"country\":\"ES\"}'::jsonb
  )->>'order_id';")"
db -c "UPDATE public.orders SET stripe_checkout_session_id = '$SESSION_ID' WHERE id = '$ORDER_ID'::uuid;
  SELECT public.register_stripe_event_attempt('$EVENT_ID', 'checkout.session.completed');"

PROCESS_SQL="SELECT public.process_stripe_checkout_event('$EVENT_ID', 'checkout.session.completed', '$ORDER_ID'::uuid, '$SESSION_ID', 7072, 'eur', 'paid', 'pi_local_fixture_$RUN_ID');"
LOCK_KEY="webhook-concurrency:$RUN_ID"
db -c "BEGIN; SELECT pg_advisory_xact_lock(hashtextextended('$LOCK_KEY', 0)); $PROCESS_SQL SELECT pg_sleep(3); COMMIT;" >"$TEMP_DIR/first" &
FIRST_PID=$!

LOCKED=false
for ((i = 0; i < 100; i++)); do
  if [[ "$(db -c "SELECT pg_try_advisory_xact_lock(hashtextextended('$LOCK_KEY', 0));")" == f ]]; then LOCKED=true; break; fi
  sleep 0.05
done
if [[ "$LOCKED" != true ]]; then echo "Event test could not acquire its synchronization lock" >&2; exit 1; fi

db -c "$PROCESS_SQL" >"$TEMP_DIR/second" &
SECOND_PID=$!
wait "$FIRST_PID"; FIRST_PID=""
wait "$SECOND_PID"; SECOND_PID=""

[[ "$(grep -c '^paid$' "$TEMP_DIR/first")" == 1 ]]
[[ "$(grep -c '^already_processed$' "$TEMP_DIR/second")" == 1 ]]
[[ "$(db -c "SELECT stock FROM public.products WHERE id = '$PRODUCT_ID'::uuid;")" == 0 ]]
[[ "$(db -c "SELECT count(*) FROM public.stock_reservations WHERE order_id = '$ORDER_ID'::uuid AND status = 'consumed';")" == 1 ]]
[[ "$(db -c "SELECT count(*) FROM public.stripe_events WHERE id = '$EVENT_ID' AND processed_at IS NOT NULL;")" == 1 ]]
echo "PASS: Concurrent deliveries process one event and consume stock exactly once."
