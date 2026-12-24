# Hàm dùng chung cho các script hook. Chạy được với bash 3.2 của macOS.
# shellcheck shell=bash

crm_root() { git -C "${CLAUDE_PROJECT_DIR:-$(pwd)}" rev-parse --show-toplevel; }

# Vùng rủi ro cao (ADR-25, Global Constraints của kế hoạch M0 bản 5).
HIGH_RISK_DIRS="internal/platform/tenancy internal/platform/queue internal/platform/commands internal/platform/idempotency internal/platform/db internal/platform/webhooks internal/platform/fieldcrypt internal/modules/identity internal/modules/inventory internal/httpapi/guard.go internal/modules/order internal/modules/promotion internal/modules/cash internal/modules/fulfillment/status.go internal/platform/files internal/imager internal/modules/catalog/internal/importer/apply.go internal/modules/catalog/article_html.go"

# Mã sinh: không sửa tay.
is_generated_path() {
  case "$1" in
    internal/httpapi/gen/*|internal/httpapi/routes_gen.go|console/src/api/*) return 0 ;;
    */internal/store/*|internal/store/*) return 0 ;;
  esac
  return 1
}

# Đường dẫn tương đối so với gốc repo. Chuẩn hóa Unicode (NFC) cả hai phía, vì macOS và git có thể
# trả cùng một tên thư mục có dấu ("Thời trang") theo hai cách mã hóa khác nhau.
# In ra rỗng nếu tệp nằm ngoài repo.
rel_to_root() {
  python3 - "$1" "$(crm_root)" <<'PY'
import os, sys, unicodedata
n = lambda p: unicodedata.normalize("NFC", os.path.abspath(p))
path, root = n(sys.argv[1]), n(sys.argv[2])
if path == root or path.startswith(root + os.sep):
    print(os.path.relpath(path, root))
PY
}
