# Task 668 — WebShippingCarriers trả fallbackFee cho website

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — thêm một trường tùy chọn vào phản hồi API cho website (WB14). Chủ shop chọn "Chọn cách 1" (04/12, qua phiên điều phối): khi CRM ngừng, website dùng phí dự phòng đã nhớ để vẫn nhận đơn; website (nhánh crm/m5) đã làm phía nhớ, nhưng trước task này chỉ thấy phí dự phòng khi không hãng nào báo được phí (lựa chọn `estimated` của `webShippingQuote`) nên gần như không bao giờ nhớ được.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `gen.WebShippingCarriers` thêm trường `FallbackFee gen.OptMoney` (mã sinh từ `openapi.yaml`); chỗ dựng giá trị duy nhất là `internal/httpapi/web/shipping.go` `(*Shipping).Carriers`; handler `WebShippingCarriers` (`handlers_web_carriers.go:151`) chỉ chuyển tiếp. Không đổi chữ ký hàm nào.
- Gói phụ thuộc ngược (go list): `internal/httpapi/web` ← `internal/httpapi` ← `cmd/crm`; `internal/httpapi/gen` (mã sinh) ← mọi gói httpapi.
- Operation OpenAPI bị chạm, oasdiff: `webShippingCarriers` — thêm thuộc tính tùy chọn `fallbackFee` (`$ref Money`, int64 đồng) vào schema phản hồi `WebShippingCarriers`; không bắt buộc, không đổi kiểu trường cũ → tương thích ngược (website cũ bỏ qua trường lạ). Mô tả operation thêm một câu. `make gen` đổi `internal/httpapi/gen/*` và `console/src/api/{types,sdk}.gen.ts` (console không dùng schema này).
- Chỗ dùng trên màn hình: không. Câu chữ ô tích "Dùng phí dự phòng khi không hãng nào báo được phí" (màn "Hãng trên website") giữ nguyên, chờ chủ shop duyệt.
- Câu sqlc, bảng, pha migration: không đổi; dùng câu có sẵn `GetWebCarrierSettings` (`queries/fulfillment/channel_settings.sql`, đọc không khóa) qua `fulfillment.GetWebCarrierSettings`, trong cùng transaction tenant với `WebCarriers`.
- Bộ đệm: phản hồi nằm trong đệm `cache.SpaceCarriers` (khóa `list`, 60 s) như cũ; lưu cài đặt hãng trên web (gồm bật/tắt, đổi phí dự phòng) đã phát `carrier.web_settings_changed` → consumer `internal/wiring/webcache` (`EntityCarrierSettings`) bump `SpaceCarriers` và `SpaceShipQuote` (có test `invalidator_test.go:150`) → website thấy phí mới ngay lần đọc sau, chậm nhất 60 s.
- Test sẽ chạy: `internal/httpapi/web` (test mới `TestWebShippingCarriersFallbackFee`, cùng `TestWebShippingCarriers`), các gói phụ thuộc do `scripts/agent/ci-task.sh` chọn; oasdiff, sinh lại mã không chênh (cổng tĩnh).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `fulfillment.GetWebCarrierSettings`, `gen.NewOptMoney` (cách `handlers_web_carriers.go:130` trả `fallbackFee` cho màn CRM), `cache.ReadCache.GetOrLoad`, consumer `webcache`.
- Dùng lại / viết mới vì: dùng lại toàn bộ; không thêm hàm, câu SQL hay khóa đệm mới.

## Soát thiết kế

- 5.x (khớp kiến trúc): lớp HTTP chỉ đọc qua public API của `fulfillment` trong `tenancy.WithTenant` (`db.TxAPI`); mã sinh không sửa tay; tiền int64 đồng (`Money`). Các mục còn lại không áp dụng: không bảng, quyền (giữ `web.shipping.quote`, `service_key`), hàng đợi mới.
- 6.x (đồng thời): một transaction chỉ đọc, không khóa; đọc danh sách hãng và cài đặt trong cùng transaction nên một lần nạp đệm thấy cùng một bản. Đệm có thể cũ tối đa 60 s nếu sự kiện làm mới chậm — như danh sách hãng hiện nay, website chấp nhận được (phí dự phòng chỉ dùng khi CRM ngừng). Không ghi, không gọi ra ngoài.

## Giao diện

Không áp dụng: không chạm `console/src` ngoài mã sinh `console/src/api/**`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tắt → không có `fallbackFee`; bật 30.000 → `fallbackFee: 30000` (cả lần đọc từ đệm); tắt lại → mất | `internal/httpapi/web/shipping_test.go` `TestWebShippingCarriersFallbackFee` | `scripts/agent/ci-task.sh` (từ xa, blacksmith, run 47388362075; gói `internal/httpapi/web` chạy `-race`) | `ok  elimaz.com.vn/crm/internal/httpapi/web 24.899s`; `REMOTE-TEST XANH`, `CI-TASK XANH` |
| Danh sách hãng cũ không đổi (thứ tự, ưu tiên, hạn đệm 60 s) | `TestWebShippingCarriers` | như trên | qua (cùng gói) |
| Build, vet | — | `go build ./... && go vet ./internal/httpapi/...` | `BUILD-VET-OK` |
| Cổng tĩnh (sinh lại mã không chênh, oasdiff, lint, jscpd, gitleaks); gói phụ thuộc `cmd/crm`, `internal/httpapi`, `internal/httpapi/gen`, `internal/platform/realtime`, `tests/deploy`, `tools/routegen` | — | như dòng đầu | `static: success`; `test (1)`, `test (2)`: success |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Không có trong kế hoạch mốc: việc do phiên điều phối giao 05/12 sau quyết định WB14 của chủ shop. Không chạy riêng bước "test đỏ trước" trên máy (máy Mac không chạy test, chủ shop 26/11); test mới chạy cùng mã ở lượt ci-task từ xa.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng.

- Đã đối chiếu: trường tùy chọn `OptMoney`, JSON chỉ ghi khi có (tắt → không có trường, không `null`), giới hạn `Money` khớp CHECK 0–500.000; đọc cài đặt không khóa trong cùng transaction; mọi đường ghi `fallback_fee` (`SaveWebCarrierSettings`, kể cả `import_website_run.go`, `seed_web_fixture_carrier.go`, ẩn hãng, đổi thứ tự) đều qua `writeWebSettings` → phát `carrier.web_settings_changed` → `webcache` `EntityCarrierSettings` bump `SpaceCarriers`; test mới `t.Parallel`, env riêng, kiểm đủ tắt → bật (cả đọc từ đệm) → tắt.
- Ghi chú không chặn: trỏ dòng `handlers_web_carriers.go:130` lệch một dòng (131); ngay sau deploy bản đệm cũ chưa có `fallbackFee` còn tối đa 60 s (đã chấp nhận ở 6.x); chú thích đầu gói `shipping.go:25-27` chưa nhắc phí dự phòng.
