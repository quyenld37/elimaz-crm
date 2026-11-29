# Task 585 — Tự gửi hãng F: chạy thử bóng, báo cáo khớp/lệch

Kế hoạch: `../../docs/superpowers/plans/2026-11-29-crm-tu-gui-hang-de-xuat.md` (mục 7, 9 Task F; QĐ-TG-6). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài: chỉ THÊM (không đổi ký hiệu cũ, 0 chỗ tham chiếu cũ bị chạm): `fulfillment.ClassifyShadow`, `ShadowReportFor`, `ShadowReport/ShadowDay/ShadowRuleCount/ShadowHour`, hằng `ShadowMatch*`, `ShadowWrongSend`, `ShadowOverHold`, `ShadowPending`, `ShadowMatchRateBP`, `ShadowMinDays`, `ShadowMinResolved`, `ShadowDefaultGrace`, `ShadowMaxDays`, `ShadowDefaultDays`; handler `GetAutoDispatchShadowReport`.
- Gói phụ thuộc ngược: `internal/httpapi` (handler mới) và `cmd/crm` qua httpapi; fulfillment không đổi chữ ký nào nên gói nhập nó không bị ảnh hưởng.
- Operation OpenAPI: thêm `getAutoDispatchShadowReport` (GET /api/v1/fulfillment-auto-dispatch/shadow-report, x-permission fulfillment.auto_dispatch.manage, chỉ đọc nên không cần IdempotencyKey) + 4 schema `AutoDispatchShadow*`; không sửa operation cũ → oasdiff không có thay đổi phá vỡ.
- Màn hình: `console/src/screens/auto-dispatch` thêm `ShadowReport.tsx` (DataTable, Notice của `ui/`), chèn vào `AutoDispatchPage.tsx` khi cài đặt đang chạy bóng; không tệp nào trong eslint-legacy-ui.json.
- sqlc: một câu mới `ShadowReportRows` (`queries/fulfillment/auto_dispatch_shadow.sql`), chỉ đọc `fulfillment.auto_dispatch_orders`, `auto_dispatch_decisions`, `shipments` (cùng module) và `ord.orders_v` (view của order). KHÔNG migration, không bảng mới (báo cáo tính từ sổ quyết định chỉ ghi thêm).
- Test: `TestClassifyShadow`, `TestClassifyShadowProperty`, `TestBuildShadowReportReadiness`, `TestShadowReport`, `TestShadowReportIgnoresLive` (fulfillment); `TestAutoDispatchShadowReportAPI` (httpapi); vitest `ShadowReport.test.tsx` + `AutoDispatchPage.test.tsx`; ci-task chạy cả gói đổi.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và grep `Shadow`, `vietnamZone`, `tsPtr`, `catalogRead`: không có bộ gom báo cáo bóng nào sẵn.
- Dùng lại: `vietnamZone()` (múi giờ ngày), `RuleResult` và hằng `RuleStatus*` (đọc lý do CHẶN từ sổ), `catalogRead` (handler chỉ đọc), `DataTable`/`Notice` (màn), kit test `newAutoEnv`. Viết mới: bộ phân loại khớp/lệch (nghiệp vụ riêng của chạy bóng, chưa module nào có).

## Soát thiết kế

Chỉ các câu liên quan tới phần chạm:

- Database/RLS: câu đọc chạy trong `catalogRead` (tenancy.WithTenant, role crm_app); SELECT thuần, không khóa, không ghi → không đụng thứ tự khóa ADR-46, không deadlock. Join mọi bảng có `tenant_id` đều kèm `tenant_id` hoặc qua RLS.
- Tập rỗng: không có dòng → báo cáo rỗng, `Rated=false` (không chia cho 0), `Ready=false` kèm lý do; test khoảng rỗng.
- Số: tỷ lệ tính bằng số nguyên điểm cơ bản (không số thực), khớp 98% so `>= 9800` (97,22% không làm tròn lên); test biên 70/71 và 70/72.
- Thời gian: một đồng hồ cho cả báo cáo (`now` truyền vào, mốc từng đơn là `decided_at` của sổ); ngày gom theo giờ Việt Nam.
- Thiếu dữ liệu: đơn chưa hết thời gian chờ là `pending`, không tính vào tỷ lệ (không đoán). Quá 5000 dòng → lỗi, không báo số thiếu.
- Quyền: cùng `fulfillment.auto_dispatch.manage` như cài đặt; không lộ SĐT, địa chỉ (chỉ mã luật, số đếm).
- Chỉ đọc nên không idempotency, không audit, không hàng đợi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ô so khớp đúng 4 loại + chưa rõ, biên 24 giờ | TestClassifyShadow (9 ca) | go test -race -count=1 -run '^TestClassifyShadow$' ./internal/modules/fulfillment/ | ok |
| Kết luận đã rõ không đổi khi thời gian trôi; pending đúng khi chưa gửi, chưa hủy, còn hạn | TestClassifyShadowProperty (rapid) | như trên, tên test | ok |
| Đủ điều kiện bật: 7 ngày, 30 đơn, ≥98% số nguyên (70/71 đạt 98,59%; 70/72 trượt 97,22%), 0 tự gửi nhầm; luật giữ nhầm | TestBuildShadowReportReadiness | như trên | ok |
| Ngày nghỉ không phá điều kiện; ngày chỉ pending không tính | TestShadowReadinessCountsResolvedDays | như trên | ok |
| Báo cáo trên PostgreSQL thật: năm đơn đủ 5 ô, tỷ lệ 50%, luật D3, giờ gửi, quá hạn → 2 tự gửi nhầm, khoảng rỗng | TestShadowReport | như trên | ok |
| Gửi thật không lẫn vào báo cáo bóng | TestShadowReportIgnoresLive | như trên | ok |
| API: Kho 403, Quản lý 200, rỗng chưa ready kèm ngưỡng, days 0/99 lỗi tham số | TestAutoDispatchShadowReportAPI | go test -race -count=1 -run '^TestAutoDispatchShadowReportAPI$' ./internal/httpapi/ | ok |
| Màn hình: rỗng, có số liệu, đủ điều kiện, ẩn khi đã gửi thật | ShadowReport.test.tsx (4 ca) | cd console && npx vitest run src/screens/auto-dispatch; npx tsc --noEmit; npx eslint src/screens/auto-dispatch | 11 test qua, tsc/eslint sạch |

