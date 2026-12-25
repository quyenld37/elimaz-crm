#!/usr/bin/env bash
# TẠM (nhánh ci/thu-gia-von-2612, không gộp): chạy thử `crm recompute-variant-costs` trên image thật, dữ liệu giả.
set -euo pipefail
export COMPOSE_PROJECT=crm-ci CRM_IMAGE=crm:thu
CRM_FAKECARRIER_SECRET=$(openssl rand -hex 32); export CRM_FAKECARRIER_SECRET
EMAIL=chu-shop@elimaz.dev; BASE=http://127.0.0.1:4197
dc() { docker compose -p "$COMPOSE_PROJECT" -f docker/compose.dev.yml --profile app --profile devaccess --profile fakecarrier "$@"; }
sql() { dc exec -T postgres psql -U postgres -d crm -v ON_ERROR_STOP=1 -At -c "$1"; }
fail() { echo "HỎNG: $*"; exit 1; }
ok() { echo "ĐẠT: $*"; }

dc up -d --wait --build devaccess >/dev/null 2>&1
dc run --rm -T crm-migrate >/dev/null 2>&1
dc run --rm -T crm-migrate seed-dev "$EMAIL" >/dev/null 2>&1
dc run --rm -T crm-migrate seed-staging --customers 50 --orders 20 2>/dev/null | cut -c1-200
dc up -d --wait --no-deps crm-api crm-worker >/dev/null 2>&1
JWT=$(curl -fsS "http://127.0.0.1:4195/token?email=${EMAIL}"); echo "::add-mask::$JWT"
WH=$(sql "SELECT w.id FROM inventory.warehouses w JOIN platform.tenants t ON t.id=w.tenant_id WHERE t.name='ELIMAZ' AND w.code='MAIN'")

