#!/usr/bin/env bash
# Kế hoạch test của một pull request: chỉ các gói Go mà phần đổi so với BASE chạm tới (scripts/agent/affected.py:
# gói bị sửa, gói phụ thuộc vào nó, cả vùng rủi ro cao khi bị chạm).
# Dùng: pr-plan.sh BASE    In hai dòng: "packages=<ALL | các gói cách nhau bằng khoảng trắng | rỗng>" và "race=<như trên>".
#   ALL: đổi go.mod, go.sum, internal/testkit, hoặc affected.py không khoanh được vùng (thoát khác 0) — chạy hết còn
#        hơn bỏ sót.
#   rỗng: phần đổi không chạm gói Go nào (tài liệu, màn hình) — job test bị bỏ qua, cổng tĩnh vẫn chạy.
# tests/e2e không chạy ở đây (cần dựng đủ hệ thống); tests/arch chạy trong cổng tĩnh.
# PR_PLAN_FILES (chỉ cho test): danh sách tệp đổi, mỗi dòng một tệp, thay cho git diff.
set -u
base=${1:?thiếu BASE}
cd "$(git rev-parse --show-toplevel)" || exit 1
. scripts/agent/lib.sh
export HIGH_RISK_DIRS
changed=${PR_PLAN_FILES-$(git diff --name-only "$base" HEAD)}
all() { echo "packages=ALL"; echo "race=ALL"; exit 0; }
printf '%s\n' "$changed" | grep -E -q '^(go\.mod$|go\.sum$|internal/testkit/)' && all
split=$(printf '%s\n' "$changed" | python3 scripts/agent/affected.py --base "$base" --split) || all
keep() { grep -v -E '/tests/(e2e|arch)$'; }
race=$(printf '%s\n' "$split" | sed -n 's/^race //p' | keep | sort -u)
plain=$(printf '%s\n' "$split" | sed -n 's/^plain //p' | keep | sort -u)
# Đổi Makefile, script, workflow, hook, docker: thêm test cấu hình (tests/deploy đọc các tệp đó qua glob, tên dựng lúc
# chạy, affected.py không bắt hết).
if printf '%s\n' "$changed" | grep -E -q '^(Makefile|tools/versions\.mk|scripts/|\.github/|\.githooks/|docker/)'; then
  plain=$(printf '%s\n%s/tests/deploy\n' "$plain" "$(go list -m)")
fi
# Mỗi gói một lần: gói đã chạy -race không chạy lại ở lượt thường.
plain=$(printf '%s\n' "$plain" | grep . | sort -u | grep -v -x -F -f <(printf '%s\n' "$race" | grep . || echo '#'))
join() { grep . | tr '\n' ' ' | sed 's/ $//'; }
echo "packages=$(printf '%s\n%s\n' "$race" "$plain" | join)"
echo "race=$(printf '%s\n' "$race" | join)"
