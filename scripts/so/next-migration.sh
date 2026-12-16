#!/usr/bin/env bash
# In số migration kế tiếp (4 chữ số) = max(số tệp migrations/NNNN_*.sql trên mọi nhánh cục bộ và mọi worktree) + 1.
# Chủ shop 17/12/2026: 16/12 hai nhánh cùng lấy 0754.
# shortcut: hai phiên chạy cùng lúc vẫn có thể lấy trùng số; kiểm lại ở bước gộp: goose từ chối hai migration
# cùng số khi test chạy migration (ci-task sau rebase main).
set -eu
{
  git for-each-ref --format='%(refname:short)' refs/heads | while read -r b; do
    git ls-tree --name-only "$b" migrations/
  done
  git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r w; do
    ls "$w/migrations" 2>/dev/null || true
  done
} | sed -nE 's#^(migrations/)?0*([0-9]+)_.*\.sql$#\2#p' |
  awk 'BEGIN { m = 0 } $1 + 0 > m { m = $1 + 0 } END { printf "%04d\n", m + 1 }'
