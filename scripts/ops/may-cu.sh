#!/usr/bin/env bash
# Deploy CRM lên máy thử cũ (/opt/elimaz-crm-thu) mà không tắt thứ không cần tắt. Chạy ngay trên máy đó.
#   may-cu.sh dung <mã>      giải crm-main-<mã>.tgz vào src.new-<mã>, dựng màn hình; khác mã máy chủ thì dựng cả image
#   may-cu.sh len <mã>       lên bản: chỉ đổi màn hình thì thay tệp tại chỗ, không đụng container nào;
#                            có đổi máy chủ mà không có migration thì chỉ khởi động lại ba phần máy chủ
#   may-cu.sh lui <mã>       trả về bản ngay trước <mã> (src.old-<mã>)
# Có migration mới hay đổi compose: script từ chối, dùng cách cũ (dừng ghi, sao lưu, migrate).
set -euo pipefail
umask 022

die() { echo "DỪNG: $*" >&2; exit 1; }
viec=${1:-} ma=${2:-}
[[ $viec =~ ^(dung|len|lui)$ && $ma =~ ^[0-9a-f]{7,40}$ ]] || die "cách dùng: may-cu.sh dung|len|lui <mã commit>"
cd "${MAY_CU_DIR:-/opt/elimaz-crm-thu}"
exec 9> .may-cu.lock
flock -n 9 || die "phiên khác đang deploy"
moi=src.new-$ma cu=src.old-$ma

# Những thư mục, tệp khác nhau giữa bản đang chạy và $1, trừ phần không vào image máy chủ.
khac_may_chu() {
  # diff trả 1 khi có khác nhau; 2 trở lên là lỗi thật, không được coi là "giống".
  local out rc=0
  out=$(diff -rq -x node_modules -x dist src "$1") || rc=$?
  [ "$rc" -le 1 ] || die "không so được src với $1"
  printf '%s\n' "$out" | sed -E -e "s#^Files src/(.*) and .* differ\$#\1#" -e "s#^Only in ($1|src)/?([^:]*): (.*)\$#\2/\3#" -e 's#^/##' |
    grep -vE '^$|^(console|docs|tests|scripts|reports|\.github|\.claude|docker/(kamal|console))(/|$)|^docker/compose\.(prod|kamal)\.yml$|^[^/]*\.md$' || true
}

# Thay tệp trong đúng thư mục gateway đang gắn: tệp mới trước, index.html sau cùng. Giữ tệp của bản trước để tab đang mở
# vẫn nạp được phần còn thiếu.
thay_man_hinh() {
  test -s "$1/console/dist/index.html" || die "$1 chưa có màn hình đã dựng"
  rsync -a --exclude=/index.html "$1/console/dist/" src/console/dist/
  cp "$1/console/dist/index.html" src/console/dist/.index.moi
  mv -f src/console/dist/.index.moi src/console/dist/index.html
}

thay_ma_nguon() { rsync -ac --delete --exclude=/console/dist --exclude=node_modules "$1/" src/; }

khoe() {
  local s n
  for _ in $(seq "${MAY_CU_CHO:-45}"); do
    n=0
    for s in api ingest worker; do
      [ "$(docker inspect "crm-thu-crm-$s-1" --format '{{.State.Health.Status}}' 2>/dev/null)" = healthy ] && n=$((n + 1))
    done
    [ "$n" = 3 ] && return 0
    sleep 1
  done
  return 1
}

bat_may_chu() { ./dc.sh up -d --no-build --no-deps --force-recreate crm-api crm-ingest crm-worker; }

