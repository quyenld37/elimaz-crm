#!/usr/bin/env bash
# Chọn bản tự lên sau khi gộp: commit mới nhất trên main mà mọi phần sắp lên đã được CI kiểm.
#   scripts/ops/xet-len-ban.sh <đầu main> <bản máy chủ đang chạy> <bản màn hình đang chạy>
# In ra stdout: sha, may_chu, man_hinh, nhac_ha_tang, bao, ly_do (khóa=giá trị). Không có gì để lên thì sha rỗng; có sha mà ly_do khác
# rỗng là còn bản mới hơn phải chờ; bao=true
# khi người vận hành cần biết vì sao dừng. Không xét được (không rõ bản đang chạy, GitHub không trả lời) thì thoát khác 0.
#
# Mỗi lượt CI trên main chỉ chạy nhóm mà lần gộp đó đổi, nên lượt xanh của một commit chỉ đổi màn hình không nói gì về phần
# máy chủ của commit trước nó (31/12/2026: 0a78e89cd đỏ, 7c69250a6 ngay sau vẫn xanh). Vì vậy với mỗi nhóm, lượt gần nhất
# CÓ chạy nhóm đó, tính từ bản đang chạy, phải xanh. Cần gh (GH_TOKEN đọc được Actions) và đủ lịch sử git.
set -euo pipefail

dau=${1:-} may_chu_cu=${2:-} man_hinh_cu=${3:-}
repo=${XET_REPO:-.}
g() { git -C "$repo" -c core.quotePath=false "$@"; }
for v in "$dau" "$may_chu_cu" "$man_hinh_cu"; do
  [[ $v =~ ^[0-9a-f]{40}$ ]] || { echo "Cần ba mã commit đủ 40 ký tự, có một giá trị là '$v'" >&2; exit 2; }
  g cat-file -e "$v^{commit}" || { echo "Không có commit $v trong repo" >&2; exit 2; }
done

nho=$(mktemp -d)
trap 'rm -rf "$nho"' EXIT

ket_qua() { # sha may_chu man_hinh nhac_ha_tang bao ly_do
  printf 'sha=%s\nmay_chu=%s\nman_hinh=%s\nnhac_ha_tang=%s\nbao=%s\nly_do=%s\n' "$@"
  exit 0
}

# Bản đang chạy mới hơn hoặc bằng đầu main được hỏi: lượt CI cũ xong sau, bỏ qua.
if g merge-base --is-ancestor "$dau" "$may_chu_cu" && g merge-base --is-ancestor "$dau" "$man_hinh_cu"; then
  ket_qua "" false false false false "bản đang chạy đã mới bằng hoặc hơn ${dau:0:9}"
fi
chuoi=$(g rev-list --first-parent "$dau")
for v in "$may_chu_cu" "$man_hinh_cu"; do
  grep -qx "$v" <<<"$chuoi" && continue
  g merge-base --is-ancestor "$dau" "$v" && continue
  echo "Bản đang chạy ${v:0:9} không nằm trên main: lên bằng tay" >&2
  exit 1
done

# Tệp làm đổi image hay cách chạy của từng phần. Image máy chủ chỉ chép cmd, internal, migrations, go.mod, go.sum.
MAY_CHU_RE='^(cmd/|internal/|migrations/|go\.(mod|sum)$|Dockerfile$|\.dockerignore$|docker/kamal/(crm\.yml|hooks/))'
MAN_HINH_RE='^(console/|docker/console/|docker/kamal/console\.yml$)'
BO_QUA_RE='(\.md|_test\.go|\.test\.tsx?)$|^console/qa/'
HA_TANG_RE='^(docker/(compose\.(prod|kamal)|valkey/|seaweedfs/|postgres/|imager/|filesync/)|cmd/imager/|internal/imager/|scripts/(backup|filesync)/)'
# Không dùng grep -q sau dấu |: nó thoát sớm, lệnh trước chết vì SIGPIPE và pipefail biến "có" thành "không".
doi() { # <từ> <tới> <mẫu>
  g diff --no-renames --name-only "$1" "$2" | grep -vE "$BO_QUA_RE" | grep -E "$3" >/dev/null
}

# Gọi trong `if` thì set -e không có tác dụng, nên phải tự thoát.
khong_goi_duoc() { echo "GitHub không trả lời kết quả CI" >&2; exit 2; }

# luot <sha>: nạp kết quả lượt CI lúc push của commit vào $nho/<sha> (dòng đầu: trạng thái; sau đó "<job>\t<kết quả>").
luot() {
  [ -f "$nho/$1" ] && return
  local dong id
  dong=$(gh run list --workflow ci.yml --commit "$1" --event push --limit 1 --json databaseId,status \
    -q '.[] | "\(.databaseId) \(.status)"') || khong_goi_duoc
  if [ -z "$dong" ]; then echo khong-co >"$nho/$1"; return; fi
  id=${dong%% *}
  { echo "${dong#* }"; gh run view "$id" --json jobs -q '.jobs[] | "\(.name)\t\(.conclusion)"'; } >"$nho/$1.dang" || khong_goi_duoc
  mv "$nho/$1.dang" "$nho/$1"
}
# nhom <sha> <job chính> <mọi job của nhóm>: do khi có job nào của nhóm không xanh; xanh khi job chính đã chạy; còn lại
# bo-qua. Phải có job chính vì có job chạy ở mọi lượt (imager-vips): nó xanh không có nghĩa cả nhóm đã được kiểm.
nhom() {
  tail -n +2 "$nho/$1" | awk -F '\t' -v chinh="$2" -v re="$3" '
    $1 ~ re && $2 != "skipped" { if ($2 != "success") do_ = 1; if ($1 == chinh || index($1, chinh " (") == 1) chay = 1 }
    END { print do_ ? "do" : chay ? "xanh" : "bo-qua" }'
}
JOB_MAY_CHU='^(pr-static|pr-lint|pr-test|e2e|image|imager-vips)'
JOB_MAN_HINH='^(pr-console|pr-cross)'

