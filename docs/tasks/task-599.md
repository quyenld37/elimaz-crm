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

## Gộp vào main

Gộp `task-599` (e023cf7c) vào `main` (4459b7ac), cơ sở chung 1212dfaf. Main đã có Task 584 (cầu dao, nút tắt theo hãng/kênh, đơn rơi, `r.fail`) sửa cùng các hàm.

Xung đột và cách giải (giữ đủ hai bên):
- `cmd/crm/main.go` (`alertSchedules`): giữ cả `NewAutoDispatchAlertCommand` (584) và `NewShadowDigestAlertCommand` (599).
- `auto_dispatch_run.go`:
  - `Run`: chạy bước bóng của 599 (`scoreEarly`, `enqueueShadowDigest`, chỉ khi Shadow) rồi `watch` của 584 ở cuối (watch ghi `Dropped` trước khi trả `r.sum`).
  - `evaluate`: `evaluateOne(ctx, c, false)` + lỗi đi qua `r.fail(ctx, stageEvaluate, …)` (584). `scoreEarly` vẫn chỉ `r.sum.Failed++` như nhánh: đơn nhân viên đã gửi tay không được đếm lỗi/tách sang Cần duyệt.
  - `evaluateOne`/`factsForEvaluate`: thêm tham số `early` (599) vào chữ ký trả `skip string` (584). early → `asIfWaiting`, bỏ kiểm thời gian giữ; kiểm hãng/kênh tắt tạm và cầu dao áp cho cả early (hệ thống cũng sẽ đứng chờ). Đơn early bị `skipPaused` không cộng `Paused` (không phải đơn đứng chờ thật); lượt sau quét lại vì chưa có dòng trạng thái.
- Tự gộp không xung đột: `queries/fulfillment/auto_dispatch_run.sql` + mã sinh store; `make gen` không đổi gì thêm.

Bằng chứng máy: `go build ./...`, `go vet ./internal/modules/fulfillment/ ./cmd/crm/` qua; `make gen` không chênh.

Reviewer (phần gộp): ĐẠT, không phát hiện phải sửa. Ghi chú không bắt buộc: quyết định chấm sớm ghi `stage = evaluate` nên được tính vào tỷ lệ Cần duyệt của cảnh báo (hợp lý khi chạy bóng); đơn early gặp hãng/kênh tắt hay cầu dao mở không có dòng trạng thái nên lượt sau quét lại, có thể chiếm 20 chỗ của `autoDispatchEarlyLimit` khi tắt lâu (cùng loại ghi chú của reviewer trên nhánh, không ảnh hưởng gửi thật).

Merge-test lần 1 (tree 255b6d0d, run https://github.com/quyenld37/elimaz-crm/actions/runs/46298964513): 6 phần test xanh (cmd/crm, fulfillment -race, httpapi, tests/arch), cổng tĩnh ĐỎ ở jscpd: kiểu fake `digestNotifier` (auto_dispatch_early_test.go, nhánh) trùng hệt `recordNotifier` (auto_dispatch_watch_test.go, Task 584 trên main), cùng gói `fulfillment_test`. Sửa: bỏ bản trùng phía nhánh, ba chỗ dùng đổi sang `recordNotifier`. `go vet ./internal/modules/fulfillment/` qua. Chạy lại merge-test với gói fulfillment (-race).

Merge-test lần 2 (tree 078b2048, gói fulfillment -race): XANH, cổng tĩnh xanh (gồm jscpd) — https://github.com/quyenld37/elimaz-crm/actions/runs/46300043472. Test chập chờn: không có.

Reviewer lần 2 (sau sửa jscpd): ĐẠT, không phát hiện phải sửa; `recordNotifier` giống hệt bản đã bỏ, không assertion nào bị nới.
