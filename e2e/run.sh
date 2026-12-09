#!/usr/bin/env bash
# End-to-end checks of uploaded and linked prices against a running PortOptim: through the API, then in Chrome.
# usage: e2e/run.sh [origin]    The origin defaults to a local server, http://localhost:3000.
# Every successful case saves a run in the server's report storage.
set -uo pipefail
cd "$(dirname "$0")"
origin="${1:-http://localhost:3000}"
work="$(mktemp -d)"
status=0
python3 price_data_api.py "$origin" "$work" || status=1
[[ -d node_modules/playwright-core ]] || npm ci --no-audit --no-fund || exit 1
node price_data_ui.mjs "$origin" "$work" "$work/screenshots" || status=1
echo "Test files and screenshots: $work"
exit "$status"
