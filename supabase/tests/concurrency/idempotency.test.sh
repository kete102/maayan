#!/usr/bin/env bash

set -euo pipefail

DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"

TMP_DIR="$(mktemp -d)"

query() {
  psql "$DATABASE_URL" \
    -X -q -t -A \
    -v ON_ERROR_STOP=1 \
    -c "$1"
}

PRODUCT_ID="$(query "SELECT gen_random_uuid();")"
ATTEMPT_ID="$(query "SELECT gen_random_uuid();")"

ACCESS_TOKEN_HASH="$(printf '%s' "$ATTEMPT_ID" | sha256sum | cut -d ' ' -f 1)"
REQUEST_HASH="$(printf '%s' "$PRODUCT_ID" | sha256sum | cut -d ' ' -f 1)"

cleanup() {
  query "
        BEGIN;

        DELETE FROM public.stock_reservations
        WHERE product_id = '$PRODUCT_ID';

        DELETE FROM public.order_items
        WHERE product_id = '$PRODUCT_ID';

        DELETE FROM public.orders
        WHERE checkout_attempt_id = '$ATTEMPT_ID';

        DELETE FROM public.products
        WHERE id = '$PRODUCT_ID';

        COMMIT;
    " >/dev/null

  rm -rf "$TMP_DIR"
}

trap cleanup EXIT

echo "Creating idempotency test fixtures..."

query "
    INSERT INTO public.products (
        id,
        slug,
        name,
        short_description,
        description,
        price_cents,
        stock,
        active
    )
    VALUES (
        '$PRODUCT_ID',
        'test-idempotency-$PRODUCT_ID',
        'Test Bible',
        'Test product',
        'Concurrent checkout test',
        3300,
        2,
        true
    );
"

CHECKOUT_SQL="
    SELECT public.create_idempotent_checkout_order(
        '$PRODUCT_ID'::uuid,
        2,
        '$ACCESS_TOKEN_HASH',
        944,
        '$ATTEMPT_ID'::uuid,
        '$REQUEST_HASH'
    );
"

echo "Starting concurrent checkout requests..."

# Request A keeps the transaction open after creating the order.
query "
    BEGIN;

    $CHECKOUT_SQL

    SELECT pg_sleep(3);

    COMMIT;
" >"$TMP_DIR/request-a.json" &

PID_A=$!

# Wait until request A holds the advisory lock.
LOCK_ACQUIRED=false

for ((i = 0; i < 100; i++)); do
  LOCK_AVAILABLE="$(query "
        SELECT pg_try_advisory_xact_lock(
            hashtextextended(
                'checkout:$ATTEMPT_ID',
                0
            )
        );
    ")"

  if [[ "$LOCK_AVAILABLE" == "f" ]]; then
    LOCK_ACQUIRED=true
    break
  fi

  sleep 0.05
done

if [[ "$LOCK_ACQUIRED" != "true" ]]; then
  wait "$PID_A" || true
  echo "FAIL: Request A did not acquire the expected lock"
  exit 1
fi

# Request B attempts to create the same checkout.
query "$CHECKOUT_SQL" \
  >"$TMP_DIR/request-b.json" &

PID_B=$!

FAILED=false

wait "$PID_A" || FAILED=true
wait "$PID_B" || FAILED=true

if [[ "$FAILED" == "true" ]]; then
  echo "FAIL: Concurrent checkout request failed"
  exit 1
fi

RESULT_A="$(grep '^{' "$TMP_DIR/request-a.json")"
RESULT_B="$(grep '^{' "$TMP_DIR/request-b.json")"

ORDER_A="$(echo "$RESULT_A" | jq -r '.order_id')"
ORDER_B="$(echo "$RESULT_B" | jq -r '.order_id')"

REUSED_A="$(echo "$RESULT_A" | jq -r '.reused')"
REUSED_B="$(echo "$RESULT_B" | jq -r '.reused')"

assert_equal() {
  local actual="$1"
  local expected="$2"
  local message="$3"

  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL: $message"
    echo "  Expected: $expected"
    echo "  Actual:   $actual"
    exit 1
  fi

  echo "PASS: $message"
}

echo ""
echo "Validating results..."

assert_equal \
  "$ORDER_A" \
  "$ORDER_B" \
  "Both requests return the same order"

assert_equal \
  "$REUSED_A" \
  "false" \
  "First request creates the order"

assert_equal \
  "$REUSED_B" \
  "true" \
  "Second request reuses the order"

ORDER_COUNT="$(query "
    SELECT count(*)
    FROM public.orders
    WHERE checkout_attempt_id = '$ATTEMPT_ID';
")"

assert_equal \
  "$ORDER_COUNT" \
  "1" \
  "Only one order exists"

RESERVATION_COUNT="$(query "
    SELECT count(*)
    FROM public.stock_reservations
    WHERE product_id = '$PRODUCT_ID'
        AND status = 'active';
")"

assert_equal \
  "$RESERVATION_COUNT" \
  "1" \
  "Only one active reservation exists"

RESERVED_QUANTITY="$(query "
    SELECT coalesce(sum(quantity), 0)
    FROM public.stock_reservations
    WHERE product_id = '$PRODUCT_ID'
        AND status = 'active';
")"

assert_equal \
  "$RESERVED_QUANTITY" \
  "2" \
  "Only two units are reserved"

ITEM_COUNT="$(query "
    SELECT count(*)
    FROM public.order_items
    WHERE order_id = '$ORDER_A';
")"

assert_equal \
  "$ITEM_COUNT" \
  "1" \
  "Only one order item exists"

PHYSICAL_STOCK="$(query "
    SELECT stock
    FROM public.products
    WHERE id = '$PRODUCT_ID';
")"

assert_equal \
  "$PHYSICAL_STOCK" \
  "2" \
  "Physical stock remains unchanged"

EXPIRATION_A="$(echo "$RESULT_A" | jq -r '.stripe_session_expires_at')"
EXPIRATION_B="$(echo "$RESULT_B" | jq -r '.stripe_session_expires_at')"

assert_equal \
  "$EXPIRATION_A" \
  "$EXPIRATION_B" \
  "Both requests share the same Stripe expiration"

echo ""
echo "All idempotency concurrency tests passed."
