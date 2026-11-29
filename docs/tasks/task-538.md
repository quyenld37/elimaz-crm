# Task 538 — Sửa e2e golden báo cáo (242): chờ vận đơn returned, giả định chưa chạy

Kế hoạch: không có trong tệp PLAN (task điều phối giao); nền `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` Task 242. Loại việc (quy trình mục 3): B (lỗi tìm thấy: e2e đỏ trên main)

Nguồn: run 46195602962 — `TestReportsGolden`, `TestReportsGolden_ExcelExportMatchesJSON`, `TestReportsGolden_MatchIndependentCounts` đỏ "quá 5s chờ vận đơn returned" (reports_golden_test.go dòng 511, 571, 701 = lời gọi `scenario()`). Điều kiện M1–M5 đóng của M6 được chủ shop miễn (27/11).

## Chẩn đoán gốc rễ

1. Lỗi TEST (cùng gốc Task 527 mục 3): theo Q-9 (`shipstate/graph.go`) hãng báo "đã hoàn" chỉ ghi mốc `carrier_reported_returned_at`, vận đơn ở `returning` tới khi kho nhận (TD02). `scenario()` O2 chờ `returned` TRƯỚC khi `receiveReturn` nên luôn quá 5 s. Sửa: dùng đúng trình tự đã sửa ở `TestM3FullFlow_CarrierReturn`: chờ mốc → kho nhận → chờ `returned`. Mã chờ mốc đang viết thẳng trong test đó; tách thành helper `carrierReportedReturned` của `orderRun` dùng cho cả hai (không viết cách thứ hai).
2. Giả định chưa chạy của 242, đối chiếu mã thật: `listOrders` có tham số `label` (enum OrderLabel có `confirmed`) và `limit` (tối đa 100) — đúng; dòng tổng xlsx dùng `totalLabel = "Tổng"` (reporting/labels.go) — đúng; `cod_amount` của vận đơn lấy `o.CODAmount` của đơn (area_create.go:310), câu đếm độc lập cộng thẳng cột nên không dựa vào giả định `= grand_total`. Các giả định này không sai. Chạy từ xa lộ thêm hai lỗi test nữa sau mục 1 (mục 4, 5).
4. Tenant của stack chưa có dòng `ord.order_settings`: `POST /orders` trả 500 "đọc cài đặt đơn: no rows" (log lỗi tạm bật ở stack mới thấy). Test thêm dòng cài đặt bằng SQL, không gọi `order.EnsureDefaults` vì nó thêm 10 nguồn mặc định (golden đếm theo nguồn, kịch bản tự tạo "Website").
5. Câu đếm độc lập `placedIDs` đọc bảng gốc, nơi dòng tạo đơn có `from_status` NULL (chỉ view đổi thành ''): thêm `coalesce(from_status, '')`.
3. Lỗi nửa đêm giờ VN: `day` lấy một lần ở đầu, còn mọi mốc `occurred_at`, `created_at` lấy giờ thật của máy/database; chạy qua 00:00 giờ VN thì ngày kỳ lệch dữ liệu. Stack e2e dùng `time.Now` thật ở nhiều tầng (database `now()`) nên không tiêm đồng hồ cố định được; sửa: trước khi dựng dữ liệu, nếu còn dưới 6 phút tới 00:00 giờ VN thì chờ qua nửa đêm; sau scenario kiểm ngày chưa đổi, đổi thì báo lỗi rõ.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ `tests/e2e`, build tag e2e). Thêm helper test `(*orderRun).carrierReportedReturned` (1 chỗ dùng cũ ở `TestM3FullFlow_CarrierReturn` chuyển sang gọi nó + 1 chỗ mới ở golden), `untilVNMidnight` và `(*reportsRun).sameDay`.
- Gói phụ thuộc ngược (go list): không (gói `tests/e2e` không ai nhập).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng.
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `TestReportsGolden`, `TestReportsGolden_MatchIndependentCounts`, `TestReportsGolden_ExcelExportMatchesJSON`, `TestM3FullFlow_CarrierReturn` (tests/e2e, từ xa bằng remote-test.sh, job e2e Go); ci-task cho vet/lint.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có mã e2e); tìm `receiveReturn`, `shipmentIs`, `carrier_reported_returned_at`, `waitForAPI` trong tests/e2e; đọc docs/tasks/task-527.md.
- Dùng lại / viết mới vì: dùng lại `receiveReturn`, `shipmentIs`, `waitForAPI` của M3; tách đoạn chờ mốc hãng báo đã hoàn của `TestM3FullFlow_CarrierReturn` thành `carrierReportedReturned` (cùng mục đích, cùng lý do thay đổi) để golden và M3 dùng chung một cách. Viết mới chỉ phần giữ nửa đêm (chưa có).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.1–5.11: không áp dụng: chỉ sửa test e2e, không đổi mã chạy thật, bảng, hợp đồng, thư viện. 5.12 (mẫu test): theo test M3 đã sửa ở Task 527.
6.1–6.13: không áp dụng ngoài 6.11 (đồng hồ): test không so thời gian thật làm đúng/sai; chỉ chờ qua nửa đêm để cả ngày kỳ lẫn mốc ghi cùng một ngày VN, có trần 6 phút.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ba golden + CarrierReturn xanh trên GitHub | `TestReportsGolden`, `_MatchIndependentCounts`, `_ExcelExportMatchesJSON`, `TestM3FullFlow_CarrierReturn` | `CRM_CI_E2E=1 CRM_CI_STATIC=false CRM_CI_RUNNER=github remote-test.sh <tree> <merge-base> <tệp rỗng>` | run 46204776015: job e2e `success` (console-e2e đỏ, bỏ qua theo chủ shop 28/11); trước đó 46202747803 còn 500 order_settings, 46204115250 còn lệch placed (8 so với 1) |
| Mốc nửa đêm | `TestUntilVNMidnight` | `go test -tags e2e -run '^TestUntilVNMidnight$' ./tests/e2e` | ok |

## E2E viết sẵn, chưa chạy

(không có mới; ba test golden và TestM3FullFlow_CarrierReturn có sẵn, chạy từ xa ở bằng chứng)

## Quyết định thay chủ shop

- QĐ-538-1: sửa ở test, không đổi mã: Q-9 là thiết kế (xem Task 527 QĐ-527-2). Phương án khác: nới mã để hãng báo hoàn là sang `returned` — trái spec, bị loại.
- QĐ-538-2: nửa đêm giờ VN xử lý bằng chờ (≤ 6 phút) chứ không tiêm đồng hồ: stack e2e dùng `now()` của database và `time.Now` ở nhiều tầng; tiêm đồng hồ là việc hạ tầng test chung. Dễ đảo ngược.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT. Không có phát hiện ảnh hưởng tính đúng. Ghi chú nhẹ: golden e2e xanh ở run 46204776015 (trước khi tách sameDay và gộp main); ci-task static xanh run 46218469373; nên chạy lại e2e golden khi gộp mốc.
