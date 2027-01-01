#!/usr/bin/env bash
# Lên một bản đã có image trên GHCR bằng Kamal, không ngừng phục vụ.
#   scripts/ops/len-ban.sh <mã commit 40 ký tự> [het|may-chu|man-hinh]
# Bình thường GitHub tự chạy (.github/workflows/len-ban.yml); chạy tay từ máy Mac là đường dự phòng (docs/RUNBOOK.md).
set -euo pipefail
. "$(dirname "$0")/kamal-env.sh"
doc_tham_so "$@"

for p in "${phan[@]}"; do
  docker buildx imagetools inspect "$(ten_image "$p"):$sha" >/dev/null ||
    { echo "Chưa có image $(ten_image "$p"):$sha — chưa đụng máy chủ" >&2; exit 1; }
done
for p in "${phan[@]}"; do
  echo "== Lên bản ${sha:0:9}: $p"
  kamal deploy -P --version="$sha" -c "$(cau_hinh "$p")"
done