# xet_ci <commit>: đặt ly_do, bao khi CI chưa cho lên; thoát 0 khi cho.
xet_ci() {
  local c x xong_mc=0 xong_mh=0 tt kq
  c=$1
  # Phần không đổi thì không cần CI nào cho phép.
  [ "$mc" = true ] || xong_mc=1
  [ "$mh" = true ] || xong_mh=1
  for x in $(g rev-list --first-parent "$c"); do
    [ "$x" != "$may_chu_cu" ] || xong_mc=1
    [ "$x" != "$man_hinh_cu" ] || xong_mh=1
    [ $((xong_mc + xong_mh)) -lt 2 ] || return 0
    luot "$x"
    tt=$(head -1 "$nho/$x")
    if [ "$tt" = khong-co ] && [ "$x" != "$c" ]; then
      ly_do="commit ${x:0:9} không có lượt CI nào" bao=true
      return 1
    elif [ "$tt" != completed ]; then
      ly_do="CI của ${x:0:9} chưa xong" bao=false
      return 1
    elif [ "$(nhom "$x" pr-changes '^pr-changes$')" != xanh ] || { [ "$x" = "$c" ] && [ "$(nhom "$x" pr-secrets '^pr-secrets$')" != xanh ]; }; then
      ly_do="CI của ${x:0:9} đỏ ở bước xếp nhóm hay quét bí mật" bao=true
      return 1
    fi
    if [ "$xong_mc" = 0 ]; then
      kq=$(nhom "$x" pr-static "$JOB_MAY_CHU")
      [ "$kq" != do ] || { ly_do="CI phần máy chủ của ${x:0:9} đỏ" bao=true; return 1; }
      [ "$kq" != xanh ] || xong_mc=1
    fi
    if [ "$xong_mh" = 0 ]; then
      kq=$(nhom "$x" pr-console "$JOB_MAN_HINH")
      [ "$kq" != do ] || { ly_do="CI phần màn hình của ${x:0:9} đỏ" bao=true; return 1; }
      [ "$kq" != xanh ] || xong_mh=1
    fi
    [ $((xong_mc + xong_mh)) -lt 2 ] || return 0
  done
}

# xet_migration <commit>: mỗi lần gộp có migration, job pr-migration-cu đã thử nó với mã ngay trước lần gộp đó. Chỉ tin được khi
# job xanh và mã đó chính là bản máy chủ đang chạy; không thì lên từng bản một.
xet_migration() {
  local x
  for x in $(g rev-list --first-parent "$may_chu_cu..$1"); do
    g diff --no-renames --name-only "$x^1" "$x" -- 'migrations/*.sql' | grep . >/dev/null || continue
    luot "$x"
    if [ "$(head -1 "$nho/$x")" != completed ]; then
      ly_do="CI của ${x:0:9} chưa xong" bao=false
      return 1
    elif [ "$(nhom "$x" pr-migration-cu '^pr-migration-cu')" != xanh ]; then
      ly_do="migration của ${x:0:9} chưa qua phép thử với mã cũ" bao=true
      return 1
    elif doi "$may_chu_cu" "$x^1" "$MAY_CHU_RE"; then
      ly_do="migration của ${x:0:9} chưa được thử với bản đang chạy, chờ lên bản trước nó" bao=true
      return 1
    fi
  done
}

# migration_tay <commit>: in tên migration mới ghi "-- len-tay:" kể từ bản máy chủ đang chạy.
migration_tay() {
  local m
  for m in $(g diff --no-renames --name-only --diff-filter=AM "$may_chu_cu" "$1" -- 'migrations/*.sql'); do
    if g show "$1:$m" | grep -E '^-- len-tay: *[^ ]' >/dev/null; then echo "${m##*/}"; fi
  done
}

ly_do_dau="" bao_dau=""
for c in $(g rev-list --first-parent "$dau"); do
  # Ứng viên phải chứa cả hai bản đang chạy, không thì lên nó là lùi một phần.
  g merge-base --is-ancestor "$may_chu_cu" "$c" && g merge-base --is-ancestor "$man_hinh_cu" "$c" || break
  mc=false mh=false ha_tang=false
  if doi "$may_chu_cu" "$c" "$MAY_CHU_RE"; then mc=true; fi
  if doi "$man_hinh_cu" "$c" "$MAN_HINH_RE"; then mh=true; fi
  [ "$mc$mh" != falsefalse ] || break
  ly_do="" bao=false
  if xet_ci "$c"; then
    tay=$(migration_tay "$c")
    if [ -n "$tay" ]; then
      ly_do="migration $(tr '\n' ' ' <<<"$tay")phải lên bằng tay (RUNBOOK, mục Lên bản bằng Kamal)" bao=true
    elif xet_migration "$c"; then
      if doi "$may_chu_cu" "$c" "$HA_TANG_RE"; then ha_tang=true; fi
      ket_qua "$c" "$mc" "$mh" "$ha_tang" true "$ly_do_dau"
    fi
  fi
  [ -n "$ly_do_dau" ] || ly_do_dau=$ly_do bao_dau=$bao
done
ket_qua "" false false false "${bao_dau:-false}" "${ly_do_dau:-không có gì mới để lên}"
