# Task 588 — Nhập Excel báo lỗi khi SKU thuộc mẫu đã xóa mềm

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (sửa nhỏ sau Task 570 S1, không có trong tệp PLAN; nguồn: "Việc phát hiện thêm" của `docs/tasks/task-570.md`). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ trong gói nội bộ `catalog/internal/importer` (không ra
  ngoài module): mới `importer.CodeProductDeleted` (mã lỗi dòng `product_deleted`), trường mới
  `importer.ExistingVariant.ProductDeleted` (struct literal ở test dùng tên trường nên không gãy), trường mới
  `importer.Refs.DeletedCodes`. Đổi hành vi, giữ chữ ký: `importer.Validate` (SKU thuộc mẫu đã xóa, mã mẫu của mẫu đã
  xóa → lỗi dòng), `importer.Recheck` (SKU vừa thuộc mẫu bị xóa sau khi kiểm → lỗi dòng). Chỗ dùng: `catalog/imports.go`
  (`existingRefs`, gọi từ `imports_validate.go` lúc kiểm và `imports_apply.go` lúc áp), `imports_apply_write.go:309`
  (`describeStep` đọc `ListVariantsBySKUs`, cột thêm không ảnh hưởng). Không đổi ký hiệu công khai của `catalog`.
- Gói phụ thuộc ngược (go list): `importer` chỉ được `internal/modules/catalog` nhập; `catalog` ← httpapi, cmd/crm,
  order, … nhưng public API không đổi.
- Operation OpenAPI bị chạm, oasdiff: không. `CatalogImportError.code` là chuỗi tự do (không enum); câu tiếng Việt đi
  trong `message`, màn hình hiện `message`.
- Chỗ dùng trên màn hình: không đổi (màn Nhập Excel hiện `message` của từng lỗi dòng).
- Câu sqlc, bảng, pha migration: không migration. `queries/catalog/imports.sql`: `ListVariantsBySKUs` thêm cột
  `product_deleted` (`p.deleted_at IS NOT NULL`); câu mới `ListDeletedProductCodes` (mã mẫu của người bán có trong tệp
  thuộc mẫu đã xóa, kể cả đã dọn — mã vẫn giữ chỗ theo QĐ-570-1). Bảng `catalog.products`, `catalog.variants` (chỉ đọc).
- Test sẽ chạy: `importer` (`TestValidate_DeletedProduct`, `TestRecheck_ProductDeletedAfterValidation` + test có sẵn
  của gói, gói nhỏ), `catalog` (`TestImport_SKUOfDeletedProduct`, `TestImport_CodeOfDeletedProduct`,
  `TestImport_DeletedProductOtherTenantAndSeller`, `TestApply_ProductDeletedAfterValidation` chạy lẻ bằng -run);
  cả gói catalog và gói phụ thuộc ở ci-task (`catalog/internal/importer/apply.go` nằm trong vùng rủi ro cao).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có gì về kiểm
  nhập Excel); trong catalog: `DeletedProductCode` (một mã, cho `CreateProduct`), `codeHeldByDeleted`
  (`softdelete.go`), `existingRefs` (nạp Refs cho cả kiểm và áp), `ListVariantsBySKUs`.
- Dùng lại / viết mới vì: dùng lại `existingRefs` và `ListVariantsBySKUs` (thêm một cột, không viết câu song song);
  `DeletedProductCode` chỉ nhận một mã, tệp có tới vài nghìn mã nên viết `ListDeletedProductCodes` nhận mảng (một
  truy vấn mỗi lần kiểm, cùng dạng `ListVariantsByProductCodes`). Lỗi dòng dùng lại `RowError`, `quoted`, `fail` có
  sẵn của importer.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.1 Chủ dữ liệu: chỉ đọc bảng của catalog trong catalog. 5.2 Không ghi bảng module khác. 5.3 không áp dụng: không đọc
