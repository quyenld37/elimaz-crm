#!/usr/bin/env bash
# Hook Stop: không cho agent báo xong khi phần vừa đổi chưa build, vet được (kiểm đủ ở CI).
# Thoát 2 thì Claude Code đưa stderr cho agent và agent phải làm tiếp.
set -u
# Đã nhắc một lần trong lượt này thì thôi: agent được dừng để hỏi chủ shop.
if [ ! -t 0 ] && grep -q '"stop_hook_active": *true'; then exit 0; fi
cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" || exit 0
. scripts/agent/lib.sh
export HIGH_RISK_DIRS

changed=$(changed_files)
[ -z "$changed" ] && exit 0

fail=""
run() {  # run "<mô tả>" lệnh...
  local label=$1; shift
  local out
  if ! out=$("$@" 2>&1); then
    fail="${fail}== ${label} KHÔNG QUA ==
$(printf '%s\n' "$out" | tail -40)
"
  fi
}
need() {  # need <công cụ> <vì sao>
  command -v "$1" >/dev/null 2>&1 && return 0
  fail="${fail}== Thiếu công cụ '$1' ($2). Cài theo tools/versions.mk rồi chạy lại. ==
"
  return 1
}

# Chủ shop 26/11 ("sao test chưa chạy trong bể, mà vẫn chạy trên máy t à, thấy vẫn lag lắm" → chọn "Đổi ngay cả hai"):
# máy Mac chỉ xử lý task; hook Stop chỉ còn build + vet nhanh trên máy. Lint, test, mã sinh, dò trùng, màn hình do
# CI trên pull request (make ci) kiểm đủ. Trước đây hook chạy lint + test gói đổi sau mỗi
# lượt, không xếp hàng, làm máy lag khi nhiều phiên song song.
# Phần Go: khi có go.mod và có tệp đổi.
if [ -f go.mod ]; then
  if need go "build và vet"; then
    run "go build ./..." go build ./...
    split=$(printf '%s\n' "$changed" | python3 scripts/agent/affected.py --split)
    if [ $? -eq 3 ]; then
      fail="${fail}== go list lỗi, không tính được gói bị ảnh hưởng ==
"
    fi
    pkgs=$(printf '%s\n' "$split" | sed -E -n 's/^(race|plain) //p' | tr '\n' ' ')
    if [ -n "${pkgs// /}" ]; then
      # shellcheck disable=SC2086
      run "go vet (gói bị ảnh hưởng)" go vet $pkgs
    fi
  fi
fi

# Module Go riêng trong spikes/ (go.mod riêng, ngoài ./... của module gốc): vet module có tệp đổi.
for mod in $(printf '%s\n' "$changed" | sed -n 's#^\(spikes/[^/]*\)/.*#\1#p' | sort -u); do
  if [ -f "$mod/go.mod" ] && need go "vet $mod"; then
    run "go vet ($mod)" sh -c "cd '$mod' && go vet ./..."
  fi
done

if [ -n "$fail" ]; then
  printf 'Chưa được báo xong. Sửa các mục dưới rồi thử lại (không tắt hook, không nới test):\n%s' "$fail" >&2
  exit 2
fi
exit 0