## Quyết định thay chủ shop

- **QĐ-585-1 Định nghĩa khớp/lệch.** Mỗi đơn có kết luận bóng (shadow_sent = lẽ ra gửi; review = lẽ ra giữ) đối chiếu với việc nhân viên: có tạo vận đơn = "gửi"; đơn hủy hoặc để đó quá 24 giờ = "giữ"; chưa tới 24 giờ = chưa rõ (không tính). Khớp = bóng gửi & nhân viên gửi, hoặc bóng giữ & nhân viên không gửi. Lệch có hai loại: **tự gửi nhầm** (bóng gửi, nhân viên không gửi: rủi ro) và **giữ nhầm** (bóng giữ, nhân viên gửi). Vì sao: đúng ba số đề xuất mục 7 đòi báo; 24 giờ là mặc định của hàm, không phải cài đặt. Khác: dùng cờ "nhân viên đã sửa đơn" để giữ nhầm nhẹ hơn — bỏ vì không phân biệt được sửa thật với gửi luôn.
- **QĐ-585-2 Điều kiện "đủ bật gửi thật" (QĐ-TG-6).** `ready` = ≥ 7 ngày có đơn ĐÃ RÕ (ngày nghỉ không đơn không làm hỏng; ngày chỉ có đơn chưa rõ không tính; cửa sổ xem mặc định 14 ngày để chứa 7 ngày dù nghỉ Chủ nhật — reviewer lần 1 phát hiện cửa sổ 7 ngày làm ready gần như không bao giờ đạt), ≥ 30 đơn đã rõ, khớp ≥ 98,00% (số nguyên), và 0 đơn tự gửi nhầm. Báo cáo chỉ NÊU ready, không tự bật: bật vẫn cần chủ shop (quyền go_live). Ngưỡng 7 ngày/30 đơn do tôi chọn để "1 tuần" không đạt chỉ nhờ vài đơn.
- **QĐ-585-3 "Báo cáo hằng ngày" = báo cáo theo ngày tính khi mở, không việc nền riêng.** Số liệu dựng lại từ sổ quyết định chỉ ghi thêm nên mở lúc nào cũng ra đúng; không thêm bảng/lịch/Telegram. Màn hình mặc định xem 14 ngày.
- **QĐ-585-4 Giờ đóng gói.** Chưa có mốc "đóng gói xong" trong dữ liệu; dùng giờ nhân viên tạo vận đơn (phân bố theo giờ, giờ Việt Nam) làm số đo để chốt giờ chốt (đề xuất mục 1.2).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Đơn nhân viên gửi trước khi hết thời gian giữ không có kết luận bóng nên không vào báo cáo (chưa đo "nhân viên gửi sớm hơn hệ thống"). Cân nhắc đếm riêng nếu chủ shop cần.
- Nếu muốn tin nhắn tóm tắt 07:00 mỗi ngày (Telegram) thì thêm sau, dùng đúng `ShadowReportFor`.

## Reviewer

Kết luận: ĐẠT (lần 2; lần 1 CẦN SỬA: điều kiện ready đòi 7 ngày lịch liền, đã sửa đếm ngày có đơn đã rõ + cửa sổ 14 ngày + test mới). Tệp reviewer đã đọc: task-585.md, auto_dispatch_shadow.go, auto_dispatch_shadow_test.go, auto_dispatch_shadow_internal_test.go, auto_dispatch_shadow.sql, ShadowReport.tsx, ShadowReport.test.tsx, AutoDispatchPage.tsx, diff autoDispatchTestkit.tsx, handlers_auto_dispatch(.go|_test.go), openapi getAutoDispatchShadowReport.
