#!/usr/bin/env bash
# In mã commit đang chạy của một phần; chưa chạy gì thì in rỗng.  scripts/ops/ban-dang-chay.sh may-chu|man-hinh
set -euo pipefail
. "$(dirname "$0")/kamal-env.sh"
case "${1:-}" in may-chu | man-hinh) ban_dang_chay "$1" ;; *) echo "Dùng: $0 may-chu|man-hinh" >&2; exit 2 ;; esac
