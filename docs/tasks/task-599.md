# Task 599 — Tự gửi hãng F2: tin tóm tắt 07:00, chấm bóng đơn gửi tay sớm — tiếp

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài: chỉ THÊM `ShadowDigestAlertKind`, `NewShadowDigestAlertCommand`, `ShadowDigestText` (không đổi ký hiệu cũ, 0 chỗ tham chiếu cũ bị ảnh hưởng). `factsForEvaluate` (không xuất, 1 chỗ gọi) thêm tham số `early`. `Run` của AutoDispatchCommand thêm hai bước cuối (chấm sớm, báo cáo 07:00); `AutoDispatchSummary` thêm trường `Early`.
- Gói phụ thuộc ngược: `fulfillment` được `httpapi`, `cmd/crm`, `tests/e2e`; không đổi chữ ký xuất nào nên chỉ cmd/crm thêm một dòng nối lệnh.
- OpenAPI: không đổi (không operation nào).
- Màn hình: không đổi; báo cáo bóng ở màn Tự gửi hãng tự có thêm các đơn chấm sớm (cùng API).
- sqlc: thêm `AutoDispatchEarlyShipped` (queries/fulfillment/auto_dispatch_run.sql), chỉ đọc. Bảng dùng lại `auto_dispatch_orders`/`auto_dispatch_decisions` (state shadow_sent/review/excluded đã được CHECK cho phép); không migration.
- Test: `-run` các test mới trong gói fulfillment (TestAutoDispatchEarly*, TestShadowDigest*); ci-task chạy cả gói và gói phụ thuộc.

## Tái dùng

- Đã đọc docs/danh-muc-dung-chung.md; tìm `shadow`, `Notifier`, `stuckAlert`, `DedupeKey`, `AlertDay`.
- Dùng lại: `ShadowReportFor` (báo cáo), `Notifier` + `notifyNormal` (gửi báo hiệu), mẫu stuck alert (ghi lệnh trong tx với DedupeKey ngày+tenant, văn bản dựng lúc gửi), `readFacts`, `EvaluateDispatch`, `recordEvaluation` kiểu `log`/`upsert`. Viết mới: bước chấm sớm (khác `evaluateOne` vì đơn đã có vận đơn nên phải chấm 'như đang chờ gửi', chỉ ghi kết luận bóng, không xếp hàng lô) và văn bản tin 07:00.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x kiến trúc: logic nằm trong module fulfillment, SQL qua sqlc, gửi tin qua Notifier do cmd/crm nối (không nhập net/http). Không đường HTTP mới, không mã lỗi mới, không PII trong tin/log (chỉ số đếm).
- 6.x đồng thời: chấm sớm ghi dưới khóa đơn (lockOrder, so version) rồi khóa dòng trạng thái (lockState); hai lượt cùng chấm → lượt sau thấy đã có dòng, bỏ. Tin 07:00: Enqueue DedupeKey `shadow-digest:<ngày>:<tenant>` nên một tin mỗi ngày dù nhiều lượt/tiến trình; Notify dùng cùng key. Hàm trong RetryTx gán lại biến kết quả. Chỉ đọc + ghi sổ bóng, không gửi hãng (chỉ chạy khi Shadow bật).
- Tiền: không đụng. Thời gian: UTC khi lưu, giờ Việt Nam chỉ để chia ngày/giờ 07:00.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đơn nhân viên gửi sớm được chấm bóng đúng một lần (sạch → shadow_sent, D3 → review), hủy/chưa gửi không chấm, không tạo vận đơn, vào báo cáo khớp/lệch | TestAutoDispatchEarlyShipped | go test -race -count=1 -run '^TestAutoDispatchEarlyShipped$' ./internal/modules/fulfillment/ | ok |
| Gửi thật (Shadow tắt) không chấm sớm | TestAutoDispatchEarlyShippedOnlyShadow | như trên | ok |
| Một lệnh tin mỗi ngày từ 07:00 giờ VN, chỉ khi chạy bóng | TestShadowDigestEnqueue | như trên | ok |
| Lệnh tin: văn bản, key ngày+tenant, ngày rỗng không gửi, Notify lỗi not_sent, thiếu Notifier/payload rejected | TestShadowDigestCommand | như trên | ok |
| Văn bản tin (khớp/lệch/chưa rõ/đủ hay chưa đủ điều kiện, không PII) | TestShadowDigestText | như trên | ok |
| Không hồi quy chạy bóng/báo cáo | TestAutoDispatch*, TestShadow*, TestClassifyShadow* | go test -race -count=1 -run '^(TestAutoDispatch\|TestShadow\|TestClassifyShadow)' ./internal/modules/fulfillment/ | ok (4,7 s) |

## Quyết định thay chủ shop

- **QĐ-599-1 Kênh gửi tin.** Dùng kênh báo hiệu sẵn có (Alerter/Telegram, `Notify` loại normal, như tin đơn kẹt) — một kênh chung cho Chủ/Quản lý, không thêm bảng người nhận. Khác: gửi riêng từng người qua tin nhắn khách — bỏ vì chưa có cơ chế người nhận nội bộ.
- **QĐ-599-2 Cách chạy 07:00.** Không thêm lịch riêng: mỗi lượt tự gửi (60 s) ghi một lệnh tin theo (tenant, ngày) từ 07:00 giờ VN, DedupeKey chặn trùng; lệnh dựng báo cáo lúc gửi. Chỉ khi chạy bóng (gửi thật đã bật thì không còn khớp/lệch để báo). Hệ tắt qua 07:00 thì tin đi ngay khi bật lại trong ngày. Tin nói về ngày hôm trước + 14 ngày, ngày không có kết luận nào thì không gửi.
- **QĐ-599-3 Chấm sớm.** Đơn đã có vận đơn (tạo trong 48 giờ, chưa dòng trạng thái tự gửi, chưa hủy) được chấm 'như đang chờ gửi': đổi dữ kiện status=confirmed, chưa vận đơn, hàng giữ đủ (giả định, vì hàng đã xuất); chỉ ghi shadow_sent/review/excluded, không xếp lô, không gửi hãng. Gồm cả đơn gửi sau khi hết giữ mà việc nền chưa kịp chấm. Khác: chấm cả đơn cũ 7 ngày — bỏ vì lẫn đơn trước khi chạy thử.
- Giới hạn: giờ của kết luận (decided_at) là lúc chấm, không phải lúc nhân viên gửi; báo cáo chia ngày theo lúc chấm.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lần 1, không phát hiện phải sửa). Không có màn hình bị sửa. Ghi chú: đơn gửi sớm lỗi liên tục có thể chiếm 20 chỗ đầu của lượt (chưa cần sửa). Tệp reviewer đã đọc: task-599.md, auto_dispatch_early.go, auto_dispatch_digest.go, auto_dispatch_early_test.go, auto_dispatch_run.go, auto_dispatch_shadow.go (ShadowReportFor), auto_dispatch_run.sql(.go), cmd/crm/main.go, queue/pgstore.go, migrations/0007_jobs.sql.

CI-task xanh: https://github.com/quyenld37/elimaz-crm/actions/runs/46287367339
