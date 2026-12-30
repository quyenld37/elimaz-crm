# Đối soát COD, phần máy chủ (việc 8): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`, `docs/plan/tien-cod.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm,
> số dòng lấy từ `main` ngày 30/12: trước khi code đọc lại, khác thì theo mã.

Trạng thái: **bản 1, 30/12/2026, chờ chủ shop duyệt** cùng `docs/plan/tien-cod.md` bản 2.

**Mục tiêu:** bổ sung mấy thứ màn Đối soát cần mà máy chủ chưa có. Phần lõi (đọc tệp, khớp, chốt, ghi sổ, lệch, quá
hạn, tiền phải hoàn) đã có và có test từ M3; **không viết lại.**

**Đã có, dùng nguyên:** `importCodStatement`, `listCodStatements`, `countCodStatements`, `getCodStatement`,
`confirmCodStatement`, `listCodDiscrepancies`, `previewCodAdjustment`, `createCodAdjustment`, `listCodOverdue`,
`listReconcileFindings`, `listRefundObligations`, `countRefundObligations`, `payRefundObligation`,
`waiveRefundObligation`. Client của màn hình đã sinh sẵn (`console/src/api/sdk.gen.ts`).

**Công nghệ:** Go, pgx, sqlc, ogen, goose; `internal/platform/xlsx` (bọc excelize, đã dùng cho tệp mẫu khác).

## Chỗ dễ sai, người soát xem kỹ

1. Tệp mẫu tải về mà chính máy chủ đọc không được vì lệch tên cột. `TestTemplate_ParsesBack` (DS-2).
2. Kế toán có quyền nhập mà không tải tệp lên được vì thiếu `files.upload`. `TestAccounting_CanImportEndToEnd` (DS-3).
3. Mở quyền cho kế toán làm lọt luôn `cash.adjust`. `TestDefaultRoles_Content`, `TestFunctions_UnlockedScreens` (DS-3).
4. Chốt một bảng kê không có dòng nào khớp: trạng thái sang "Đã chốt" nhưng không đồng nào được ghi.
   `TestConfirm_NothingToPost` (DS-4).
5. Tổng tiền ở dòng Tổng của danh sách lệch với tổng các dòng đang lọc. `TestListStatements_TotalsFollowFilters` (DS-1).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng | Model |
|---|---|---|---|---|
| DS-1 | Ngày đối soát, Ghi chú, lọc và tổng ở danh sách | Việc 2 | Không | Sonnet |
| DS-2 | Tải tệp mẫu | Việc 2 | Không | Sonnet |
| DS-3 | Quyền cho kế toán | Việc 1, 2, 3 | Không | Opus |
| DS-4 | Chặn chốt bảng kê không ghi được dòng nào | Việc 3 | Không | Sonnet |

Bốn PR không phụ thuộc nhau. `cash` và `identity` thuộc `HIGH_RISK_DIRS`: cả bốn qua `reviewer`; DS-3 gọi `model: opus`.

---

## PR DS-1. Ngày đối soát, Ghi chú, lọc và tổng ở danh sách

**Tệp:** tạo `migrations/08xx_cod_statement_date_note.sql`; sửa `queries/cash/statements.sql`,
`internal/modules/cash/area_statements.go` và test, `internal/httpapi/handlers_cod_statements.go` và test,
`openapi/openapi.yaml`.

```sql
ALTER TABLE cash.cod_statements
  ADD COLUMN statement_date date NULL,
  ADD COLUMN note text NULL CHECK (char_length(note) <= 500);
```

- **Nhập:** `ImportCodStatementRequest` (`openapi.yaml:25826`) thêm `statementDate` (date, không bắt buộc) và `note`
  (tối đa 500 ký tự). `ImportStatementInput` (`area_statements.go:141`) thêm hai trường. Ngày ở tương lai → 422.
- **Đọc:** `CodStatement` (`:25860`) thêm `statementDate`, `note`, và ba tổng: `orderCount` (số dòng có `shipment_id`),
  `feeTotal` (tổng `fee_amount + other_fee`), `netTotal` (tổng `net_amount`). Ba tổng tính bằng truy vấn con trong
  `ListStatements` (`statements.sql:31`); bảng kê chưa đọc xong thì là 0.
