#!/usr/bin/env bash

set -euo pipefail

BASE_URL="http://localhost:3000"
DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"

TEMP_DIR="$(mktemp -d)"
COOKIE_FILE="$TEMP_DIR/cookies.txt"
RESPONSE_FILE="$TEMP_DIR/response.json"

RUN_ID="$(cat /proc/sys/kernel/random/uuid)"
PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"
EMPTY_PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"
UNKNOWN_PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"

USED_ORDER_ID=""

EMAIL_PREFIX="checkout-test-$RUN_ID"

EXPIRED_CODE="TEST-EXPIRED-$RUN_ID"
USED_CODE="TEST-USED-$RUN_ID"
INVALID_CODE="TEST-INVALID-$RUN_ID"

PASSED=0
FAILED=0

db() {
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq "$@"
}

# =====================================================
# Cleanup
# =====================================================

cleanup() {
  local exit_code=$?
  local unexpected_orders

  trap - EXIT

  echo
  echo "Cleaning up test fixtures..."

  unexpected_orders="$(db -c "
    SELECT count(DISTINCT o.id)
    FROM public.orders o
    JOIN public.order_items oi ON oi.order_id = o.id
    WHERE oi.product_id IN ('$PRODUCT_ID', '$EMPTY_PRODUCT_ID')
      AND o.id IS DISTINCT FROM NULLIF('$USED_ORDER_ID', '')::uuid;
  ")" || {
    echo "WARNING: Could not verify persisted orders."
    echo "Fixture data preserved. Run ID: $RUN_ID"
    rm -rf "$TEMP_DIR"
    exit 1
  }

  if [[ "$unexpected_orders" != "0" ]]; then
    echo "WARNING: Unexpected orders detected."
    echo "Fixtures preserved for safe reconciliation."
    echo "Run ID: $RUN_ID"
    echo "Product ID: $PRODUCT_ID"

    db -c "
      SELECT DISTINCT
        o.id,
        o.status,
        o.stripe_checkout_session_id
      FROM public.orders o
      JOIN public.order_items oi ON oi.order_id = o.id
      WHERE oi.product_id IN ('$PRODUCT_ID', '$EMPTY_PRODUCT_ID')
        AND o.id IS DISTINCT FROM NULLIF('$USED_ORDER_ID', '')::uuid;
    " || true

    rm -rf "$TEMP_DIR"
    exit 1
  fi

  if ! db -c "
    BEGIN;

    DELETE FROM public.waitlist
    WHERE user_email LIKE '${EMAIL_PREFIX}-%@example.com';

    DELETE FROM public.stock_reservations
    WHERE order_id = NULLIF('$USED_ORDER_ID', '')::uuid;

    DELETE FROM public.order_items
    WHERE order_id = NULLIF('$USED_ORDER_ID', '')::uuid;

    DELETE FROM public.orders
    WHERE id = NULLIF('$USED_ORDER_ID', '')::uuid;

    DELETE FROM public.products
    WHERE id IN ('$PRODUCT_ID', '$EMPTY_PRODUCT_ID');

    COMMIT;
  "; then
    echo "WARNING: Fixture cleanup failed."
    echo "Run ID: $RUN_ID"
    exit_code=1
  else
    echo "Fixtures cleaned successfully."
  fi

  rm -rf "$TEMP_DIR"

  exit "$exit_code"
}

trap cleanup EXIT

# =====================================================
# Prepare product fixtures
# =====================================================

echo "Preparing product fixtures..."

db -c "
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
  VALUES
    (
      '$PRODUCT_ID',
      'checkout-test-$RUN_ID',
      'Test Bible',
      'Test short description',
      'Test description',
      3300,
      30,
      true
    ),
    (
      '$EMPTY_PRODUCT_ID',
      'checkout-empty-$RUN_ID',
      'Out of stock Bible',
      'Test short description',
      'Test description',
      3300,
      0,
      true
    );
"

# =====================================================
# Prepare discount fixtures
# =====================================================

echo "Preparing discount fixtures..."

