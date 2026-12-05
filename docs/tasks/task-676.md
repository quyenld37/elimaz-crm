# Task 676 — Website: gửi số tồn khi còn ít (lowStockQuantity)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — phiên điều phối giao 05/12 theo lựa chọn của chủ shop "CRM gửi số tồn khi còn ít", để website vẫn hiện "Chỉ còn N". Dùng ngưỡng sắp hết có sẵn của website (`webcatalog.LowStockMax` = 3, đúng `low` của `/web/availability`), không đổi ngưỡng. (Số 670–675 đã dùng ở các worktree Zalo nên lấy 676.)

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `webcatalog.WebAvailability` thêm trường `LowQuantity` (dùng ở `internal/httpapi/web/availability.go` và `internal/queries/webcatalog/availability_test.go`; struct vẫn so được bằng `==`); `webcatalog.WebVariant` thêm `LowQuantity` (dùng ở `internal/httpapi/web/catalog.go`; `webcatalog_test.go` chỉ đọc từng trường). Hàm mới không xuất: `webcatalog.lowQuantity`, `web.lowStockOut`. Không đổi chữ ký hàm nào.
- Gói phụ thuộc ngược (go list): `internal/queries/webcatalog` ← `internal/httpapi/web` ← `internal/httpapi`.
- Operation OpenAPI bị chạm, oasdiff: `webAvailability` (`WebAvailabilityItem.lowStockQuantity`) và các operation trả `WebVariant` (`webCatalogProducts`…, `WebVariant.lowStockQuantity`). Trường mới int32, nullable, không bắt buộc, chỉ ở phản hồi → oasdiff không có thay đổi phá vỡ. Không bắt buộc để bản đệm ghi trước bản này vẫn giải mã được.
- Chỗ dùng trên màn hình: không (console chỉ có mã sinh `console/src/api/*.gen.ts` đổi kiểu, không màn nào dùng).
- Câu sqlc, bảng, pha migration: không; dùng cột `available` có sẵn của `AvailabilityOf`, `VariantsOf`.
- Bộ đệm web: JSON từng biến thể ở `SpaceAvailability` (5 s, xóa sớm theo `stock.changed` qua `internal/wiring/webcache`, `EntityVariant`) và `SpaceProduct`/`SpaceProductsPage` (60 s, chỉ làm mới theo sự kiện mẫu — như `available` hiện nay) mang luôn trường mới; không đổi khóa, hạn, cách làm mới.
- Test sẽ chạy: `internal/queries/webcatalog`, `internal/httpapi/web`, `internal/httpapi` (cổng kiểm task, từ xa).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `webcatalog.LowStockMax` (ngưỡng web, 3), `queries.LowStockMax` (= 2, ngưỡng màn CRM theo mockup 29/11 — không dùng cho web để `lowStockQuantity` khớp `low`), `gen.OptNilInt32`.
- Dùng lại / viết mới vì: một hàm `lowQuantity` trong webcatalog cho cả availability và danh mục, thay biểu thức `Low` cũ (để `Low` và `LowQuantity` không thể lệch); `lowStockOut` là một chỗ đổi sang JSON (null khi 0) cho cả hai route.

## Soát thiết kế

- 5.x (kiến trúc): chỉ thêm trường đọc ở lớp đọc web (`internal/queries/webcatalog`, đọc view `_v` đã công bố), không đổi quyền (`web.catalog.read`), không ghi, không gọi ngoài. Hợp đồng chỉ thêm, không bắt buộc.
- 6.x (đồng thời): không ghi, không khóa; số chỉ để hiện (đặt hàng luôn kiểm tồn ở CRM). Độ trễ như `available` hiện có: availability ≤ 5 s (xóa sớm theo `stock.changed`), danh mục ≤ 60 s.
- Tiền, dữ liệu cá nhân, hàng đợi: không áp dụng (không chạm).
- Đưa bản mới lên: bản đệm cũ không có khóa → phản hồi không có `lowStockQuantity` trong tối đa 5 s / 60 s, không lỗi (test `TestWebAvailability_OldCacheEntry`); website hiểu thiếu khóa như null.

## Giao diện

Không áp dụng: không chạm `console/src` ngoài mã sinh `console/src/api/*.gen.ts`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Lớp đọc: còn 2, 2 (7 trừ 5 đã giữ), 3 (biên) → `LowQuantity` 2, 2, 3; còn 4, 0 → 0; sau khi xuất hết → 0 | `internal/queries/webcatalog` `TestAvailability` | cổng kiểm task từ xa (blacksmith, run 47470541261, `-race`) | `REMOTE-TEST XANH`, `CI-TASK XANH`; gói webcatalog `ok` |
| `/web/availability`: `lowStockQuantity` 2, 2 và `null` (có khóa) cho biến thể hết; lần 1 đọc database, lần 2 đọc bộ đệm (Valkey thật) ra cùng số | `internal/httpapi/web` `TestWebAvailability` | như trên | qua (lượt 1, run 47469878920, đỏ vì test dùng env không bộ đệm: nguồn `db_fallback`; sửa test sang Valkey thật, lượt 2 xanh) |
| Bản đệm cũ không có trường → 200, không có khóa `lowStockQuantity`, không lỗi giải mã | `TestWebAvailability_OldCacheEntry` | như trên | qua |
| Danh mục: biến thể còn 3 → `lowStockQuantity` 3; còn 4 → `null`; chưa nhập kho → `available` false, `null` | `TestWebCatalogProducts_LowStockQuantity` | như trên | qua |
| Cổng tĩnh (lint, oasdiff, gen-check, jscpd, kiến trúc, gitleaks) | — | như trên | `static: success` |

## Test bị xóa hoặc tắt

(không có; `TestWebAvailability` chuyển sang Valkey thật nên bỏ `t.Parallel()`, như `TestWebAvailability_TTLWithoutWorker`.)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng hay an toàn.

- Đã đối chiếu: `Low` và `LowQuantity` cùng tính từ `lowQuantity` nên không lệch, ngưỡng web 3 (không lẫn `queries.LowStockMax` = 2); `lowStockOut` dùng `SetToNull` nên khóa luôn có (null) ở bản mới, cho cả availability và danh mục; `minimum: 1` không kiểm giá trị null hay thiếu; bản đệm cũ giải mã được (test ghi đúng khóa `id.String()` của `eachCached`); mọi chỗ dựng struct đã điền trường mới.
- Ghi chú không chặn: `TestWebAvailability` bỏ `t.Parallel()` khi chuyển sang Valkey thật (như các test Valkey khác của gói); chưa có test bản đệm cũ của danh mục (cùng cơ chế giải mã); `lowStockQuantity` của danh mục có thể cũ tới 60 s như `available`.
