#!/usr/bin/env bash
# Dựng và kiểm image màn hình (docker/console/Dockerfile), chạy đúng mức siết như trên máy chủ.
#   CRM_CONSOLE_IMAGE=crm-console:<mã commit> scripts/ops/image-check-console.sh
# Chỉ cần docker và curl. In "CONSOLE IMAGE OK size_bytes=<n>" và thoát 0 khi đạt.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=${CRM_CONSOLE_IMAGE:-crm-console:kiem}
FILES=https://files.invalid

die() {
  echo "LỖI: $*" >&2
  [ -z "${cid:-}" ] || docker logs --tail 40 "$cid" >&2 || true
  exit 1
}
cid=""
tmp=$(mktemp -d)
cleanup() {
  [ -z "$cid" ] || docker rm -f "$cid" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

docker build -f "$ROOT/docker/console/Dockerfile" -t "$IMAGE" "$ROOT" || die "docker build thất bại"
[ "$(docker image inspect -f '{{index .Config.Labels "service"}}' "$IMAGE")" = crm-console ] || die "thiếu nhãn service=crm-console"

cid=$(docker run -d --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true --memory 128m \
  -e FILES_ORIGIN="$FILES" -p 127.0.0.1::8080 "$IMAGE")
base="http://$(docker port "$cid" 8080 | head -1)"
for _ in $(seq 1 30); do
  curl -fsS -o /dev/null "$base/up" 2>/dev/null && break
  sleep 0.5
done

# expect <đường dẫn> <mã HTTP> [chuỗi phải có trong header…]
expect() {
  local path=$1 want=$2 code
  shift 2
  code=$(curl -sS -D "$tmp/h" -o "$tmp/b" -w '%{http_code}' "$base$path") || die "$path: không gọi được"
  [ "$code" = "$want" ] || die "$path trả $code, mong $want"
  for h in "$@"; do grep -qiF -- "$h" "$tmp/h" || { cat "$tmp/h" >&2; die "$path thiếu header: $h"; }; done
}

expect /up 200
expect / 200 'cache-control: no-cache' "default-src 'self'; connect-src 'self' $FILES; img-src 'self' data: blob: $FILES; media-src 'self' blob: $FILES;" "frame-ancestors 'none'" 'x-content-type-options: nosniff'
js=$(grep -oE '/assets/[^"]+\.js' "$tmp/b" | head -1)
[ -n "$js" ] || die "index.html không nạp tệp js nào trong /assets/"
expect /don-hang 200 'cache-control: no-cache'
grep -q 'id="root"' "$tmp/b" || die "/don-hang không trả index.html"
expect "$js" 200 'immutable' 'javascript'
expect /assets/khong-co.js 404 'cache-control: no-store'

[ "$(docker exec "$cid" id -u)" != 0 ] || die "chạy bằng root"
if docker exec "$cid" find /srv -name '.env*' | grep . >&2; then die "image chứa tệp .env*"; fi
echo "CONSOLE IMAGE OK size_bytes=$(docker image inspect -f '{{.Size}}' "$IMAGE")"
