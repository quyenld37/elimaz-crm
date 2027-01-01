# shellcheck shell=bash
# Dùng chung cho len-ban.sh, lui-ban.sh, ban-dang-chay.sh (source, không chạy thẳng): kiểm tham số và biến môi trường.
# GitHub đặt biến ở workflow len-ban.yml; trên máy Mac đọc ~/.config/elimaz-crm/may-thu.env (KEY=giá trị, quyền 600).
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
tep_may="$HOME/.config/elimaz-crm/may-thu.env"
if [ -z "${CRM_HOST:-}" ] && [ -f "$tep_may" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$tep_may"
  set +a
fi
for v in CRM_HOST CRM_DOMAIN HOOKS_DOMAIN FILES_ORIGIN CRM_KAMAL_SECRETS; do
  [ -n "${!v:-}" ] || { echo "Thiếu biến $v (đặt trong $tep_may)" >&2; exit 2; }
done

# doc_tham_so <mã commit> [het|may-chu|man-hinh]: đặt sha và phan (danh sách may-chu, man-hinh).
doc_tham_so() {
  sha=${1:-}
  [[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "Cần mã commit đủ 40 ký tự, đang là '$sha'" >&2; exit 2; }
  case "${2:-het}" in
    het) phan=(may-chu man-hinh) ;;
    may-chu | man-hinh) phan=("$2") ;;
    *) echo "Phần '$2' không phải het, may-chu, man-hinh" >&2; exit 2 ;;
  esac
}
cau_hinh() { case "$1" in may-chu) echo docker/kamal/crm.yml ;; man-hinh) echo docker/kamal/console.yml ;; esac; }
ten_image() { case "$1" in may-chu) echo ghcr.io/quyenld37/crm ;; man-hinh) echo ghcr.io/quyenld37/crm-console ;; esac; }

# ban_dang_chay <phần>: in mã commit đang chạy; chưa có gì chạy thì in rỗng. Không nối được máy thì lỗi. Các vai trò chạy
# khác bản nhau (lần lên bản trước đứt giữa chừng) cũng là lỗi.
ban_dang_chay() {
  local ra vai dong=""
  local cac_vai=(web)
  [ "$1" != may-chu ] || cac_vai=(worker api ingest)
  for vai in "${cac_vai[@]}"; do
    ra=$(kamal app version -q --roles "$vai" -c "$(cau_hinh "$1")" --version=khong-dung) || return 1
    ra=$(grep -oE '[0-9a-f]{40}' <<<"$ra" | tail -1 || true)
    dong+="${ra:-khong-co}"$'\n'
  done
  dong=$(printf '%s' "$dong" | sort -u)
  if [ "$(wc -l <<<"$dong")" -ne 1 ]; then
    echo "Các vai trò đang chạy khác bản nhau: $(tr '\n' ' ' <<<"$dong")" >&2
    return 1
  fi
  [ "$dong" = khong-co ] || echo "$dong"
}