dung() {
  compgen -G 'src.new-*' > /dev/null && die "đã có $(echo src.new-*), phiên khác đang chuẩn bị"
  test -s "crm-main-$ma.tgz" || die "thiếu crm-main-$ma.tgz"
  mkdir "$moi"
  tar xzf "crm-main-$ma.tgz" -C "$moi"
  local khac pid_image=
  khac=$(khac_may_chu "$moi")
  if [ -n "$khac" ]; then
    docker build -q -t "crm:thu-$ma" "$moi" > "build-$ma.log" 2>&1 &
    pid_image=$!
  fi
  docker run --rm --memory 3g --cpus 2 -v "$PWD/$moi:/w" -w /w/console node:24-alpine \
    sh -c 'npm ci --no-audit --no-fund && npm run build' > "console-$ma.log" 2>&1 || die "dựng màn hình lỗi, xem console-$ma.log"
  if [ -n "$khac" ]; then
    wait "$pid_image" || die "dựng image lỗi, xem build-$ma.log"
    echo "DUNG-XONG có đổi máy chủ"
  else
    echo "DUNG-XONG chỉ đổi màn hình"
  fi
}

len() {
  local nguon=$1 khac truoc bat_dau
  test -d "$nguon" || die "không có $nguon"
  khac=$(khac_may_chu "$nguon")
  if grep -qE '^(migrations|docker)(/|$)' <<< "$khac"; then
    die "có đổi migration hay compose, dùng cách có sao lưu:"$'\n'"$khac"
  fi
  truoc=$(docker inspect crm-thu-crm-api-1 --format '{{.Image}}')
  if [ -n "$khac" ]; then docker image inspect "$image" > /dev/null || die "thiếu image $image"; fi
  if [ "$viec" = len ]; then
    [ ! -e "$cu" ] || die "đã có $cu, bản này từng lên rồi"
    rsync -a --link-dest="$PWD/src" src/ "$cu/" # liên kết cứng; rsync và mv luôn tạo tệp mới nên bản cũ không bị sửa theo
    docker tag "$truoc" "crm:thu-truoc-$ma"
  fi
  bat_dau=$(date +%s)
  if [ -n "$khac" ]; then
    local ban_luu=sao-luu/ngay-truoc-$ma-$viec.dump
    rm -f "$ban_luu" # tệp có sẵn giữ quyền cũ, umask không đổi được
    (umask 077 && docker exec crm-thu-postgres-1 pg_dump -Fc -U postgres -d crm > "$ban_luu") || { rm -f "$ban_luu"; die "sao lưu lỗi, chưa đổi gì"; }
    docker tag "$image" crm:thu
    # Không có migration mới; bước này chỉ đồng bộ quyền mẫu, chạy khi bản cũ vẫn phục vụ.
    if ! ./dc.sh run --rm --no-deps crm-migrate > "migrate-$ma.log" 2>&1; then
      docker tag "$truoc" crm:thu
      die "crm-migrate lỗi, bản cũ vẫn chạy; xem migrate-$ma.log"
    fi
    bat_dau=$(date +%s)
    if ! bat_may_chu || ! khoe; then
      docker tag "$truoc" crm:thu
      bat_may_chu && khoe || die "bản mới không khỏe và lùi cũng không khỏe"
      die "bản mới không khỏe, đã lùi máy chủ về bản trước; màn hình chưa đổi"
    fi
  else
    # Các script cũ nhận ra bản đang chạy bằng nhãn image, nên gắn nhãn mới cho chính image đang chạy.
    [ "$viec" = lui ] || docker tag "$truoc" "crm:thu-$ma"
  fi
  thay_man_hinh "$nguon"
  thay_ma_nguon "$nguon"
  if [ -n "$khac" ]; then echo "XONG máy chủ khởi động lại trong $(($(date +%s) - bat_dau)) giây"; else echo "XONG chỉ thay màn hình, không tắt gì"; fi
}

case $viec in
dung) dung ;;
len)
  image=crm:thu-$ma
  len "$moi"
  rm -rf "$moi"
  ;;
lui)
  image=crm:thu-truoc-$ma
  rm -rf "src.hong-$ma"
  rsync -a --link-dest="$PWD/src" src/ "src.hong-$ma/"
  len "$cu"
  rm -rf "$cu"
  ;;
esac
