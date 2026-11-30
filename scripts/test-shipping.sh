#!/usr/bin/env bash

set -euo pipefail

# Load environment variables
set -a
source .env.development.local
set +a

# Configuration
API_URL="https://panel.sendcloud.sc/api/v3/shipping-options"
ORIGIN_POSTAL_CODE="${SENDCLOUD_ORIGIN_POSTAL_CODE:-13500}"
QUANTITY="${1:-1}"
OUTPUT_DIR="/tmp/maayan-shipping"

# Validate quantity
if [[ "$QUANTITY" != "1" && "$QUANTITY" != "2" ]]; then
  echo "Usage: $0 [1|2]"
  exit 1
fi

# Validate credentials
: "${SENDCLOUD_API_KEY:?Missing SENDCLOUD_API_KEY}"
: "${SENDCLOUD_API_SECRET:?Missing SENDCLOUD_API_SECRET}"

mkdir -p "$OUTPUT_DIR"

# Destination postal codes
DESTINATIONS=(
  "Madrid:28001"
  "A Coruña:15001"
  "Oviedo:33001"
  "Santander:39001"
  "Bilbao:48001"
  "Pamplona:31001"
  "Barcelona:08001"
  "Valencia:46001"
  "Sevilla:41001"
  "Badajoz:06001"
  "Baleares:07001"
  "Canarias:38001"
  "Ceuta:51001"
  "Melilla:52001"
)

echo ""
echo "=============================================="
echo " MAAYAN - Sendcloud shipping test"
echo "=============================================="
echo "Origin:    $ORIGIN_POSTAL_CODE"
echo "Quantity:  $QUANTITY"
echo "Weight:    831 g per parcel"
echo "Size:      25 x 17 x 4 cm per parcel"
echo "Carrier:   Correos"
echo "Service:   Standard"
echo "Multicollo: $([[ "$QUANTITY" == "2" ]] && echo "Yes" || echo "No")"
echo "=============================================="
echo ""

printf "%-16s %-8s %-8s %-18s %-12s\n" \
  "Destination" "Postal" "Quotes" "Net prices" "Transit"

printf '%s\n' \
  "------------------------------------------------------------------"

for destination in "${DESTINATIONS[@]}"; do
  city="${destination%:*}"
  postcode="${destination##*:}"

  payload=$(jq -n \
    --arg origin "$ORIGIN_POSTAL_CODE" \
    --arg destination "$postcode" \
    --argjson quantity "$QUANTITY" \
    '{
      from_address: {
        country_code: "ES",
        postal_code: $origin
      },
      to_address: {
        country_code: "ES",
        postal_code: $destination
      },
      parcels: [
        range(0; $quantity) | {
          weight: {
            value: "0.831",
            unit: "kg"
          },
          dimensions: {
            length: "25",
            width: "17",
            height: "4",
            unit: "cm"
          }
        }
      ],
      carrier_code: "correos",
      functionalities: (
        { last_mile: "home_delivery" }
        + (
          if $quantity > 1 then
            { multicollo: true }
          else
            {}
          end
        )
      ),
      calculate_quotes: true
    }')

  output_file="$OUTPUT_DIR/sendcloud-${postcode}-${QUANTITY}.json"

  if ! http_status=$(curl -sS \
    --connect-timeout 10 \
    --max-time 30 \
    -o "$output_file" \
    -w "%{http_code}" \
    -X POST "$API_URL" \
    -u "$SENDCLOUD_API_KEY:$SENDCLOUD_API_SECRET" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json" \
    -d "$payload"); then

    printf "%-16s %-8s %s\n" \
      "$city" "$postcode" "Connection failed"

    continue
  fi

  if [[ "$http_status" != "200" ]]; then
    printf "%-16s %-8s %s\n" \
      "$city" "$postcode" "HTTP $http_status"

    continue
  fi

  option=$(jq -c '
    [
      .data[]?
      | select(.code == "correos:standard")
    ] | first // empty
  ' "$output_file")

  if [[ -z "$option" ]]; then
    printf "%-16s %-8s %s\n" \
      "$city" "$postcode" "Not available"

    continue
  fi

  quote_error=$(jq -r '.quote_error // empty' <<<"$option")

  if [[ -n "$quote_error" ]]; then
    printf "%-16s %-8s %s\n" \
      "$city" "$postcode" "Quote error"

    continue
  fi

  quote_count=$(jq -r '
    (.quotes // []) | length
  ' <<<"$option")

  if [[ "$quote_count" == "0" ]]; then
    printf "%-16s %-8s %s\n" \
      "$city" "$postcode" "No quotes"

    continue
  fi

  prices=$(jq -r '
    [
      .quotes[]?
      | "\(.price.total.value) \(.price.total.currency)"
    ] | join(" / ")
  ' <<<"$option")

  transit=$(jq -r '
    [
      .quotes[]?
      | if .lead_time == null then
          "N/A"
        else
          "\(.lead_time)h"
        end
    ] | unique | join(" / ")
  ' <<<"$option")

  printf "%-16s %-8s %-8s %-18s %-12s\n" \
    "$city" \
    "$postcode" \
    "$quote_count" \
    "$prices" \
    "$transit"

done

echo ""
echo "=============================================="
echo " Test completed"
echo "=============================================="
echo "Responses saved in: $OUTPUT_DIR"
echo "All prices are net (excluding VAT)."
echo ""
