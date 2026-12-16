#!/usr/bin/env bash
# Số task kế tiếp, chủ shop 17/12/2026 (16/12 trùng số 3 lần vì mỗi phiên tự chọn theo sổ không ai cập nhật).
#   next-task.sh          in số kế tiếp = max(task-NN.md trên mọi nhánh cục bộ và mọi worktree,
#                         "Task NN" trong git log --all, số trong sổ danh-so-task-toan-cuc.md) + 1
#   next-task.sh --check NN   thoát 1 nếu số NN đã dùng ở bất cứ nhánh, worktree, commit nào
#                         (trừ khi NN là task đang làm ở worktree này)
# Sổ: biến SO_TASK_LEDGER, mặc định ở repo website ngoài apps/crm.
# shortcut: hai phiên chạy cùng lúc vẫn có thể lấy trùng số (không có khóa chung giữa các phiên); số được kiểm lại
# ở bước gộp: hai nhánh cùng thêm docs/tasks/task-NN.md thì rebase main báo xung đột.
set -eu
common=$(cd "$(git rev-parse --git-common-dir)" && pwd)
ledger=${SO_TASK_LEDGER:-$common/../../../docs/superpowers/plans/danh-so-task-toan-cuc.md}

# Mỗi dòng: "<số> <nguồn>" (số đứng đầu: đường dẫn worktree có dấu cách). Nguồn là tên nhánh hoặc worktree.
task_files() {
  git for-each-ref --format='%(refname:short)' refs/heads | while read -r b; do
    git ls-tree --name-only "$b" docs/tasks/ | sed -nE "s#^docs/tasks/task-0*([0-9]+)\.md\$#\1 $b#p"
  done
  git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r w; do
    for f in "$w"/docs/tasks/task-*.md; do [ -e "$f" ] && echo "$(basename "$f" | sed -E 's/^task-0*([0-9]+)\.md$/\1/') wt:$w"; done
  done
}

if [ "${1:-}" = "--check" ]; then
  n=$((10#${2:?thiếu số task}))
  # Chạy lại cho đúng task đang làm ở worktree này: không tính là trùng. Còn lại số đã có ở bất cứ đâu (kể cả main
  # mà nhánh này tách ra) là trùng.
  st=$(git rev-parse --git-dir)/crm-task-state
  [ "$(sed -n 's/^Task: *0*//p' "$st" 2>/dev/null | head -1)" = "$n" ] && exit 0
  clash=$(task_files | awk -v n="$n" '$1 == n { sub(/^[0-9]+ /, ""); print }' | sort -u)
  logs=$(git log --all --format=%s | grep -E "Task 0*$n([^0-9]|\$)" | head -3 || true)
  if [ -n "$clash$logs" ]; then
    printf 'Số task %s đã có ở nơi khác:\n%s\n%s\nLấy số mới: scripts/so/next-task.sh\n' "$n" "$clash" "$logs" >&2
    exit 1
  fi
  exit 0
fi

{
  task_files | awk '{ print $1 }'
  git log --all --format=%s | grep -oE 'Task [0-9]+' | awk '{ print $2 }' || true
  [ -f "$ledger" ] && awk -F'|' 'NF == 6 { gsub(/ /, "", $4); if ($4 ~ /^[0-9]+$/) print $4 }' "$ledger"
} | awk 'BEGIN { m = 0 } $1 + 0 > m { m = $1 + 0 } END { print m + 1 }'
