# Cài đặt, phần máy chủ (việc 8): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** ba thứ màn Cài đặt cần mà máy chủ chưa có: thông tin shop, bảng phí ship báo khách, mẫu in có lịch sử.

**Cách làm:** thông tin shop là một khóa của `platform.settings`. Phí ship là bảng riêng, có hàm thuần chọn mức phí. Mẫu in là bảng chỉ thêm: mỗi lần Lưu là một bản mới, bản mới nhất là bản đang dùng, nên lịch sử có sẵn. **Công nghệ:** Go, pgx, sqlc, ogen, goose, `golang.org/x/net/html` (đang là thư viện kéo theo, chuyển thành dùng thẳng). **Spec:** `docs/plan/cai-dat.md` việc 3, 4, 5, 8; `docs/luong-nhanh/cai-dat.md`. **Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Hai mức phí cùng độ ưu tiên: mỗi lần ra một số khác nhau. `TestPickFee_TieIsStable` (CD-2).
2. Sửa bảng phí làm đổi phí của đơn đã lên. `TestFeeRules_OldOrdersUnchanged` (CD-2).
3. Mẫu in chứa mã chạy được, hoặc gửi SĐT khách ra ngoài qua đường dẫn ảnh. `TestValidateBody_Rejects` (CD-3).
4. Thông tin shop chưa nhập mà phiếu in ra chữ "null" hoặc ô trống không ai hay. `TestShopProfile_Missing` (CD-1).
5. Hai người cùng lưu, người sau đè mất người trước. Test 409 ở cả ba PR.

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| CD-1 | Thông tin shop | Việc 4; phiếu in của Đơn hàng | Không |
| CD-2 | Phí ship báo khách | Việc 3; form đơn | Không |
| CD-3 | Mẫu in và lịch sử | Việc 5; hộp In của Đơn hàng | Không |

Khóa quyền theo bảng ở `phan-quyen-may-chu.md`. PR nào chạy trước PQ-2 mà khóa chưa có thì tự thêm đúng khóa đó vào `Permissions`, `DefaultRoles` (vai trò đang có khóa nguồn), `docs/quyen.md`; PQ-2 bỏ qua khóa đã có.

---

## PR CD-1. Thông tin shop

**Model:** Sonnet. **Tệp:** tạo `internal/modules/fulfillment/shop_profile.go` và test, `internal/httpapi/handlers_shop_profile.go` và test; sửa `openapi/openapi.yaml`, `docs/quyen.md`.

```go
type ShopProfile struct { Name string; Phone logging.Phone; Address logging.Address; Business BusinessProfile }
type BusinessProfile struct { Name, Address, TaxCode, Place string } // hộ kinh doanh: lưu được, màn đang khóa
func GetShopProfile(ctx context.Context, tx pgx.Tx) (ShopProfile, int64, error)
func PutShopProfile(ctx context.Context, tx pgx.Tx, a Actor, version int64, p ShopProfile) error
```

- Lưu ở `platform.settings`, khóa `shop.profile`. Chưa có → mọi ô rỗng, version 0.
- Tên shop bắt buộc, tối đa 100 ký tự. SĐT đúng dạng hoặc rỗng. Địa chỉ tối đa 300. Mã số thuế 10 hoặc 13 số (chấp nhận dấu gạch trước 3 số cuối) hoặc rỗng.
- API `getShopProfile`: `GET /api/v1/settings/shop`, chỉ cần đăng nhập vì ai in phiếu cũng cần; `putShopProfile`: `PUT`, quyền `shop.settings.manage`. Lệch version → 409.
- Audit chỉ ghi tên ô đổi, không ghi SĐT, địa chỉ.
- `listAdminUnits` chuyển sang chỉ cần đăng nhập, nếu PQ-1 chưa làm.

- [ ] **Bước 1: test thất bại.** `TestShopProfile_Missing` (trả chuỗi rỗng, không null), `TestShopProfile_RoundTrip`, `TestShopProfile_Conflict`, `TestShopProfile_TaxCode` (10 số, `0123456789-001` nhận; 9 số từ chối), `TestShopProfile_AuditNoPhone`, `TestShopProfile_OtherTenant`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR CD-2. Phí ship báo khách

