# Task 620 — SPX webhook 4.4–4.7

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (task toàn cục 620, giao ngoài bảng: brief điều phối 30/11). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences / grep):
  - `fulfillment.WebhookSignal` thêm hai trường `Skip string`, `Ticket CarrierTicket` (thêm trường, không đổi trường cũ;
    14 chỗ dựng `WebhookSignal{…}` trong 11 tệp: spx, vtp, fake, carriertest, fulfillment — dựng theo tên trường nên
    không phải sửa). Kiểu vẫn so sánh được bằng `==` (`CarrierTicket` là struct giá trị chỉ chuỗi, bool).
  - Mới: `fulfillment.CarrierTicket` (= `inbound.Ticket`), `inbound.Ticket`, `inbound.Signal.Ticket *Ticket`
    (omitempty: payload cũ không đổi), `inbound.Options.Ticket` (hàm mở việc Cần xem, nil → bỏ).
  - `fulfillment.SplitSignals`: tín hiệu có `Skip` → `Skipped[Skip]++`, không thành sự kiện; có Ticket → payload mang
    `ticket`.
  - `spx.(*Adapter).SplitWebhook`: phân loại thân 4.1–4.7 (chữ ký không đổi). Không đổi chữ ký hàm.
- Gói phụ thuộc ngược (go list): `internal/modules/fulfillment` (21 gói nhập: httpapi, cmd/crm, adapters/carrier/*,
  module khác, tests/…); `fulfillment/internal/inbound` chỉ fulfillment nhập; `adapters/carrier/spx` → `adapters/carrier`
  (registry), `cmd/crm`, carriertest.
- Operation OpenAPI bị chạm, oasdiff: không (kind của việc Cần xem là chuỗi mở trong `ShipmentReviewItem`).
- Chỗ dùng trên màn hình: `console/src/screens/ops-lists/opsRules.ts` thêm nhãn `carrier_ticket` vào REVIEW_KIND (+ ca
  trong `opsRules.test.ts`); không màn mới.
- Câu sqlc, bảng, pha migration: không câu sqlc mới (dùng `LockShipmentForApply`, `OpenShipmentAnomaly`,
  `MarkShipmentNeedsReview` có sẵn). Bảng `fulfillment.shipment_anomalies`: migration **0746** pha mở rộng — chỉ nới
  CHECK `shipment_anomalies_kind_check` thêm `carrier_ticket` (giữ đủ 12 giá trị của 0312). Đã kiểm số 0746 trống ở
  main (lớn nhất 0745) và mọi nhánh task-* (lớn nhất 0745).
- Test sẽ chạy: `go test -run` các test mới/sửa của `adapters/carrier/spx` (TestSplitWebhook, TestSplitWebhook_Kinds),
  `adapters/carrier/carriertest` (contract spx: mẫu `more`), `modules/fulfillment` (TestSplitSignals_*,
  TestSignal_CarrierTicket*), `fulfillment/internal/lists` (TestLabel_EveryKind); console `opsRules.test.ts`. Cả gói ở
  ci-task (fulfillment là vùng rủi ro cao? — không trong HIGH_RISK_DIRS trừ `fulfillment/status.go`; ci-task tự chọn).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (webhooks.SplitResult,
  Skipped), `fulfillment.openAnomaly`, `publishShipment`, `LockShipmentForApply`, `lists.Label`, `spx.canonicalInt`,
  `spx.unixUTC`, `spx.eventKey`, `spx.webhookStatus`.
- Dùng lại / viết mới vì: dùng lại `openAnomaly` (mở việc Cần xem + needs_review, chống mở trùng bằng chỉ mục
  `shipment_anomalies_open`), `LockShipmentForApply` (khóa vận đơn trước anomaly như mọi đường mở việc), `publishShipment`,
  `webhookStatus` (đọc số dạng chuỗi/số) cho ticket_status; `Skipped` của `webhooks.SplitResult` cho 4.2/4.3 (chỉ số
  `inbound_skipped` nhãn `spx:<loại>` — "ghi log loại"). Viết mới: hàm phân loại thân SPX (chỉ SPX có nhiều loại thân
  trên một URL) và hàm mở việc ticket trong fulfillment (chưa có đường mở việc từ tín hiệu webhook).

## Soát thiết kế

- 5.1 chủ dữ liệu: anomaly thuộc fulfillment; adapter chỉ tách thân, không chạm database. 5.2/5.3: không ghi/đọc bảng
  module khác. 5.4: mở việc Cần xem + ghi lệnh tra cùng tx của việc vào (nguyên tử: lỗi thì cả hai lùi, việc vào thử
  lại). 5.5/5.6: không gọi hãng trong handler; tra lại qua lệnh `refresh_status` như cũ (B10). 5.7: handler chạy trong tx
  tenant của việc vào (RLS). 5.8: module không nhập net/http. 5.9: không đường ghi HTTP mới. 5.10–5.12: không công nghệ
  mới; theo mẫu handler vào M3-10.
- 6.1: hai tín hiệu ticket cùng vận đơn cùng lúc → `LockShipmentForApply` khóa dòng vận đơn trước; chỉ mục unique
  `shipment_anomalies_open` chặn mở trùng (ON CONFLICT DO NOTHING trong `OpenShipmentAnomaly`). 6.2: gửi lại cùng thân →
  dedupe của ingest theo khóa sự kiện `spx:ticket:<id>:<status>`; dù chạy lại vẫn chỉ một việc mở. 6.3: thứ tự khóa ADR-46
  nhóm 8: carrier_accounts (chỉ đọc) → shipments (khóa) → shipment_anomalies, rồi platform.jobs (Enqueue như cũ) — trùng
  thứ tự đường áp trạng thái (`applyRun`: khóa vận đơn rồi mở anomaly). 6.4: lỗi tạm → việc vào thử lại (hàng đợi).
  6.5: READ COMMITTED + câu có điều kiện. 6.6: việc vào lỗi theo lịch hàng đợi; vận đơn chưa thấy → nhánh cũ (Task 265).
  6.7/6.8/6.9: không gọi ngoài. 6.10: không đụng tiền (4.6 chỉ tín hiệu tra lại; phí thật lấy qua 2.2 trong Track có
  sẵn). 6.11: test bảng ca phân loại + ca giả lập rapid không cần (không phải vùng rủi ro cao); có test chạy lại hai lần
  một việc. 6.12: dữ liệu cá nhân — tín hiệu không mang tên, SĐT, địa chỉ; `on_hold_reason` là câu của hãng, cắt 200 ký
  tự và bỏ hẳn nếu có dãy ≥ 8 chữ số (phòng SĐT/mã); URL bằng chứng 4.7 không đưa ra lõi, không tải (SSRF). 6.13: quyền
  xem Cần xem như cũ (fulfillment.read theo kho).

## Quyết định thay chủ shop

- QĐ-620-1 (4.5 Ticket): ticket_status 2 (reviewing), 1 (created) hay số lạ → mở việc Cần xem loại mới
  `carrier_ticket` (chi tiết: mã phiếu, trạng thái, mã + câu lý do tạm giữ, Pre-RTS) và vẫn ghi lệnh tra lại; 3
  (resolved), 4 (cancelled) → chỉ tra lại, không tự đóng việc (nhân viên đóng bằng "Đã xử lý", đóng được). Không đổi
  trạng thái vận đơn. Phương án khác: chỉ ghi chỉ số (mất tín hiệu hãng đang giữ hàng) — loại vì SPX không có API tra
  phiếu, webhook đã xác thực bằng chữ ký là nguồn duy nhất; mở việc là thao tác an toàn, đảo ngược được (đóng việc).
- QĐ-620-2 (4.4 Reverse Order Create Feedback): tín hiệu tra lại theo forward_tracking_no (khóa
  `spx:reverse:<fwd>:<rev>`); lõi chưa có cột mã chiều hoàn → không lưu reverse_tracking_no (việc sau). Phương án khác:
  thêm cột + migration + màn — ngoài phạm vi "không tự thêm màn".
- QĐ-620-3 (4.6 Shipping Fee): tín hiệu tra lại (khóa `spx:fee:<mã>:<id hay timestamp>`); Track đã gọi 2.2
  batch_get_asf → `FeeActual` qua ApplyTracking. Không tin số phí trong thân (B10).
- QĐ-620-4 (4.7 Evidence Proofs): tín hiệu tra lại theo tracking_no/customer_order_id (khóa `spx:ep:<mã>:<id>`); lõi
  chưa có chỗ lưu URL bằng chứng → không lưu, không tải (SSRF) — việc sau.
- QĐ-620-5 (4.2, 4.3): chỉ cho tạo đơn bất đồng bộ 1.6 (CRM không dùng) → `Skip` ("order_create_progress",
  "order_create_feedback"), đếm `inbound_skipped`, không lỗi (SPX nhận 200 như mọi thân đã lưu).
- QĐ-620-6 (phân loại): theo khóa có mặt trong thân, thứ tự batch_no/task_status → 4.2; ticket_id → 4.5;
  forward_tracking_no/reverse_tracking_no → 4.4; epod/epop/epor/epooh_list → 4.7; status_code → 4.1; consignment_no,
  r_first/third/fifth_sort_code, return_first_sort_code → 4.3; trường phí riêng của 4.6 (latest_*,
  actual_return_shipping_fee, collect_fee_*) → 4.6; còn lại → như 4.1 cũ. 4.1 cũng có latest_shipping_fee nên
  status_code xét trước 4.6.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: CHƯA REVIEW
