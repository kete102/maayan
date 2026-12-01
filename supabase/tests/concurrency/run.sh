#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

START_TIME=$SECONDS

echo "========================================"
echo "Database concurrency tests"
echo "========================================"

echo
echo "[1/6] Stock concurrency"
bash "$SCRIPT_DIR/stock.test.sh"

echo
echo "[2/6] Discount concurrency"
bash "$SCRIPT_DIR/discounts.test.sh"

echo
echo "[3/6] Checkout idempotency concurrency"
bash "$SCRIPT_DIR/idempotency.test.sh"

echo
echo "[4/6] Stripe webhook concurrency"
bash "$SCRIPT_DIR/stripe_webhook.test.sh"

echo
echo "[5/6] Reconciliation concurrency"
bash "$SCRIPT_DIR/reconciliation.test.sh"

echo
echo "[6/6] Order notification concurrency"
bash "$SCRIPT_DIR/order_notifications.test.sh"

echo
echo "========================================"
echo "All concurrency tests passed."
echo "Duration: $((SECONDS - START_TIME))s"
echo "========================================"