**Model:** Opus. **Tệp:** tạo `migrations/08xx_customer_fee_rules.sql`, `internal/modules/fulfillment/{fee_rules,fee_pick}.go` và test, `queries/fulfillment/fee_rules.sql`, `internal/httpapi/handlers_fee_rules.go` và test; sửa `openapi/openapi.yaml`, ADR-46.

Form của Nhanh đã chép đủ ô ngày 25/12 (`docs/luong-nhanh/cai-dat.md`). Máy chủ làm phần CRM dùng được:

| Ô của Nhanh | CRM |
|---|---|
| Tên, Độ ưu tiên 1 đến 30, Trạng thái, Ngày bắt đầu, Ngày kết thúc | Làm |
| Giá trị đơn, Số lượng sản phẩm, Khối lượng (Từ, Đến) | Làm. Món chưa có cân nặng tính bằng cân nặng mặc định trong cài đặt vận chuyển |
| Địa chỉ 2 cấp: nhiều tỉnh, nhiều xã phường | Làm |
| Phí cố định, Miễn phí vận chuyển | Làm |
| Kênh bán | Chỉ Admin, hiện sẵn; Website, Vpage khóa: website tự tính phí, Hộp chat chưa làm |
| Địa chỉ 3 cấp; Lấy theo bảng giá hãng; Liên hệ sau; Chọn hãng | Khóa: CRM dùng địa chỉ 2 cấp, mới nối SPX, chưa có giá SPX thật |

```sql
CREATE TABLE fulfillment.customer_fee_rules (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, name text NOT NULL, priority smallint NOT NULL CHECK (priority BETWEEN 1 AND 30),
  active boolean NOT NULL, starts_on date NOT NULL, ends_on date NULL,
  value_from bigint, value_to bigint, qty_from int, qty_to int, weight_from int, weight_to int,
  province_codes text[] NOT NULL DEFAULT '{}', ward_codes text[] NOT NULL DEFAULT '{}',
  fee bigint NOT NULL CHECK (fee BETWEEN 0 AND 10000000),
  version bigint NOT NULL DEFAULT 1, created_by uuid, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz);
```

```go
type FeeInput struct { Subtotal int64; Quantity, WeightGrams int; ProvinceCode, WardCode string; Day time.Time }
type FeePick struct { RuleID *uuid.UUID; RuleName string; Fee int64; HasRules bool }
func PickFee(rules []FeeRule, in FeeInput) FeePick // hàm thuần
```

- Chọn: đang bật, trong hạn (cả hai ngày, giờ Việt Nam), thỏa **mọi** điều kiện đã nhập; cận Từ và Đến đều tính cả. Số ưu tiên **nhỏ đứng trước**; bằng nhau thì dòng tạo sau thắng. Nhanh chỉ ghi "theo độ ưu tiên 1 đến 30", không nói số nào trước: ghi rõ trên màn "1 là ưu tiên cao nhất".
- Giá trị đơn: tiền hàng sau giảm từng dòng, trước giảm cả đơn và mã giảm giá.
- API quyền `fulfillment.settings.manage`: `listFeeRules`, `createFeeRule`, `updateFeeRule`, `deleteFeeRule` (xóa mềm) dưới `/api/v1/settings/shipping-fee-rules`; Copy do màn làm bằng `createFeeRule`. Tối đa 100 dòng.
- API `pickShippingFee`: `POST /api/v1/orders/shipping-fee`, quyền `order.create`, chỉ tính, `x-idempotency: exempt`. Thân gửi các món và địa chỉ; máy chủ tự lấy cân nặng.
- Lúc tạo đơn máy chủ vẫn lưu đúng `shippingFee` người dùng gửi: phí gợi ý sửa tay được, như Nhanh. Sửa bảng phí không động tới đơn đã lên.
- Audit khi thêm, sửa, xóa: phí cũ, phí mới.