db -c "
  INSERT INTO public.waitlist (
    user_email,
    user_name,
    user_last_name,
    privacy_accepted_at,
    discount_code,
    discount_code_expires_at
  )
  VALUES
    (
      '${EMAIL_PREFIX}-expired@example.com',
      'Test',
      'Customer',
      now(),
      '$EXPIRED_CODE',
      now() - interval '1 day'
    ),
    (
      '${EMAIL_PREFIX}-used@example.com',
      'Test',
      'Customer',
      now(),
      '$USED_CODE',
      now() + interval '1 day'
    );
"

# =====================================================
# Prepare used discount
# =====================================================

echo "Preparing used discount fixture..."

USED_ORDER_ID="$(
  db -c "
    SELECT public.create_checkout_order(
      p_product_id := '$PRODUCT_ID'::uuid,
      p_quantity := 1,
      p_access_token_hash := encode(
        sha256(convert_to('$RUN_ID-used', 'UTF8')),
        'hex'
      ),
      p_shipping_cents := 472,
      p_discount_code := '$USED_CODE'
    )->>'order_id';
  "
)"

if [[ -z "$USED_ORDER_ID" ]]; then
  echo "FAIL: Could not create used discount order."
  exit 1
fi

USED_ORDER_STATUS="$(
  db -c "
    SELECT public.consume_reservation(
      '$USED_ORDER_ID'::uuid
    );
  "
)"

if [[ "$USED_ORDER_STATUS" != "paid" ]]; then
  echo "FAIL: Could not prepare used discount fixture."
  echo "Order status: $USED_ORDER_STATUS"
  exit 1
fi

# =====================================================
# Verify discount fixtures
# =====================================================

echo "Verifying discount fixtures..."

EXPIRED_FIXTURE_VALID="$(
  db -c "
    SELECT EXISTS (
      SELECT 1
      FROM public.waitlist
      WHERE discount_code = '$EXPIRED_CODE'
        AND discount_code_expires_at <= now()
        AND discount_code_used_at IS NULL
        AND discount_code_reserved_order_id IS NULL
    );
  "
)"

USED_FIXTURE_VALID="$(
  db -c "
    SELECT EXISTS (
      SELECT 1
      FROM public.waitlist
      WHERE discount_code = '$USED_CODE'
        AND discount_code_expires_at > now()
        AND discount_code_used_at IS NOT NULL
        AND discount_code_used_order_id = '$USED_ORDER_ID'::uuid
        AND discount_code_reserved_order_id IS NULL
    );
  "
)"

if [[ "$EXPIRED_FIXTURE_VALID" != "t" ]]; then
  echo "FAIL: Invalid expired discount fixture."
  exit 1
fi

if [[ "$USED_FIXTURE_VALID" != "t" ]]; then
  echo "FAIL: Invalid used discount fixture."
  exit 1
fi

echo "PASS: Expired discount fixture"
echo "PASS: Used discount fixture"

# =====================================================
# Initialize checkout
# =====================================================

echo "Initializing checkout..."

curl --fail-with-body --silent --show-error \
  -X POST \
  -H "Origin: $BASE_URL" \
  -c "$COOKIE_FILE" \
  "$BASE_URL/api/checkout/initialize"

# =====================================================
# Build checkout payload
# =====================================================

build_payload() {
  local attempt_id="$1"
  local product_id="$2"
  local discount_code="${3:-}"

  jq -n \
    --arg attemptId "$attempt_id" \
    --arg productId "$product_id" \
    --arg discountCode "$discount_code" \
    --arg email "${EMAIL_PREFIX}-customer@example.com" \
    '{
      checkoutAttemptId: $attemptId,
      adultConfirmed: true,
      productId: $productId,
      quantity: 1,
      country: "ES",
      postalCode: "28001",
      customer: {
        firstName: "Test",
        lastName: "Customer",
        email: $email,
        phone: "+34600000000"
      },
      shippingAddress: {
        addressLine1: "Calle de prueba 10",
        addressLine2: "2A",
        city: "Madrid",
        province: "Madrid"
      }
    } + (
      if $discountCode != ""
      then {discountCode: $discountCode}
      else {}
      end
    )'
}

