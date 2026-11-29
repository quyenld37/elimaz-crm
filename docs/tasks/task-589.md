# Task 589 — Facebook: lý do từ chối nhắn riêng đúng, lưu mã lỗi Meta

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `channel.SendOutcome` thêm trường `Subcode` (chỉ `facebook.outcome` gán, `send.outcome` đọc; thêm trường nên không chỗ nào gãy). Còn lại là hàm riêng của gói `send` (`refuse`, `note`, `outcome`, `prepared`). Mã lý do mới `no_customer_message` là hằng riêng của `send/state.go`.
- Gói phụ thuộc ngược (go list): `channel` ← adapters/facebook, adapters/fake, conversation/internal/send, httpapi; `conversation/internal/send` ← conversation ← httpapi, cmd/crm.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. Màn đọc `fail_reason` qua `FailReasonText` (câu tiếng Việt do máy chủ trả); `fail_detail` mới chỉ lưu, không đưa ra API.
- Chỗ dùng trên màn hình: Hộp chat hiện câu của `FailReasonText(fail_reason)` dưới tin lỗi; mã mới có câu riêng. Không sửa console.
- Câu sqlc, bảng, pha migration: migration 0744 (pha mở rộng: `ALTER TABLE conversation.messages ADD COLUMN fail_detail text`, không thu hẹp); sửa `NoteSendRejection` (ghi fail_detail), hai câu xóa `fail_reason = NULL` khi gửi xong (send.sql, inbound.sql) xóa luôn fail_detail.
- Test sẽ chạy: `-run` các test mới trong `conversation/internal/send` (fakegraph trả mã Meta), `adapters/facebook` (Subcode), test bảng câu lý do; cả gói do ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` không có mục nào về mã lỗi Meta; tìm `Subcode`, `fail_reason`, `NoteSendRejection`, `failTexts` đều nằm sẵn trong send/facebook.
- Dùng lại / viết mới vì: dùng lại `GraphError.Subcode` (đã có), `failTexts`, `NoteSendRejection`, `fakegraph.FailNext`; chỉ thêm một cột, một trường, một mã lý do.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x: không thêm module, ranh giới; adapter vẫn chỉ trả `SendOutcome`, module send quyết định mã lý do (module không nhập net/http). Không có dữ liệu khách: `fail_detail` chỉ có dạng `<mã>/<subcode>` số của Meta, không message gốc, không token, không nội dung tin. Lệnh `Outcome.Reason` (jobs.last_error) cũng chỉ thêm `meta=<mã>/<subcode>`.
6.x: ghi trong `note` là một câu UPDATE có điều kiện `send_status='queued'` (đã có), tx riêng; thêm cột không đổi thứ tự khóa. Không đọc rồi ghi lại trong Go. `no_customer_message` quyết trong transaction chỉ đọc của `prepare` (đọc `last_customer_message_at` của hội thoại hộp thư), không thêm khóa. Hàm trong RetryTx: không có. Còn lại không áp dụng: không có tiền, hàng đợi mới, quyền mới.

## Quyết định thay chủ shop

- QĐ-589-1: mã lý do riêng chỉ khi tin riêng bị Meta từ chối kiểu cửa sổ 24 giờ (window_closed) VÀ hội thoại hộp thư chưa có tin nào của khách; nếu khách từng nhắn thì giữ câu cũ. Câu: "Chưa có tin của khách — chỉ trả lời được khi khách nhắn". Phương án khác: đổi vô điều kiện cho nhắn riêng (bỏ qua vì sai khi khách từng nhắn).
- QĐ-589-2: lưu mã Meta vào cột mới `fail_detail` (migration 0744), giữ `fail_reason` là mã lý do để câu tiếng Việt tra được. Phương án khác: nhét mã vào fail_reason (làm hỏng tra câu).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Khách chưa nhắn, Meta 10/2018278 → lý do no_customer_message, câu đúng, chi tiết ở tin và last_error | TestPrivateReply_NoCustomerMessage | `go test -race -count=1 -run '^(TestPrivateReply_NoCustomerMessage\|TestPrivateReply_WindowClosedWhenCustomerMessaged\|TestPrivateReply_PermanentKeepsMetaCode\|TestPrivateReply_Meta10900\|TestPrivateReply_CH05)$' ./internal/modules/conversation/internal/send/` | ok 4.289s |
| Khách đã từng nhắn → giữ window_closed | TestPrivateReply_WindowClosedWhenCustomerMessaged | như trên | ok |
| Lỗi vĩnh viễn: fail_reason rejected + fail_detail 100/2018108, last_error có mã, không lộ dữ liệu | TestPrivateReply_PermanentKeepsMetaCode | như trên | ok |
| Không hỏng ca cũ (10900, CH05) | TestPrivateReply_Meta10900, TestPrivateReply_CH05 | như trên | ok |
| Adapter trả Subcode | TestSend_Outcomes | `go test -race -count=1 -run '^TestSend_Outcomes$' ./internal/adapters/facebook/` | ok 1.739s |
| Toàn cổng tĩnh + test gói bị ảnh hưởng | ci-task | chạy ci-task của task | CI-TASK XANH, run 46241331165 (lần đầu đỏ jscpd + TestHideComment_RejectionReportsOnlyAuth: hide.go so Reason với mã auth, nay cắt phần chi tiết bằng `reasonCode`) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Mọi nơi so `Outcome.Reason` phải dùng `reasonCode` (tách chi tiết `meta=…`); hiện chỉ `hide.go`.

## Reviewer

Kết luận: ĐẠT. Không có phát hiện phải sửa. Reviewer đối chiếu Ảnh hưởng và bảng bằng chứng với mã thật: khớp; `fail_detail` và `last_error` chỉ có hai số `<mã>/<subcode>`; không test nào bị xóa hay nới. Ghi chú: số migration 0743 trống (task khác đang giữ), chú ý khi gộp.
