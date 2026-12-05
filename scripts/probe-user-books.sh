#!/usr/bin/env bash
# SPEC-130 host probe: an EPUB and a PNG through the shelf endpoints.
#
#   init (miss) -> chunked upload -> complete -> list -> URL+download
#   -> duplicate init (no second upload) -> limit -> delete -> 404
#
# Runs against a local Flask (default http://127.0.0.1:5001) with the real
# shared host and the real user_book_files table. Needs a Supabase access token
# in $PROBE_TOKEN for a throwaway account, and cleans up everything it creates.
#
# Usage: PROBE_TOKEN=… scripts/probe-user-books.sh
set -uo pipefail

API="${PROBE_API:-http://127.0.0.1:5001}"
TOKEN="${PROBE_TOKEN:?set PROBE_TOKEN to a Supabase access token}"
L2="${PROBE_L2:-probe}"
A="Authorization: Bearer $TOKEN"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
check() {
  if [ "$2" = "$3" ]; then pass=$((pass+1)); printf 'PASS %-44s %s\n' "$1" "$3";
  else fail=$((fail+1)); printf 'FAIL %-44s expected %s got %s\n' "$1" "$2" "$3"; fi
}
code() { curl -sS -o "$1" -w '%{http_code}' -m 120 "${@:2}"; }

# ── Fixtures: a real EPUB (ZIP) and a real PNG, both small ──────────────
# A minimal but genuine EPUB: a ZIP whose first bytes are PK\x03\x04.
mkdir -p "$TMP/epub/META-INF"
printf 'application/epub+zip' > "$TMP/epub/mimetype"
printf '<?xml version="1.0"?><container/>' > "$TMP/epub/META-INF/container.xml"
printf '<?xml version="1.0"?><package/>' > "$TMP/epub/content.opf"
(cd "$TMP/epub" && zip -q -X "$TMP/book.epub" mimetype META-INF/container.xml content.opf)
EPUB="$TMP/book.epub"
[ -s "$EPUB" ] || { echo "fixture: could not build an EPUB with zip(1)"; exit 1; }
head -c 4 "$EPUB" | od -An -tx1 | tr -d ' \n' | grep -qi '^504b0304' || {
  echo "fixture: built file is not a ZIP"; exit 1; }
# A 1x1 PNG (67 bytes), the same shape the image reader uploads.
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' \
  | base64 -d > "$TMP/img.png"
PNG="$TMP/img.png"
E_SHA="$(shasum -a 256 < "$EPUB" | cut -d' ' -f1)"
P_SHA="$(shasum -a 256 < "$PNG" | cut -d' ' -f1)"
E_BYTES="$(wc -c < "$EPUB" | tr -d ' ')"
P_BYTES="$(wc -c < "$PNG" | tr -d ' ')"

# ── Helpers ─────────────────────────────────────────────────────────────
# Upload one file to the store, then complete it as a shelf item.
upload_ebook() {  # $1 = sha256
  local sha="$1" total part idx
  total=$(( (E_BYTES + 4194303) / 4194304 ))
  for idx in $(seq 0 $((total-1))); do
    part="$TMP/part.$idx"
    dd if="$EPUB" of="$part" bs=4194304 skip="$idx" count=1 2>/dev/null
    code /dev/null -H "$A" -H 'Content-Type: application/octet-stream' \
      --data-binary @"$part" \
      "$API/files/$sha/chunk?index=$idx&total=$total&kind=ebook&mime=application%2Fepub%2Bzip" >/dev/null
  done
  printf '{"kind":"ebook","mime":"application/epub+zip","l2":"%s","title":"probe book","total":%s,"byteSize":%s,"addedAt":1}' \
    "$L2" "$total" "$E_BYTES" > "$TMP/complete.json"
  code "$TMP/c" -H "$A" -H 'Content-Type: application/json' \
    --data-binary @"$TMP/complete.json" "$API/books/$sha/complete"
}

cleanup() {
  for item in "ebook:$E_SHA" "image:$P_SHA"; do
    k="${item%%:*}"; s="${item##*:}"
    curl -sS -o /dev/null -m 30 -H "$A" -X DELETE "$API/books/$s?kind=$k"
  done
}
cleanup   # start from a clean sheet

# ── 1. init: a new item asks for an upload ──────────────────────────────
printf '{"kind":"ebook","sha256":"%s","l2":"%s","byteSize":%s,"addedAt":1}' "$E_SHA" "$L2" "$E_BYTES" > "$TMP/init.json"
st="$(code "$TMP/i1" -H "$A" -H 'Content-Type: application/json' --data-binary @"$TMP/init.json" "$API/books/init")"
check "ebook init -> 202 upload" 202 "$st"
check "ebook init says upload" true "$(python3.10 -c "import json;print(str(json.load(open('$TMP/i1')).get('upload')).lower())" 2>/dev/null)"

