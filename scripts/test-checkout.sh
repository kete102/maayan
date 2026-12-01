#!/usr/bin/env bash

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
PRODUCT_ID="${1:?Usage: test-checkout.sh PRODUCT_ID [DISCOUNT_CODE]}"
DISCOUNT_CODE="${2:-}"

if [[ -n "$DISCOUNT_CODE" ]]; then
  echo "Testing checkout WITH discount"
else
  echo "Testing checkout WITHOUT discount"
fi

ATTEMPT_ID="$(cat /proc/sys/kernel/random/uuid)"

TEMP_DIR="$(mktemp -d)"
COOKIE_FILE="$TEMP_DIR/cookies.txt"

trap 'rm -rf "$TEMP_DIR"' EXIT

echo "Initializing checkout..."

curl --fail-with-body --silent --show-error \
  -X POST \
  -H "Origin: $BASE_URL" \
  -c "$COOKIE_FILE" \
  "$BASE_URL/api/checkout/initialize"

PAYLOAD="$(
  jq -n \
    --arg attemptId "$ATTEMPT_ID" \
    --arg productId "$PRODUCT_ID" \
    --arg discountCode "$DISCOUNT_CODE" \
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
            email: "customer@example.com",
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
)"

create_checkout() {
  curl --fail-with-body --silent --show-error \
    -X POST \
    -H "Origin: $BASE_URL" \
    -H "Content-Type: application/json" \
    -b "$COOKIE_FILE" \
    -d "$PAYLOAD" \
    "$BASE_URL/api/checkout"
}

echo "Creating checkout..."
echo "Attempt ID: $ATTEMPT_ID"

FIRST_RESPONSE="$(create_checkout)" || {
  echo "Checkout creation failed. Check server logs without exposing customer data."
  exit 1
}

echo "$FIRST_RESPONSE" | jq 'del(.checkoutUrl)'

echo "Retrying the same checkout..."

SECOND_RESPONSE="$(create_checkout)" || {
  echo "Checkout retry failed. Check server logs without exposing customer data."
  exit 1
}

echo "$SECOND_RESPONSE" | jq 'del(.checkoutUrl)'

echo "Checking idempotency..."

if jq -e -n \
  --argjson first "$FIRST_RESPONSE" \
  --argjson second "$SECOND_RESPONSE" \
  '
        ($first.orderId | type == "string") and
        ($first.checkoutUrl | type == "string") and
        ($first.expiresAt | type == "number") and
        ($first.orderId == $second.orderId) and
        ($first.checkoutUrl == $second.checkoutUrl) and
        ($first.expiresAt == $second.expiresAt)
    ' >/dev/null; then
  echo "PASS: Same order, session and expiration."
else
  echo "FAIL: Checkout is not idempotent."
  exit 1
fi

echo "Checkout session URL omitted from logs."
