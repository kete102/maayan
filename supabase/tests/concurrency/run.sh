#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

START_TIME=$SECONDS

echo "========================================"
echo "Database concurrency tests"
echo "========================================"

echo
echo "[1/2] Stock concurrency"
bash "$SCRIPT_DIR/stock.test.sh"

echo
echo "[2/2] Discount concurrency"
bash "$SCRIPT_DIR/discounts.test.sh"

echo
echo "========================================"
echo "All concurrency tests passed."
echo "Duration: $((SECONDS - START_TIME))s"
echo "========================================"