# ── 2. upload + complete ────────────────────────────────────────────────
st="$(upload_ebook "$E_SHA")"
check "ebook complete -> 201" 201 "$st"
check "complete returns the digest" "$E_SHA" \
  "$(python3.10 -c "import json;print(json.load(open('$TMP/c'))['item']['sha256'])" 2>/dev/null)"

# ── 3. list ─────────────────────────────────────────────────────────────
st="$(code "$TMP/l1" -H "$A" "$API/books?kind=ebook")"
check "list -> 200" 200 "$st"
check "list contains the book" 1 \
  "$(python3.10 -c "import json;d=json.load(open('$TMP/l1'));print(len([i for i in d['items'] if i['sha256']=='$E_SHA']))" 2>/dev/null)"

# ── 4. duplicate init: no bytes, no second row ──────────────────────────
st="$(code "$TMP/i2" -H "$A" -H 'Content-Type: application/json' --data-binary @"$TMP/init.json" "$API/books/init")"
check "duplicate init -> 200" 200 "$st"
check "duplicate init says duplicate" true \
  "$(python3.10 -c "import json;print(str(json.load(open('$TMP/i2')).get('duplicate')).lower())" 2>/dev/null)"
code "$TMP/l2" -H "$A" "$API/books?kind=ebook" >/dev/null
check "duplicate did not add a row" 1 \
  "$(python3.10 -c "import json;d=json.load(open('$TMP/l2'));print(len([i for i in d['items'] if i['sha256']=='$E_SHA']))" 2>/dev/null)"

# ── 5. download through the signed URL, byte-for-byte ───────────────────
st="$(code "$TMP/u1" -H "$A" "$API/books/$E_SHA/url?kind=ebook")"
check "url -> 200" 200 "$st"
# Fetch and download in one step: a separate shell assignment silently handed
# empty URLs to curl, which then "downloaded" the app's HTML index.
DL_SHA="$(python3.10 - "$API" "$E_SHA" "$TMP/u1" "$TMP/dl" <<'PY'
import hashlib, json, sys, urllib.request
api, sha, urlfile, out = sys.argv[1:5]
url = (json.load(open(urlfile)) or {}).get("url") or ""
if not url.startswith("/"):
    print("bad-url:" + (url[:40] or "<empty>"))
    raise SystemExit(0)
with urllib.request.urlopen(api + url, timeout=120) as r:
    data = r.read()
open(out, "wb").write(data)
print(hashlib.sha256(data).hexdigest())
PY
)"
check "downloaded bytes match" "$E_SHA" "$DL_SHA"

# ── 6. an image is its own kind ─────────────────────────────────────────
total=1
code /dev/null -H "$A" -H 'Content-Type: application/octet-stream' --data-binary @"$PNG" \
  "$API/files/$P_SHA/chunk?index=0&total=1&kind=image&mime=image%2Fpng" >/dev/null
printf '{"kind":"image","mime":"image/png","l2":"%s","title":"probe image","ocrMarkdown":"# probe","total":1,"byteSize":%s,"addedAt":1}' \
  "$L2" "$P_BYTES" > "$TMP/cimg.json"
st="$(code "$TMP/ci" -H "$A" -H 'Content-Type: application/json' --data-binary @"$TMP/cimg.json" "$API/books/$P_SHA/complete")"
check "image complete -> 201" 201 "$st"
check "image kept the OCR text" "# probe" \
  "$(python3.10 -c "import json;print(json.load(open('$TMP/ci'))['item']['ocrMarkdown'])" 2>/dev/null)"
# ── 7. the limit blocks an extra item, not a duplicate ──────────────────
LAST_LIMIT="$(python3.10 "$(dirname "$0")/probe-user-books-limit.py" "$API" "$TOKEN" "$L2")"
check "limit blocks the next item" "LIMIT 403 book_limit_reached 4 3" "$LAST_LIMIT"

# ── 8. removal deletes the row and the bytes ────────────────────────────
st="$(code /dev/null -H "$A" -X DELETE "$API/books/$E_SHA?kind=ebook")"
check "delete book -> 200" 200 "$st"
st="$(code /dev/null -H "$A" "$API/books/$E_SHA/url?kind=ebook")"
check "deleted book -> 404" 404 "$st"
code "$TMP/l3" -H "$A" "$API/books?kind=ebook" >/dev/null
check "deleted book leaves the shelf" 0 \
  "$(python3.10 -c "import json;d=json.load(open('$TMP/l3'));print(len([i for i in d['items'] if i['sha256']=='$E_SHA']))" 2>/dev/null)"
st="$(code /dev/null -H "$A" -X DELETE "$API/books/$P_SHA?kind=image")"
check "delete image -> 200" 200 "$st"

cleanup >/dev/null 2>&1 || true
echo "---"; echo "passed=$pass failed=$fail"
[ "$fail" -eq 0 ]