module khác. 5.4 Nguyên tử: kiểm chỉ đọc; áp vẫn tất cả hoặc không (Recheck trước khi ghi, trong transaction đã khóa
mẫu). 5.5, 5.6 không áp dụng: không sự kiện, không gọi ra ngoài. 5.7 Tenant: câu mới chạy trong `tenancy.WithTenant`
(RLS) và lọc `seller_id`; test mẫu đã xóa của tenant khác và người bán khác không ảnh hưởng. 5.8 không nhập net/http.
5.9 không áp dụng: không đường HTTP mới. 5.10, 5.11 không áp dụng. 5.12 Theo mẫu có sẵn: lỗi dòng của importer.

6.1 Đồng thời: mẫu bị xóa giữa lúc kiểm và lúc áp → lúc áp `existingRefs` đọc lại sau khi khóa mẫu (`LockProductsByIDs`
FOR UPDATE; xóa mẫu cũng khóa dòng mẫu) → Recheck báo lỗi, không ghi gì (test). 6.2 không áp dụng: không đường ghi mới.
6.3 Thứ tự khóa không đổi (không thêm khóa). 6.4 Việc áp chạy lại: câu mới chỉ đọc, gán lại Refs mỗi lần. 6.5 READ
COMMITTED như cũ. 6.6–6.8 không áp dụng. 6.9 `ListDeletedProductCodes` lọc theo unique `(tenant_id, seller_id, code)`
của products. 6.10 không áp dụng: không tiền. 6.11 Quy luật: "tệp chạm SKU hay mã của mẫu đã xóa không bao giờ ra
ready" — test bảng ca. 6.12 Lời báo chỉ có SKU, mã mẫu (không dữ liệu cá nhân). 6.13 Quyền không đổi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Kiểm tệp (thuần): SKU của mẫu đã xóa (cùng mã → thêm lỗi Mã mẫu; mã khác) → `product_deleted` ở SKU; mã mẫu đã xóa với SKU mới → một lỗi ở dòng đầu của mẫu; lời báo nói "đã xóa" + "khôi phục"; plan rỗng; mẫu chưa xóa vẫn update | `TestValidate_DeletedProduct` (4 ca) | `go test -count=1 -run '^TestValidate_DeletedProduct$' ./internal/modules/catalog/internal/importer/` (sau gofumpt); cả gói: `go test -race -count=1 ./internal/modules/catalog/internal/importer/` | `ok …/catalog/internal/importer 0.471s`; cả gói `ok … 2.088s` |
| Áp: SKU thuộc mẫu vừa bị xóa sau khi kiểm → `product_deleted` ở SKU (biến thể sửa và giữ nguyên), Mã mẫu `changed_since_validation` | `TestRecheck_ProductDeletedAfterValidation` | cả gói importer như trên | ok |
| PostgreSQL thật: tệp sửa giá SKU của mẫu đã xóa → invalid đúng 3 lỗi, không giá nào đổi; khôi phục mẫu rồi tải lại → ready, update 1 | `TestImport_SKUOfDeletedProduct` | `go test -race -count=1 -run '^(TestImport_SKUOfDeletedProduct\|TestImport_CodeOfDeletedProduct\|TestImport_DeletedProductOtherTenantAndSeller\|TestApply_ProductDeletedAfterValidation\|TestImport_ThreePriceChanges\|TestImport_OptionTakenInDatabase\|TestImport_BarcodeTakenInDatabase)$' -v ./internal/modules/catalog/` | `--- PASS` cả 7; `ok elimaz.com.vn/crm/internal/modules/catalog 10.547s` |
| Mã mẫu của mẫu đã xóa + SKU mới → báo ngay lúc kiểm (trước đây chỉ failed `code_taken` lúc áp) | `TestImport_CodeOfDeletedProduct` | như trên | PASS |
| Mẫu đã xóa cùng mã, cùng SKU ở tenant khác và người bán khác không ảnh hưởng: ready, create 1 | `TestImport_DeletedProductOtherTenantAndSeller` | như trên | PASS |
| Mẫu bị xóa giữa lúc kiểm (ready) và lúc áp → failed `product_deleted`, không giá nào đổi | `TestApply_ProductDeletedAfterValidation` | như trên | PASS |
| Mọi cổng tĩnh (lint, gofumpt, gen, test kiến trúc, jscpd, gitleaks, oasdiff) + test gói đổi (`-race`: catalog, importer) và gói phụ thuộc | ci-task | `ci-task.sh` của scripts/agent: lượt 1 bị cắt (giới hạn lệnh nền 10 phút), lượt 2 đỏ chỉ gofumpt `validate_test.go:551` (test (1)–(6) xanh) — đã sửa, lượt 3 xanh | `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46245572492`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 74138341…)`; static success, test (1)–(6) success |
| Test nhập có sẵn không đổi hành vi | `TestImport_ThreePriceChanges`, `TestImport_OptionTakenInDatabase`, `TestImport_BarcodeTakenInDatabase` | như trên | PASS |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Task không có trong tệp PLAN; phạm vi lấy từ "Việc phát hiện thêm" của Task 570.
- Làm thêm (cùng gốc lỗi, rẻ): mã mẫu của mẫu đã xóa với SKU mới cũng báo ngay lúc kiểm, và Recheck lúc áp báo
  `product_deleted` khi mẫu bị xóa sau khi kiểm (QĐ-588-1, QĐ-588-2).
- Lượt ci-task đầu bị lệnh nền của phiên cắt sau 10 phút (giới hạn mặc định), giữa lúc chờ GitHub; nhánh tạm
  `ci/task-588` còn lại được lượt sau ghi đè và tự xóa.

## Quyết định thay chủ shop

- QĐ-588-1: Mã lỗi dòng mới `product_deleted` (không dùng lại `sku_belongs_to_other_product` hay `code_taken`): lời
  báo nói rõ "mẫu đã xóa: khôi phục ở mục Đã xóa rồi tải tệp lên lại, hoặc đổi SKU/mã". Mã là chuỗi tự do trong
  `CatalogImportError.code`, màn hình hiện `message`, nên không đổi hợp đồng. Phương án khác: dùng mã cũ (nhân viên
  không biết phải khôi phục).
- QĐ-588-2: Mã mẫu của mẫu đã xóa (kể cả đã dọn sau 30 ngày, mã vẫn giữ chỗ theo QĐ-570-1) báo một lỗi ở dòng đầu
  của mẫu lúc kiểm. Khi SKU cũng thuộc mẫu đó, dòng có cả hai lỗi (Mã mẫu, SKU) — mỗi ô một lỗi. Phương án khác: chỉ
  báo SKU (mã mẫu mới với SKU mới vẫn để tới lúc áp mới failed `code_taken`, khó hiểu hơn).
- QĐ-588-3: Không tự khôi phục mẫu khi nhập (trái ý người xóa, ADR-49); không cho nhập "sửa ngầm" mẫu đang ẩn.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1, 29/11/2026, trên bản đã gộp main 7b6d3874).

- Không có phát hiện phải sửa. Reviewer đã kiểm: mã mẫu viết hoa trước khi tra `DeletedCodes` (ca "dam01" chữ thường
  có test); unique `products_code_key` áp mọi dòng nên một mã không vừa thuộc mẫu đã xóa vừa thuộc mẫu sống, câu mới
  bắt cả mẫu đã dọn; lọc `seller_id` + RLS; lúc áp `existingRefs` đọc lại sau `lockPlan` (FOR UPDATE) nên thấy lần xóa
  đã commit; thứ tự khóa không đổi; `existingRefs` gán lại map mỗi lần (chạy lại an toàn).
- Ca để ngỏ (không sai dữ liệu, như trước task): mẫu mới tạo rồi xóa ngay giữa lúc kiểm và lúc áp → unique của database
  chặn, bản nhập failed `code_taken`.
- Sau gộp main: `go vet ./internal/modules/catalog/...` sạch; `go test -race -count=1 ./internal/modules/catalog/internal/importer/`
  → `ok 2.189s`; 4 test mới của catalog → `ok 6.599s`.