- Cột "Ngày thanh toán" của màn: `statementDate`, không có thì `periodTo` (đã có, là ngày chuyển tiền muộn nhất trong tệp).
- **Lọc** cho `listCodStatements` (`:7326`) và `countCodStatements` (`:7354`), cùng một bộ: `status` (đã có ở list, thêm
  cho count), `carrierAccountId` (đã có), `createdFrom`, `createdTo` (ngày, giờ Việt Nam), `trackingCode` (khớp đúng mã,
  không phân biệt hoa thường), `orderCode` (khớp đúng mã đơn), `code` (ô "ID": khớp đuôi của `id`, tối thiểu 6 ký tự).
- **Tổng theo bộ lọc:** `countCodStatements` trả thêm `feeTotal`, `netTotal` của mọi bảng kê đang lọc, cho dòng Tổng ở
  đáy bảng.
- Ghi chú là chữ tự do của kế toán: không ghi vào log, audit chỉ ghi "có ghi chú".
- Chỉ mở rộng hợp đồng: trường mới đều không bắt buộc ở yêu cầu; ở câu trả lời thì thêm vào `required` được vì client
  sinh lại cùng PR.

- [ ] **Bước 1: test thất bại.** `TestImport_DateAndNote`, `_NoteTooLong`, `_FutureDate`.
  `TestListStatements_Sums` (3 dòng khớp, 1 dòng ngoài hệ thống → `orderCount` 3). `TestListStatements_FilterTracking`,
  `_FilterOrderCode`, `_FilterCreated`, `_FilterCode`. `TestListStatements_TotalsFollowFilters`.
  `TestListStatements_OtherSeller` (nhân viên chỉ thấy bảng kê của shop mình, như `seller_scope_test.go` đang kiểm).
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → đánh ✅.

## PR DS-2. Tải tệp mẫu

**Tệp:** tạo `internal/modules/cash/statement_template.go` và test; sửa `internal/httpapi/handlers_cod_statements.go`,
`openapi/openapi.yaml`.

```go
func StatementTemplate() ([]byte, error) // .xlsx: dòng 1 tiêu đề, dòng 2 ví dụ
```

- Tên cột lấy thẳng từ `formats.ElimazV1()` (`internal/formats/elimaz_v1.go`), không gõ lại, để tệp mẫu không bao giờ
  lệch với bộ đọc. Thứ tự: `ma_van_don`, `tien_cod`, `phi_van_chuyen`, `phi_khac`, `thuc_nhan`, `ngay_chuyen`.
- Dòng ví dụ: mã vận đơn giả `VD000000001`, số tròn, ngày `30/12/2026`. Không dùng mã thật.
- API `getCodStatementTemplate`: `GET /api/v1/cod-statements/template`, quyền `cash.statements.import`, trả tệp
  `mau-doi-soat-cod.xlsx`. Chép cách trả tệp của `getFallbackTemplate` (`openapi.yaml:12437`,
  `order/fallback_template.go:118`).

- [x] **Bước 1: test thất bại.** `TestTemplate_ParsesBack` (đưa tệp mẫu qua đúng bộ đọc của `elimaz_v1`: 1 dòng, không
  lỗi). `TestTemplate_HeadersMatchFormat`. `TestTemplate_PermissionRequired`.
- [x] **Bước 2:** như DS-1.

## PR DS-3. Quyền cho kế toán

Chủ shop chốt 30/12: kế toán được nhập tệp và chốt; điều chỉnh vẫn chỉ chủ shop.

**Tệp:** tạo `migrations/08xx_accounting_cod_permissions.sql`; sửa `internal/modules/identity/{functions.go,
functions.tsv}` và test, `docs/quyen.md`, `docs/plan/phan-quyen-bang-khop.md`.

