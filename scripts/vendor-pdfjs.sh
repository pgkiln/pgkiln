#!/bin/sh
# (sprint 270) Refresh the browser files of pdf.js (Apache-2.0) for PDF viewer regions in public/vendor/pdfjs/.
# Vendored, not an npm dependency: pdfjs-dist pulls in @napi-rs/canvas (a native module of ~36 MB) for Node.js, which
# pgkiln doesn't use. Usage: scripts/vendor-pdfjs.sh 6.5.438, then set PDFJS_VERSION in src/runtime/pdf-region.ts.
set -eu
v=${1:?version}
dir=$(cd "$(dirname "$0")/.." && pwd)/public/vendor/pdfjs
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
(cd "$tmp" && npm pack "pdfjs-dist@$v" --silent >/dev/null && tar xzf "pdfjs-dist-$v.tgz")
rm -rf "$dir" && mkdir -p "$dir/wasm" "$dir/standard_fonts"
cp "$tmp/package/legacy/build/pdf.min.mjs" "$tmp/package/legacy/build/pdf.worker.min.mjs" "$tmp/package/LICENSE" "$dir/"
cp "$tmp/package/wasm/"*.wasm "$tmp/package/wasm/"*_nowasm_fallback.js "$tmp/package/wasm/LICENSE_"* "$dir/wasm/"
rm -f "$dir/wasm/quickjs"* "$dir/wasm/LICENSE_QUICKJS" "$dir/wasm/LICENSE_PDFJS_QUICKJS" # scripting in PDFs: not used
cp "$tmp/package/standard_fonts/"* "$dir/standard_fonts/"
echo "$v" > "$dir/VERSION"