api() { # <method> <path> <thân> <mã mong>
  local out st
  out=$(curl -sS -w '\n%{http_code}' -X "$1" -H "Cf-Access-Jwt-Assertion: $JWT" -H "Origin: http://localhost:4192" \
    -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" --data "$3" "$BASE$2")
  st=${out##*$'\n'}; out=${out%$'\n'*}
  [[ $st == "$4" ]] || { echo "HỎNG: $1 $2 → $st $(jq -c '{error}' <<<"$out" 2>/dev/null)" >&2; exit 1; }
  printf '%s' "$out"
}
# phieu <import|export> <dòng JSON>: tạo, điền, ghi sổ; in phiếu đã ghi sổ
phieu() {
  local d id
  d=$(api POST /api/v1/inventory/documents "$(jq -nc --arg w "$WH" --arg k "$1" '{warehouseId:$w,kind:$k}')" 201); id=$(jq -r .id <<<"$d")
  d=$(api PUT "/api/v1/inventory/documents/$id/lines" "$(jq -nc --argjson v "$(jq .version <<<"$d")" --argjson l "$2" '{version:$v,lines:$l}')" 200)
  api POST "/api/v1/inventory/documents/$id/post" "$(jq -nc --argjson v "$(jq .version <<<"$d")" '{version:$v}')" 200
}
dong() { jq -nc --arg v "$1" --argjson q "$2" --argjson c "${3:-null}" 'if $c==null then [{variantId:$v,quantity:$q}] else [{variantId:$v,quantity:$q,unitCost:$c}] end'; }

echo "== 1. Nhập hàng qua API"
ids=()
for p in $(seq 1 13); do
  body=$(jq -nc --arg c "THU$p" '{code:$c,name:("Áo thử "+$c),status:"active",variants:[range(10)|{sku:($c+"-"+tostring),color:"Đỏ",size:("S"+tostring),price:500000}]}')
  r=$(api POST /api/v1/catalog/products "$body" 201)
  while read -r x; do ids+=("$x"); done < <(jq -r '.variants[].id' <<<"$r")
done
A=${ids[0]} B=${ids[1]} C=${ids[2]} D=${ids[3]} X=${ids[4]} CHUA=${ids[129]}
for v in "$A" "$C" "$D" "$X"; do phieu import "$(dong "$v" 10 100000)" >/dev/null; done
phieu import "$(dong "$B" 5)" >/dev/null
phieu export "$(dong "$X" 5)" >/dev/null
phieu import "$(dong "$A" 10 200000)" >/dev/null
phieu import "$(dong "$X" 10 200000)" >/dev/null
c2=$(phieu import "$(dong "$C" 10 200000)")
api PUT "/api/v1/inventory/documents/$(jq -r .id <<<"$c2")/posted" "$(jq -nc --argjson d "$c2" --argjson l "$(dong "$C" 10 300000)" '{version:$d.version,party:$d.party,note:"sửa giá",lines:$l}')" 200 >/dev/null
d2=$(phieu import "$(dong "$D" 10 200000)")
api POST "/api/v1/inventory/documents/$(jq -r .id <<<"$d2")/delete" "$(jq -nc --argjson d "$d2" '{version:$d.version}')" 204 >/dev/null
# 120 mã còn lại, mỗi mã một giá: quá hai lô 50 mã
phieu import "$(printf '%s\n' "${ids[@]:5:120}" | jq -Rnc '[inputs]|to_entries|map({variantId:.value,quantity:(.key%7+1),unitCost:(50000+.key*1000)})')" >/dev/null
echo "đã nhập: 125 mã có phiếu nhập, 5 mã chưa nhập"

gia() { sql "SELECT coalesce(avg_cost::text,'trống') FROM inventory.variant_costs WHERE variant_id='$1'"; }
moi() { sql "SELECT tenant_id, variant_id, coalesce(avg_cost::text,'trống') FROM inventory.variant_costs ORDER BY 1,2"; }
dau() { # dấu của mọi thứ lệnh không được đổi
  for t in inventory.stock_balances inventory.stock_ledger inventory.stock_documents inventory.stock_document_lines catalog.variants; do
    echo "$t $(sql "SELECT count(*), md5(coalesce(string_agg(t::text, '|' ORDER BY t::text),'')) FROM $t t")"
  done
}
chay() { dc exec -T crm-worker /crm recompute-variant-costs; }
moi >/tmp/goc; dau >/tmp/dau0; cat /tmp/dau0 | awk '{print "   " $1, $2}' | cut -d'|' -f1
echo "   dòng giá vốn máy chủ tự tính: $(wc -l </tmp/goc)"

echo "== 2. Xóa giá vốn (giả lập hàng nhập trước khi có tính năng), chạy lệnh"
sql "DELETE FROM inventory.variant_costs" ; [[ $(moi | grep -c . || true) == 0 ]] || fail "chưa xóa hết"
s=$(date +%s%3N); chay; rc=$?; echo "   mã thoát $rc, $(( $(date +%s%3N) - s )) ms"
moi >/tmp/lan1
kt() { local g; g=$(gia "$2"); [[ $g == "$3" ]] && ok "$1: $g" || fail "$1: $g, mong $3"; }
kt "nhập 10 giá 100.000 + 10 giá 200.000" "$A" 150000
kt "nhập không ghi giá" "$B" "trống"
kt "phiếu thứ hai sửa giá 200.000 thành 300.000" "$C" 200000
kt "phiếu thứ hai đã xóa" "$D" 100000
kt "nhập 10, xuất 5, nhập 10 giá 200.000" "$X" 166667
[[ -z $(gia "$CHUA") ]] && ok "mã chưa nhập kho không có dòng" || fail "mã chưa nhập có dòng"
diff /tmp/goc /tmp/lan1 >/tmp/khac && ok "$(wc -l </tmp/lan1) dòng trùng hệt số máy chủ tự tính lúc nhập" || { wc -l /tmp/khac; head -5 /tmp/khac; fail "lệch số máy chủ tự tính"; }

echo "== 3. Chạy lần hai"
ct() { sql "SELECT variant_id, ctid, updated_at FROM inventory.variant_costs ORDER BY 1"; }
ct >/tmp/c1; chay; ct >/tmp/c2; cmp /tmp/c1 /tmp/c2 && ok "không ghi lại dòng nào"

echo "== 4. Giá vốn đang sai thì sửa lại đúng"
sql "UPDATE inventory.variant_costs SET avg_cost = 1"; chay; moi | diff /tmp/goc - && ok "về đúng số"

echo "== 5. Không đụng tồn, sổ, phiếu, giá nhập"
dau | diff /tmp/dau0 - && ok "5 bảng không đổi"

echo "== 6. Database ngừng"
dc stop postgres >/dev/null 2>&1; set +e; chay 2>/tmp/err >/dev/null; rc=$?; set -e
head -c 300 /tmp/err; echo; [[ $rc == 1 ]] && ok "mã thoát 1" || fail "mã thoát $rc, mong 1"
dc up -d --wait postgres >/dev/null 2>&1; sleep 3; chay; moi | diff /tmp/goc - && ok "bật lại, chạy lại được"
echo "XONG HẾT"
