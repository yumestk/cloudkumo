#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist/prototypes/web-readiness/src dist/evidence/phase-01a/kind
./node_modules/.bin/tsc -p tsconfig.json
worker_dir="$PWD/dist/prototypes/web-readiness/src"
(
  cd ../../spikes/runtime-go-wasm
  GOOS=js GOARCH=wasm go build -trimpath -buildvcs=false -o "$worker_dir/runtime.wasm" .
)
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$worker_dir/"
cp public/* dist/
cp ../../evidence/phase-00/readiness/run-03/summary.json dist/evidence/phase-00-summary.json
for f in ../../evidence/phase-01a/kind/{summary,semantic-comparison}.json; do
  if [ -f "$f" ]; then cp "$f" dist/evidence/phase-01a/kind/; fi
done