| Khóa | Đang có | Sau PR |
|---|---|---|
| `cash.cod.read` | owner, accounting, director | Không đổi |
| `cash.statements.import` | owner | owner, **accounting** |
| `cash.statements.confirm` | owner | owner, **accounting** |
| `files.upload` | accounting chưa có, dù `docs/quyen.md:156` ghi là có từ M3 | thêm **accounting** |
| `cash.adjust` | owner | Không đổi |
| `cash.refunds.record` | owner, accounting | Không đổi |
| `cash.refunds.waive` | owner | Không đổi |

- `cash.statements.import`, `cash.statements.confirm` đang nằm trong `ownerMoney` (`functions.go:167-170`): rút hai khóa
  này ra. Dòng 203 của `functions.tsv` ("Đối soát đơn tự vận chuyển", đang `locked`) đổi thành `ready`, gắn
  `cash.statements.import` kèm `cash.statements.confirm` và `files.upload` ở cột `with`, `default_for` là `accounting`.
- Dòng 515 ("Chênh lệch đối soát COD") và 362 ("Báo cáo đơn đối soát chưa chuyển tiền"): đổi thành `ready`, gắn
  `cash.cod.read`, giữ `default_for` đang có của dòng đó.
- Nhóm "Đối soát viên" (`reconciler`, `roles.go:40`) hiện không có khóa nào ở đây. **Không cấp** ở PR này: chủ shop mới
  chốt cho kế toán. Ghi vào mục Chưa rõ.
- Migration cấp ba khóa cho nhóm `accounting` đã bị sửa tay, theo mẫu `0870_unlocked_screens_permissions.sql`. Nhóm chưa
  sửa tay thì `SyncDefaultRoles` tự lo.

- [ ] **Bước 1: test thất bại.** Cập nhật `TestDefaultRoles_Content`, `TestSyncDefaultRoles_M3`, `TestFunctions_States`,
  `TestPermissionsDoc_MatchesCode`. Giữ nguyên, phải còn xanh: `TestFunctions_UnlockedScreens` (nhóm CSKH không có
  `cash.adjust`, `cash.statements.import`). Thêm `TestAccounting_NoAdjust`, `TestAccounting_CanImportEndToEnd` (tài
  khoản kế toán: tạo upload → hoàn tất → nhập → chốt, đều 2xx; gọi `createCodAdjustment` → 403).
  `TestMigration_CustomizedAccountingRole`.
- [ ] **Bước 2:** như DS-1, reviewer `model: opus`.

## PR DS-4. Chặn chốt bảng kê không ghi được dòng nào

Hiện `ConfirmStatement` chỉ đòi `status = 'matched'`. Bảng kê toàn dòng "Ngoài hệ thống" vẫn chốt được, sang "Đã chốt",
nhưng `PostBatchLines` không ghi gì vì không dòng nào có `shipment_id`. Plan module (việc 3) yêu cầu không cho chốt.

**Tệp:** sửa `internal/modules/cash/area_statements.go` và test, `queries/cash/statements.sql`,
`internal/httpapi/errors_cash.go`, `openapi/openapi.yaml`.

- Trước khi chốt, đếm dòng có `shipment_id`. Bằng 0 → `ErrStatementNothingToPost` → 409 `statement_nothing_to_post`.
- Lỗi mới: sentinel → `errors_cash.go` → `x-error-codes` → `errors_snapshot_test.go`.
- Từ chối không lưu vào `Idempotency-Key`, như các từ chối khác của lệnh này.

- [x] **Bước 1: test thất bại.** `TestConfirm_NothingToPost`. `TestConfirm_OneMatchedAmongExternal` (vẫn chốt được, ghi
  đúng một dòng). Các test chốt đang có phải còn xanh.
- [x] **Bước 2:** như DS-1.

---

## Màn hình dùng API có sẵn thế nào

Ghi lại để phiên dựng màn không đoán. Không cần sửa máy chủ.

