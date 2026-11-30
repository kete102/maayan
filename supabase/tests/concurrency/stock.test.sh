#!/usr/bin/env bash

set -euo pipefail

# =========================================================
# Configuration
# =========================================================

DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"

RUN_ID="$(cat /proc/sys/kernel/random/uuid)"

PRODUCT_ID="$RUN_ID"
PRODUCT_SLUG="test-concurrency-stock-$RUN_ID"

FIRST_TOKEN="test-stock-first-$RUN_ID"
SECOND_TOKEN="test-stock-second-$RUN_ID"

APP_A="stock-a-$RUN_ID"
APP_B="stock-b-$RUN_ID"

TEMP_DIR="$(mktemp -d)"

FIRST_LOG="$TEMP_DIR/first.log"
SECOND_LOG="$TEMP_DIR/second.log"

FIRST_PID=""
SECOND_PID=""

db() {
  psql "$DB_URL" \
    -X \
    -qAt \
    -v ON_ERROR_STOP=1 \
    "$@"
}

fail() {
  echo "FAIL: $1" >&2

  if [[ -f "$FIRST_LOG" ]]; then
    cat "$FIRST_LOG" >&2
  fi

  if [[ -f "$SECOND_LOG" ]]; then
    cat "$SECOND_LOG" >&2
  fi

  exit 1
}

# =========================================================
# Cleanup
# =========================================================

cleanup() {
  local exit_code=$?

  trap - EXIT
  set +e

  if [[ -n "$FIRST_PID" ]]; then
    kill "$FIRST_PID" 2>/dev/null
    wait "$FIRST_PID" 2>/dev/null
  fi

  if [[ -n "$SECOND_PID" ]]; then
    kill "$SECOND_PID" 2>/dev/null
    wait "$SECOND_PID" 2>/dev/null
  fi

  db <<SQL
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE application_name IN ('$APP_A', '$APP_B')
  AND pid <> pg_backend_pid();

BEGIN;

DELETE FROM public.stock_reservations
WHERE order_id IN (
  SELECT id
  FROM public.orders
  WHERE access_token_hash IN (
    '$FIRST_TOKEN',
    '$SECOND_TOKEN'
  )
);

DELETE FROM public.order_items
WHERE order_id IN (
  SELECT id
  FROM public.orders
  WHERE access_token_hash IN (
    '$FIRST_TOKEN',
    '$SECOND_TOKEN'
  )
);

DELETE FROM public.orders
WHERE access_token_hash IN (
  '$FIRST_TOKEN',
  '$SECOND_TOKEN'
);

DELETE FROM public.products
WHERE id = '$PRODUCT_ID'
  AND slug = '$PRODUCT_SLUG';

COMMIT;
SQL

  local cleanup_status=$?

  rm -rf "$TEMP_DIR"

  if [[ "$cleanup_status" -ne 0 ]]; then
    echo "FAIL: Database cleanup failed" >&2
    exit 1
  fi

  exit "$exit_code"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# =========================================================
# Fixture
# =========================================================

echo "Creating stock concurrency fixture..."

db <<SQL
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
  '$PRODUCT_SLUG',
  'Concurrency Test Bible',
  'Test product',
  'Product for concurrency testing',
  3300,
  1,
  true
);
SQL

# =========================================================
# Transaction A
# =========================================================

echo "Starting transaction A..."

PGAPPNAME="$APP_A" db >"$FIRST_LOG" 2>&1 <<SQL &
BEGIN;

SET LOCAL statement_timeout = '30s';

SELECT public.create_checkout_order(
  '$PRODUCT_ID',
  1,
  '$FIRST_TOKEN',
  495,
  NULL
);

SELECT pg_sleep(10);

COMMIT;
SQL

FIRST_PID=$!

# Wait until transaction A has created its reservation
# and is holding the transaction open.

FIRST_READY=false

for ((i = 0; i < 50; i++)); do
  READY="$(db -c "
    SELECT EXISTS (
      SELECT 1
      FROM pg_stat_activity
      WHERE application_name = '$APP_A'
        AND wait_event = 'PgSleep'
    );
  ")"

  if [[ "$READY" == "t" ]]; then
    FIRST_READY=true
    break
  fi

  sleep 0.1
done

[[ "$FIRST_READY" == "true" ]] ||
  fail "Transaction A did not become ready"

echo "Transaction A is holding the stock lock."

# =========================================================
# Transaction B
# =========================================================

echo "Starting transaction B..."

PGAPPNAME="$APP_B" db >"$SECOND_LOG" 2>&1 <<SQL &
BEGIN;

SET LOCAL statement_timeout = '30s';

SELECT public.create_checkout_order(
  '$PRODUCT_ID',
  1,
  '$SECOND_TOKEN',
  495,
  NULL
);

COMMIT;
SQL

SECOND_PID=$!

# =========================================================
# Verify actual lock contention
# =========================================================

BLOCKED=false

for ((i = 0; i < 50; i++)); do
  IS_BLOCKED="$(db -c "
    SELECT EXISTS (
      SELECT 1
      FROM pg_stat_activity AS b
      JOIN pg_stat_activity AS a
        ON a.pid = ANY(pg_blocking_pids(b.pid))
      WHERE b.application_name = '$APP_B'
        AND a.application_name = '$APP_A'
        AND b.wait_event_type = 'Lock'
    );
  ")"

  if [[ "$IS_BLOCKED" == "t" ]]; then
    BLOCKED=true
    break
  fi

  sleep 0.1
done

[[ "$BLOCKED" == "true" ]] ||
  fail "Transaction B was not blocked by transaction A"

echo "PASS: Transaction B is blocked by transaction A."

# =========================================================
# Wait for both transactions
# =========================================================

if ! wait "$FIRST_PID"; then
  fail "Transaction A should succeed"
fi

FIRST_PID=""

echo "PASS: Transaction A committed successfully."

if wait "$SECOND_PID"; then
  SECOND_PID=""
  fail "Transaction B should have failed"
fi

SECOND_PID=""

grep -q "Insufficient stock" "$SECOND_LOG" ||
  fail "Transaction B failed for an unexpected reason"

echo "PASS: Transaction B rejected due to insufficient stock."

# =========================================================
# Verify final database state
# =========================================================

RESULT="$(
  db <<SQL
SELECT
  (
    SELECT stock
    FROM public.products
    WHERE id = '$PRODUCT_ID'
  ) = 1

  AND (
    SELECT count(*)
    FROM public.orders
    WHERE access_token_hash = '$FIRST_TOKEN'
      AND status = 'pending_payment'
  ) = 1

  AND (
    SELECT count(*)
    FROM public.orders
    WHERE access_token_hash = '$SECOND_TOKEN'
  ) = 0

  AND (
    SELECT count(*)
    FROM public.order_items
    WHERE product_id = '$PRODUCT_ID'
  ) = 1

  AND (
    SELECT count(*)
    FROM public.stock_reservations
    WHERE product_id = '$PRODUCT_ID'
  ) = 1

  AND (
    SELECT COALESCE(sum(quantity), 0)
    FROM public.stock_reservations
    WHERE product_id = '$PRODUCT_ID'
      AND status = 'active'
  ) = 1;
SQL
)"

[[ "$RESULT" == "t" ]] ||
  fail "Unexpected final database state"

echo "PASS: Final database state is consistent."
echo "PASS: No stock overselling detected."
echo "Stock concurrency test passed."
