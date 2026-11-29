#!/bin/sh
# Run the original browser assertions with synthetic API fixtures and isolated output.
set -eu
root=$(git rev-parse --show-toplevel)
cd "$root/frontend"
run=$(mktemp -d "${TMPDIR:-/tmp}/ctnext-browser.XXXXXX")
printf 'Browser evidence: %s\n' "$run"
export CT_BASELINE_RUN="$run" CT_FRONTEND_DIR="$PWD"
export VITE_API_BASE_URL=http://127.0.0.1:25173 VITE_WS_BASE_URL=ws://127.0.0.1:25173
./node_modules/.bin/vite build --mode next-baseline --configLoader native --outDir "$run/dist"
cat > "$run/playwright.config.cjs" <<'JS'
const path = require('node:path')
const root = process.env.CT_FRONTEND_DIR
const run = process.env.CT_BASELINE_RUN
const { devices } = require(path.join(root, 'node_modules/@playwright/test'))
const url = 'http://127.0.0.1:25173'
module.exports = {
  testDir: path.join(root, 'tests/e2e'),
  outputDir: path.join(run, 'results'),
  reporter: 'list',
  retries: 0,
  workers: 1,
  use: { ...devices['Desktop Chrome'], baseURL: url, screenshot: 'on', trace: 'retain-on-failure' },
  webServer: {
    cwd: root,
    command: './node_modules/.bin/vite preview --configLoader native --mode next-baseline --host 127.0.0.1 --strictPort --port 25173 --outDir "' + path.join(run, 'dist') + '"',
    url, reuseExistingServer: false, timeout: 30000
  }
}
JS
exec ./node_modules/.bin/playwright test --config "$run/playwright.config.cjs"