- [ ] **Bước 1: test thất bại.** `TestPickFee` (bảng ca: đơn 499.999đ và 500.000đ với "từ 500.000đ miễn phí"; hết hạn hôm qua; bắt đầu ngày mai; tỉnh không khớp; xã khớp; không dòng nào thỏa → 0 và `HasRules = true`; chưa có dòng nào → `HasRules = false`). `TestPickFee_TieIsStable`. `TestPickFee_AllConditions` (đúng giá trị, sai số lượng → không lấy). `TestPickShippingFee_DefaultWeight`. `TestFeeRules_OldOrdersUnchanged`. `TestFeeRules_Validation` (Từ lớn hơn Đến, ưu tiên 0 và 31, phí âm → 422). `TestFeeRules_Conflict`, `TestFeeRules_OtherTenant`.
- [ ] **Bước 2:** như CD-1, reviewer `model: opus`.

## PR CD-3. Mẫu in và lịch sử

**Model:** Opus. **Tệp:** tạo `migrations/08xx_print_templates.sql`, `internal/modules/fulfillment/{print_templates,print_validate}.go`, `print_keywords.json` và test, `queries/fulfillment/print_templates.sql`, `internal/httpapi/handlers_print_templates.go` và test; sửa `openapi/openapi.yaml`, `docs/phu-thuoc.md`, ADR-46, `docs/quyen.md`.

```sql
CREATE TABLE fulfillment.print_template_versions (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, kind text NOT NULL CHECK (kind IN ('a4','a5','a4x4','k80','nhan','tra')),
  version int NOT NULL, body text NULL,             -- NULL: dùng mẫu gốc của CRM
  copies smallint NOT NULL CHECK (copies BETWEEN 1 AND 5),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL, UNIQUE (tenant_id, kind, version));
-- crm_app chỉ có SELECT, INSERT
```

```go
func ValidateBody(kind, body string) error // ErrTemplateUnsafe, ErrTemplateKeyword (kèm từ sai), ErrTemplateTooLong (quá 100 KB)
```

- Mẫu gốc vẫn nằm ở `console/src/screens/don/printTemplates.ts`; máy chủ chỉ giữ bản shop đã sửa. Lưu lại đúng bản cũ thì không thêm version.
- `ValidateBody` đọc bằng `x/net/html` theo **danh sách được phép**, sai là từ chối, không tự sửa: thẻ `section div span p br hr b strong i em u s h1`–`h4 ul ol li table thead tbody tr th td img`; thuộc tính `class style colspan rowspan src alt width height`; `style` chỉ nhận chữ, màu, canh lề, viền, khoảng cách, kích thước, không `url(`, `@import`, `expression`, `position`; `src` chỉ nhận `data:image/png|jpeg|webp` tối đa 50 KB. Không có thuộc tính nào tải thứ gì từ ngoài.
- Từ khóa: `print_keywords.json` ghi theo từng loại phiếu (tên, mô tả, nhóm, kiểu chữ/hình/lặp). Lấy đúng bộ `printData.ts` đang cấp. Từ khóa lạ, `{{#x}}` không đóng, `{{{x}}}` không phải hình → lỗi kèm đúng từ sai.
- API: `getPrintTemplates` (`GET /api/v1/settings/print-templates`, chỉ cần đăng nhập: ai in cũng cần) trả 6 loại, bản đang dùng, version, từ khóa; `savePrintTemplate` (`PUT …/{kind}`, quyền `print.templates.manage`; `body: null` là về mẫu gốc); `listPrintTemplateHistory`, `getPrintTemplateVersion` (quyền `print.templates.read`; lọc loại, người tạo, ngày).
- Version gửi lên lệch bản mới nhất → 409.

- [ ] **Bước 1: test thất bại.** `TestValidateBody_Accepts` (mẫu gốc cả 6 loại, chép vào testdata). `TestValidateBody_Rejects` (`<script>`, `onerror=`, `javascript:`, ảnh `https://…`, `style="background:url(…)"`, `<iframe>`, `<svg>`, `<style>`, thẻ viết hoa lẫn thường, thực thể mã hóa). `TestValidateBody_Keyword` (`{{tenn}}` → lỗi nêu `tenn`; thiếu `{{/sanPham}}`). `TestTemplate_SaveAndHistory`, `TestTemplate_BackToDefault`, `TestTemplate_Conflict`, `TestTemplate_AppendOnly`, `TestTemplate_OtherTenant`. `FuzzValidateBody` (không hoảng, đã nhận thì không còn thẻ ngoài danh sách).
- [ ] **Bước 2:** như CD-1, reviewer `model: opus`.
