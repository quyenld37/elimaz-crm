#!/usr/bin/env bash
# Dựng cây mã cũ với migration mới, để test của bản đang phục vụ chạy trên schema mà lần lên bản này sẽ tạo ra.
#   scripts/ci/ma-cu-migration-moi.sh <commit cũ> <commit mới> <thư mục sẽ tạo>
# Có migration mới ghi "-- len-tay: <lý do>" thì không dựng gì: bản đó không tự lên (scripts/ops/xet-len-ban.sh), người
# lên bản dừng bản cũ trước.
set -euo pipefail
cu=$1 moi=$2 cay=$3
g() { git -c core.quotePath=false "$@"; }

while IFS= read -r m; do
  if [ -n "$m" ] && g show "$moi:$m" | grep -E '^-- len-tay: *[^ ]' >/dev/null; then
    echo "Bỏ qua: ${m##*/} ghi len-tay, bản này lên bằng tay."
    exit 0
  fi
done < <(g diff --no-renames --name-only --diff-filter=AM "$cu" "$moi" -- 'migrations/*.sql')

g worktree add -q --detach "$cay" "$cu"
# Bỏ hết tệp cũ trước: tệp đã đổi số mà còn nằm lại thì cùng một migration chạy hai lần.
g -C "$cay" rm -q --ignore-unmatch -- 'migrations/*.sql'
g -C "$cay" checkout -q "$moi" -- 'migrations/*.sql'
echo "Mã ${cu:0:9}, migration ${moi:0:9}: $(g -C "$cay" diff --cached --name-only | tr '\n' ' ')"
