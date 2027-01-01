#!/usr/bin/env bash
# Lùi về một bản còn container trên máy chủ (Kamal giữ 3 bản gần nhất). Database KHÔNG lùi theo.
#   scripts/ops/lui-ban.sh <mã commit 40 ký tự> [het|may-chu|man-hinh]
set -euo pipefail
. "$(dirname "$0")/kamal-env.sh"
doc_tham_so "$@"

loi=0
for p in $(printf '%s\n' "${phan[@]}" | sort); do # man-hinh trước, may-chu sau
  echo "== Lùi về ${sha:0:9}: $p (database không lùi)"
  kamal rollback "$sha" -c "$(cau_hinh "$p")" || loi=1
  # Không còn container của bản đó thì Kamal chỉ in một dòng rồi thoát 0.
  if [ "$(ban_dang_chay "$p")" != "$sha" ]; then
    echo "KHÔNG lùi được $p về ${sha:0:9}: bản đó không còn trên máy chủ, hoặc không khởi động được" >&2
    loi=1
  fi
done
exit "$loi"
