#!/usr/bin/env bash
# Phần lên bản của workflow len-ban.yml: lên từng phần; phần nào hỏng thì đưa phần đó về bản cũ rồi dừng. Cần vậy vì worker
# lên trước: lỗi ở api thì worker đã là bản mới.
#   scripts/ops/len-ban-tu-dong.sh <mã commit> <lên máy chủ: true|false> <lên màn hình> <bản máy chủ cũ> <bản màn hình cũ>
# Thoát 1: hỏng, bản cũ đang phục vụ. Thoát 3: hỏng và không lùi được.
set -euo pipefail
cd "$(dirname "$0")/../.."
sha=$1

len() { # <phần> <bản cũ>
  if scripts/ops/len-ban.sh "$sha" "$1"; then return; fi
  echo "Lên $1 hỏng." >&2
  if [ -z "$2" ]; then
    echo "Chưa có bản cũ nào để lùi." >&2
    exit 1
  fi
  # Mọi vai trò vẫn là bản cũ (ví dụ migrate lỗi): không lùi, khỏi khởi động lại bản đang phục vụ.
  if [ "$(scripts/ops/ban-dang-chay.sh "$1" || true)" != "$2" ]; then
    scripts/ops/lui-ban.sh "$2" "$1" || { echo "KHÔNG lùi được $1 về ${2:0:9}" >&2; exit 3; }
  fi
  exit 1
}
[ "$2" != true ] || len may-chu "${4:-}"
[ "$3" != true ] || len man-hinh "${5:-}"
