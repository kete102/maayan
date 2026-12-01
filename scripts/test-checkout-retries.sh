#!/usr/bin/env bash
# Integration tests for negative retry scenarios. Run only against the local
# Supabase stack and a local development server configured with Stripe test keys.
set -euo pipefail

cd "$(dirname "$0")/.."
BASE_URL="http://localhost:3000"
DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
RUN_ID="$(cat /proc/sys/kernel/random/uuid)"
PRODUCT_ID="$(cat /proc/sys/kernel/random/uuid)"
DISCOUNT_CODE="TEST-RESERVED-$RUN_ID"
EMAIL="checkout-retries-$RUN_ID@example.com"
TEMP_DIR="$(mktemp -d "${TMPDIR:-/tmp/opencode}/checkout-retries.XXXXXXXX")"
COOKIE_FILE="$TEMP_DIR/cookies"
PAYLOAD_FILE="$TEMP_DIR/payload.json"
RESPONSE_FILE="$TEMP_DIR/response.json"
PRESERVE=0
KNOWN_ORDERS=()

db() { psql "$DB_URL" -X -v ON_ERROR_STOP=1 -Atq "$@"; }
uuid() { cat /proc/sys/kernel/random/uuid; }

cleanup() {
  local exit_code=$? count expected has_session order_ids=""
  trap - EXIT
  expected="${#KNOWN_ORDERS[@]}"
  count="$(db -c "SELECT count(DISTINCT o.id) FROM public.orders o JOIN public.order_items i ON i.order_id = o.id WHERE i.product_id = '$PRODUCT_ID'::uuid;")" || PRESERVE=1
  has_session="$(db -c "SELECT EXISTS (SELECT 1 FROM public.orders o JOIN public.order_items i ON i.order_id = o.id WHERE i.product_id = '$PRODUCT_ID'::uuid AND o.stripe_checkout_session_id IS NOT NULL);")" || PRESERVE=1
  if [[ "$PRESERVE" == 1 || "$count" != "$expected" || "$has_session" != f ]]; then
    echo "Fixtures preserved for reconciliation. Run ID: $RUN_ID; product ID: $PRODUCT_ID" >&2
    exit_code=1
  else
    if (( expected > 0 )); then
      order_ids="$(printf "'%s'::uuid," "${KNOWN_ORDERS[@]}" | sed 's/,$//')"
    fi
    if ! db -c "BEGIN;
      DELETE FROM public.waitlist WHERE user_email = '$EMAIL';
      DELETE FROM public.stock_reservations WHERE order_id IN (SELECT order_id FROM public.order_items WHERE product_id = '$PRODUCT_ID'::uuid);
      DELETE FROM public.order_items WHERE product_id = '$PRODUCT_ID'::uuid;
      DELETE FROM public.orders WHERE id = ANY(ARRAY[$order_ids]::uuid[]);
      DELETE FROM public.products WHERE id = '$PRODUCT_ID'::uuid;
      COMMIT;"; then
      echo "Cleanup failed; inspect run ID: $RUN_ID" >&2
      exit_code=1
    fi
  fi
  rm -rf "$TEMP_DIR"
  exit "$exit_code"
}
trap cleanup EXIT

# Do not print or source secrets; reject non-test Stripe credentials.
if [[ "${CHECKOUT_LOCAL_SERVER_VERIFIED:-}" != 1 ]]; then
  echo "Verify the running local server uses only Stripe test and local Supabase, then set CHECKOUT_LOCAL_SERVER_VERIFIED=1." >&2
  exit 1
fi
node --env-file=.env.development.local -e 'if (!/^sk_test_/.test(process.env.STRIPE_SECRET_KEY || "") || process.env.APP_URL !== "http://localhost:3000") process.exit(1)' || {
  echo "Local environment must use localhost and a Stripe test secret key." >&2
  PRESERVE=1
  exit 1
}

db -c "INSERT INTO public.products (id, slug, name, short_description, description, price_cents, stock, active)
  VALUES ('$PRODUCT_ID', 'checkout-retries-$RUN_ID', 'Test Bible', 'Test', 'Test', 3300, 30, true);
  INSERT INTO public.waitlist (user_email, user_name, user_last_name, privacy_accepted_at, discount_code, discount_code_expires_at)
  VALUES ('$EMAIL', 'Test', 'Customer', now(), '$DISCOUNT_CODE', now() + interval '1 day');"

curl --fail --silent --show-error -X POST -H "Origin: $BASE_URL" -c "$COOKIE_FILE" "$BASE_URL/api/checkout/initialize" >/dev/null

payload() {
  jq -n --arg attempt "$1" --arg product "$PRODUCT_ID" --arg discount "${2:-}" \
    '{checkoutAttemptId:$attempt,adultConfirmed:true,productId:$product,quantity:1,country:"ES",postalCode:"28001",
      customer:{firstName:"Test",lastName:"Customer",email:"customer@example.com",phone:"+34600000000"},
      shippingAddress:{addressLine1:"Calle de prueba 10",addressLine2:"2A",city:"Madrid",province:"Madrid"}}
      + (if $discount == "" then {} else {discountCode:$discount} end)' > "$PAYLOAD_FILE"
}

