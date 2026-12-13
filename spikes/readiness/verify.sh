#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
go version
node --version
go test -count=1 -v ./...
go vet ./...
go run . > "$tmp/native.json"
go run . > "$tmp/replay.json"
cmp "$tmp/native.json" "$tmp/replay.json"
cmp "$tmp/native.json" ../../evidence/phase-00/spike/scenario-output.json
GOOS=js GOARCH=wasm go build -trimpath -o "$tmp/readiness.wasm" .
wasm_lib="$(go env GOROOT)/lib/wasm"
"$wasm_lib/go_js_wasm_exec" "$tmp/readiness.wasm" > "$tmp/wasm.json"
cmp "$tmp/native.json" "$tmp/wasm.json"
printf 'Native replay and Node WASM output: byte-identical\n'
wc -c "$tmp/readiness.wasm" "$wasm_lib/wasm_exec.js"
printf 'WASM gzip bytes: '
gzip -c -n "$tmp/readiness.wasm" | wc -c
shasum -a 256 ../../evidence/phase-00/spike/scenario-output.json