| Màn | Điều cần biết |
|---|---|
| Trạng thái ở danh sách | `imported`, `parsing`, `parsed` → "Đang đọc tệp"; `parse_failed` → "Tệp lỗi" (chi tiết ở `parseError`); `matched` → "Chờ chốt"; `confirmed` → "Đã chốt" |
| Tải tệp lên | `createUpload` (mục đích `cod_statement`) → PUT lên địa chỉ ký sẵn, hạn 15 phút → `completeUpload` → `importCodStatement`. `.xlsx` hoặc `.csv`, 10 MiB, tối đa 50.000 dòng, 60 cột |
| Tệp trùng | 409 `statement_duplicate` kèm `statementId` để dẫn tới lần nhập trước |
| Năm nhóm ở việc 3 | `getCodStatement` trả `totals[]` theo `matchStatus`: `matched` Khớp, `amount_mismatch` Lệch tiền, `external` Ngoài hệ thống, `duplicate` Trùng, `fee_only` Chỉ có phí; `pending` là đang khớp. Tổng không đổi theo bộ lọc dòng |
| Chốt | Gửi `version`; lệch → 409 `statement_changed` → tải lại. Trả về kèm `warnings` không chặn |
| Lệch đối soát | Ba loại: `statement_line`, `open_remainder`, `remitted_then_returned`. Chỉ bảng kê **đã chốt** mới sinh dòng `statement_line` |
| Điều chỉnh | Hai cách: `reverse`, `move`. `previewCodAdjustment` trả `token`; ghi bằng token đó, cũ → 409 `preview_stale` |
| Chưa chuyển tiền | Hạn lấy từ `codOverdueDays` trong cài đặt `fulfillment`, mặc định 14 ngày. Trang đầu có `summary[]` theo hãng; màn tự cộng thành một dòng tổng |
| Tiền phải hoàn | Ghi đã hoàn chỉ có **số tiền và mã tham chiếu**, không có ô chọn tiền mặt hay chuyển khoản. Ghi hoàn: `cash.refunds.record` (chủ shop, kế toán). Bỏ: `cash.refunds.waive` (chủ shop), bắt buộc lý do. Lý do của khoản hoàn có 5 loại: hủy đơn, khách trả hàng, đổi hàng, giao một phần, thu thừa |

## Chưa làm ở đợt này

- Xuất dữ liệu danh sách đối soát: khóa theo plan module.
- Đọc thẳng tệp hay API của SPX: SPX chưa cung cấp (`docs/carriers/spx.md`). `Capabilities.Statement` vẫn `false`.
- Màn đổi `codOverdueDays`: khóa; máy chủ đã có sẵn chỗ lưu.
- Hạn giữ tệp 400 ngày ghi trong chú thích `purposes.go` chưa được đặt ở đâu trong module `cash`. Ngoài phạm vi; ghi lại
  để không quên.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Nhóm "Đối soát viên" có được nhập tệp, chốt không | Tạm không cấp; chủ shop mới chốt cho kế toán |
| Ô "ID" của Nhanh là số tăng dần, CRM dùng uuid | Hiện 8 ký tự cuối của `id`, lọc theo đuôi |
| Hai dòng "Chênh lệch đối soát COD", "Báo cáo đơn đối soát chưa chuyển tiền" của bảng tích | DS-3 để nguyên khóa: mỗi khóa chỉ là khóa chính của một dòng, `cash.cod.read` đã thuộc dòng "Xem tiền thu hộ và khoản phải hoàn" (Kế toán, Giám đốc đã có). Quyền xem không đổi |

## Đã đổi so với plan module, cần chủ shop biết

| Plan module viết | Theo mã thật | Đã sửa plan module |
|---|---|---|
| Ghi đã hoàn: chọn tiền mặt hoặc chuyển khoản | Máy chủ chỉ có số tiền và mã tham chiếu | Đổi thành ô Mã tham chiếu |
| Tiền phải hoàn: 3 lý do | Có 5 lý do (thêm đổi hàng, thu thừa) | Ghi đủ 5 |
| Lệch đối soát hiện ngay sau khi nhập tệp | Chỉ có sau khi chốt | Ghi rõ |
| Kế toán nhập tệp được khi có quyền nhập | Còn thiếu quyền tải tệp lên | DS-3 cấp thêm |
