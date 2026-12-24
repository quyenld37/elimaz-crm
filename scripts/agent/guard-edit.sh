#!/usr/bin/env bash
# Hook PreToolUse (Edit|Write|MultiEdit|NotebookEdit): chặn sửa tay mã sinh và migration đã commit.
# Thoát mã 2 thì Claude Code không thực hiện lần sửa và đưa thông báo ở stderr cho agent.
set -u
cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" || exit 0
. scripts/agent/lib.sh

input=$(cat)
path=$(printf '%s' "$input" | jq -r '.tool_input.file_path // .tool_input.notebook_path // empty')
[ -z "$path" ] && exit 0

# Worktree của Claude nằm ở .claude/worktrees/<tên>/: xét đường dẫn bên trong worktree, không chặn cả worktree
# (24/12/2026: phiên chạy trong worktree không ghi được tệp nào bằng Edit, Write).
# Trước khi cắt: gộp dấu / lặp và từ chối đoạn . hay .., để đường dẫn không lách ra ngoài worktree sau khi cắt.
path=$(printf '%s' "$path" | tr -s '/')
case "/$path/" in
  */../*|*/./*) echo "Chặn: đường dẫn có đoạn . hoặc ..: $path" >&2; exit 2 ;;
esac
case "$path" in
  */.claude/worktrees/*/*) path=${path#*/.claude/worktrees/*/} ;;
esac

# So trên "/$path" để mẫu */… khớp cả đường dẫn tương đối (sau khi cắt phần đầu của worktree); chặn cả chính mục
# .git, .claude (trong worktree .git là một tệp trỏ về kho chính).
case "/$path" in
  */.claude|*/.claude/*|*/.agents/skills/*|*/.git|*/.git/*|*crm-review*)
    echo "Chặn: $path thuộc phần cấu hình hoặc bản ghi của Claude Code, git. Agent không sửa." >&2
    exit 2 ;;
esac
case "$path" in
  /*) rel=$(rel_to_root "$path"); [ -z "$rel" ] && exit 0 ;;   # ngoài repo CRM: không phải việc của hook này
  *) rel=$path ;;
esac

case "$rel" in
  .claude/*|scripts/agent/*|.githooks/*|.git/*)
    echo "Chặn: $rel thuộc phần cấu hình quy trình (hook, agent, git hook). Chỉ chủ shop đổi." >&2
    exit 2 ;;
esac

if is_generated_path "$rel"; then
  echo "Chặn: $rel là mã sinh tự động. Sửa nguồn (openapi/openapi.yaml hoặc queries/**/*.sql) rồi chạy 'make gen'." >&2
  exit 2
fi

case "$rel" in
  migrations/*.sql)
    if git rev-parse --verify -q HEAD >/dev/null && git cat-file -e "HEAD:$rel" 2>/dev/null; then
      echo "Chặn: $rel đã được commit. Không sửa migration cũ; thêm một migration mới (luật mở rộng rồi thu hẹp)." >&2
      exit 2
    fi ;;
esac
exit 0