fixture() {
  local attempt="$1" access_hash request_hash order_id
  mapfile -t hashes < <(node --env-file=.env.development.local scripts/checkout-fixture-hashes.mjs "$PAYLOAD_FILE" "$COOKIE_FILE")
  access_hash="${hashes[0]:?}"; request_hash="${hashes[1]:?}"
  order_id="$(db -c "SELECT public.create_idempotent_checkout_order(
    '$PRODUCT_ID'::uuid, 1, '$access_hash', 472, '$attempt'::uuid, '$request_hash',
    '{\"firstName\":\"Test\",\"lastName\":\"Customer\",\"email\":\"customer@example.com\",\"phone\":\"+34600000000\"}'::jsonb,
    '{\"addressLine1\":\"Calle de prueba 10\",\"addressLine2\":\"2A\",\"city\":\"Madrid\",\"province\":\"Madrid\",\"postalCode\":\"28001\",\"country\":\"ES\"}'::jsonb)->>'order_id';")"
  [[ "$order_id" =~ ^[0-9a-f-]{36}$ ]] || { PRESERVE=1; return 1; }
  KNOWN_ORDERS+=("$order_id")
  FIXTURE_ORDER="$order_id"
}

snapshot() {
  db -c "SELECT jsonb_build_object('order', to_jsonb(o), 'items', (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM public.order_items i WHERE i.order_id = o.id), 'reservations', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM public.stock_reservations r WHERE r.order_id = o.id)) FROM public.orders o WHERE o.id = '$1'::uuid;"
}

assert_error() {
  local name="$1" expected_status="$2" expected_code="$3" order_id="$4" before after status code
  before="$(snapshot "$order_id")"
  status="$(curl --silent --show-error --max-time 40 -X POST -H "Origin: $BASE_URL" -H 'Content-Type: application/json' -b "$COOKIE_FILE" --data-binary "@$PAYLOAD_FILE" -o "$RESPONSE_FILE" -w '%{http_code}' "$BASE_URL/api/checkout")" || { PRESERVE=1; return 1; }
  code="$(jq -r '.code // empty' "$RESPONSE_FILE" 2>/dev/null || true)"
  after="$(snapshot "$order_id")"
  if [[ "$status" != "$expected_status" || "$code" != "$expected_code" || "$before" != "$after" ]] ||
    ! jq -e 'keys == ["code", "error"]' "$RESPONSE_FILE" >/dev/null; then
    echo "FAIL: $name (HTTP $status, code $code); fixtures preserved" >&2
    PRESERVE=1
    return 1
  fi
  echo "PASS: $name — HTTP $status, $code; order and reservation unchanged"
}

# A distinct order reserves the code; no Stripe session is created.
reserved_order="$(db -c "SELECT public.create_checkout_order('$PRODUCT_ID'::uuid, 1, repeat('a',64), 472, '$DISCOUNT_CODE')->>'order_id';")"
KNOWN_ORDERS+=("$reserved_order")
attempt="$(uuid)"; payload "$attempt" "$DISCOUNT_CODE"
assert_error "Reserved discount" 409 DISCOUNT_CODE_RESERVED "$reserved_order"
[[ "$(db -c "SELECT discount_code_reserved_order_id = '$reserved_order'::uuid AND discount_code_used_at IS NULL FROM public.waitlist WHERE discount_code = '$DISCOUNT_CODE';")" == t ]] || { PRESERVE=1; exit 1; }
[[ "$(db -c "SELECT count(*) FROM public.orders WHERE checkout_attempt_id = '$attempt'::uuid;")" == 0 ]] || { PRESERVE=1; exit 1; }

attempt="$(uuid)"; payload "$attempt"; fixture "$attempt"; order="$FIXTURE_ORDER"
jq '.customer.firstName = "Changed"' "$PAYLOAD_FILE" > "$TEMP_DIR/changed.json"
mv "$TEMP_DIR/changed.json" "$PAYLOAD_FILE"
assert_error "Changed checkout data" 409 CHECKOUT_ATTEMPT_MISMATCH "$order"

attempt="$(uuid)"; payload "$attempt"; fixture "$attempt"; order="$FIXTURE_ORDER"
curl --fail --silent --show-error -X POST -H "Origin: $BASE_URL" -c "$TEMP_DIR/other-cookies" "$BASE_URL/api/checkout/initialize" >/dev/null
original_cookie="$COOKIE_FILE"; COOKIE_FILE="$TEMP_DIR/other-cookies"
assert_error "Different browser" 403 INVALID_CHECKOUT_CREDENTIALS "$order"
COOKIE_FILE="$original_cookie"

attempt="$(uuid)"; payload "$attempt"; fixture "$attempt"; order="$FIXTURE_ORDER"
[[ "$(db -c "SELECT public.release_reservation('$order'::uuid);")" == cancelled ]] || { PRESERVE=1; exit 1; }
assert_error "Inactive checkout" 409 CHECKOUT_ATTEMPT_INACTIVE "$order"

echo "All retry scenarios passed."