# =====================================================
# HTTP assertions
# =====================================================

assert_checkout_error() {
  local name="$1"
  local expected_status="$2"
  local expected_code="$3"
  local product_id="$4"
  local discount_code="${5:-}"

  local attempt_id
  local payload
  local actual_status
  local actual_code
  local order_count

  attempt_id="$(cat /proc/sys/kernel/random/uuid)"

  payload="$(build_payload \
    "$attempt_id" \
    "$product_id" \
    "$discount_code")"

  echo
  echo "Testing: $name"

  # Ensure the discount was not lost when building the payload.
  if [[ -n "$discount_code" ]]; then
    if ! jq -e \
      --arg expected "$discount_code" \
      '.discountCode == $expected' \
      <<<"$payload" >/dev/null; then

      echo "FAIL: Discount missing from checkout payload."
      FAILED=$((FAILED + 1))
      return 0
    fi
  fi

  actual_status="$(curl --silent --show-error \
    -X POST \
    -H "Origin: $BASE_URL" \
    -H "Content-Type: application/json" \
    -b "$COOKIE_FILE" \
    -d "$payload" \
    -o "$RESPONSE_FILE" \
    -w "%{http_code}" \
    "$BASE_URL/api/checkout")"

  actual_code="$(jq -r '.code // empty' \
    "$RESPONSE_FILE" 2>/dev/null || true)"

  order_count="$(db -c "
    SELECT count(*)
    FROM public.orders
    WHERE checkout_attempt_id = '$attempt_id';
  ")"

  if [[ "$actual_status" == "$expected_status" ]] &&
    [[ "$actual_code" == "$expected_code" ]] &&
    [[ "$order_count" == "0" ]]; then

    echo "PASS: HTTP $actual_status - $actual_code"
    echo "PASS: No order persisted"

    PASSED=$((PASSED + 1))
  else
    echo "FAIL: $name"
    echo "Expected status: $expected_status"
    echo "Actual status:   $actual_status"
    echo "Expected code:   $expected_code"
    echo "Actual code:     $actual_code"
    echo "Persisted orders: $order_count"

    echo "Response:"

    jq 'del(.checkoutUrl)' "$RESPONSE_FILE" 2>/dev/null ||
      echo "Non-JSON response"

    FAILED=$((FAILED + 1))

    # Stop if an unexpected order was created.
    # Do not generate additional Stripe sessions.
    if [[ "$order_count" != "0" ]] ||
      [[ "$actual_status" =~ ^2[0-9][0-9]$ ]]; then
      echo "Aborting: Unexpected checkout created."
      exit 1
    fi
  fi
}

# =====================================================
# Test scenarios
# =====================================================

assert_checkout_error \
  "Unknown product" \
  404 \
  "PRODUCT_UNAVAILABLE" \
  "$UNKNOWN_PRODUCT_ID"

assert_checkout_error \
  "Insufficient stock" \
  409 \
  "INSUFFICIENT_STOCK" \
  "$EMPTY_PRODUCT_ID"

assert_checkout_error \
  "Invalid discount code" \
  422 \
  "INVALID_DISCOUNT_CODE" \
  "$PRODUCT_ID" \
  "$INVALID_CODE"

assert_checkout_error \
  "Expired discount code" \
  422 \
  "DISCOUNT_CODE_EXPIRED" \
  "$PRODUCT_ID" \
  "$EXPIRED_CODE"

assert_checkout_error \
  "Used discount code" \
  409 \
  "DISCOUNT_CODE_USED" \
  "$PRODUCT_ID" \
  "$USED_CODE"

# =====================================================
# Summary
# =====================================================

echo
echo "========================================"
echo "Checkout error integration tests"
echo "========================================"
echo "Passed: $PASSED"
echo "Failed: $FAILED"
echo "========================================"

if [[ "$FAILED" -gt 0 ]]; then
  exit 1
fi
