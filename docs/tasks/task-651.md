# Task 651 — UI ux-2911 Hộp chat: hướng tin cuối + gửi lỗi

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `calls.CustomerConversation` (alias `conversation.CustomerConversation`/`ListRow`) thêm 2 trường `LastDirection string`, `LastSendFailed bool` (chỉ thêm, mọi chỗ dựng giá trị đều dùng tên trường nên không gãy; chỗ dùng: `query.enrich`, `customerConversationOut` ở handlers_calls.go, `calls.Conversations` không điền → để rỗng). Câu sqlc `ConversationRowExtras` thêm 2 cột trả (`ConversationRowExtrasRow` đổi, 1 chỗ dùng: `query.enrich`).
- Gói phụ thuộc ngược: `conversation/internal/query`, `conversation`, `httpapi`.
- OpenAPI: schema `ConversationSummary` thêm 2 trường tùy chọn `lastDirection` (enum MessageDirection: in = khách, out = shop) và `lastSendFailed` (boolean); operation `listConversations` (và `listCustomerConversations`, cùng schema, không điền) — chỉ thêm trường tùy chọn nên oasdiff không phá hợp đồng.
- Màn hình: `screens/inbox/ConversationRow.tsx` (dòng "Bạn: …" và "Chưa gửi được"), `FollowUps.tsx` + `InboxTopBar.tsx` (chip bị cắt ở 50), css `inbox.css`.
- Câu sqlc: sửa `ConversationRowExtras` (queries/conversation/read.sql) thêm LEFT JOIN LATERAL tới `conversation.messages` (index `messages_conversation`); không bảng, không migration.
- Test sẽ chạy: `-run` lẻ trong gói `conversation/internal/query` (test mới), `conversation` (`TestRowExtras_Plan`), `httpapi` (test map trường), vitest `ConversationList.test`, `FollowUps.test`; tsc, eslint tệp đổi.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên: không có hàm dùng chung về "tin cuối của hội thoại"; hội thoại đã có `ConversationRowExtras` làm đúng việc "điền phần hiển thị cho các dòng danh sách bằng một câu theo ids".
- Dùng lại `ConversationRowExtras` (thêm cột) thay vì câu mới: một lượt đọc cho cả trang, không N+1. Tin cuối lấy bằng LATERAL LIMIT 1 theo index `messages_conversation`. Phía màn: dùng lại `Count` hiện có cho chip.

## Soát thiết kế

- 5.x (kiến trúc): không áp dụng cho mục nằm ngoài phạm vi (không đổi module mới, không migration, không hàng đợi, không gọi ngoài). Ranh giới module giữ nguyên: chỉ đọc bảng của chính module conversation. Sentinel/lỗi: không thêm lỗi mới.
- 5 (database): câu sqlc tĩnh, chạy trong `tenancy.WithTenant` như cũ; điều kiện `tenant_id` ghi rõ trong LATERAL để dùng index; có test kế hoạch (`TestRowExtras_Plan`, 200.000 hội thoại/500.000 tin): không Seq Scan.
- 5 (quyền/dữ liệu cá nhân): không đưa nội dung tin mới ra (chỉ hướng + cờ); `lastSnippet` giữ như cũ.
- 6.x (đồng thời): chỉ đọc, không khóa; tin cuối đọc cùng snapshot của câu danh sách; không tiền, không trạng thái chung.
- Tập rỗng: hội thoại chưa có tin nào (kind lọc ra hết) → hai trường rỗng/false, màn không vẽ tiền tố (có test).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| API trả hướng tin cuối và cờ gửi lỗi đúng 8 ca (chỉ tin khách, shop gửi xong, failed, expired, in_doubt không tính, khách nhắn lại sau lỗi, chưa có tin, ghi chú nội bộ không tính) | `TestList_LastMessageDirection` | `go test -race -count=1 -run '^TestList_LastMessageDirection$' ./internal/modules/conversation/internal/query/` | ok |
| Hợp đồng: có hướng → cả hai trường; chưa có tin → không trường nào | `TestCustomerConversationOut_LastMessage` | `go test -race -count=1 -run '^TestCustomerConversationOut_LastMessage$' ./internal/httpapi/` | ok |
| Không N+1, tin cuối đi index `messages_conversation`, không Seq Scan trên messages/conversations (200.000 hội thoại) | `TestRowExtras_Plan` | `go test -count=1 -run '^TestRowExtras_Plan$' ./internal/modules/conversation/` | ok |
| Dòng hội thoại "Bạn: …", "Chưa gửi được · …" (đỏ, không "Bạn:"), tin khách/dữ liệu cũ/đoạn rỗng không tiền tố | `ConversationList.test` "Task 651: …" | `cd console && npx vitest run src/screens/inbox` | qua |
| Chip "Khách chưa trả lời" xin limit 100 (không bị cắt ở 50) | `FollowUps.test` CH16 (`limit` = "100") | như trên | qua |
| Mã sinh khớp nguồn | — | `make gen` rồi so `git diff` trước/sau (md5 giống nhau); `npx tsc --noEmit`, `go build ./...` | sạch |

## Quyết định thay chủ shop

- QĐ-651-a: "Chưa gửi được" tính cho send_status `failed` và `expired` (khách chắc chắn chưa nhận). `in_doubt` (không rõ đã gửi) KHÔNG tính vì chưa chắc lỗi; `discarded` (shop tự bỏ) không tính. Phương án khác: tính cả in_doubt — dễ đổi một dòng SQL nếu chủ shop muốn.
- QĐ-651-b: tin cuối = tin nhắn/comment/tin riêng mới nhất (không tính ghi chú nội bộ, tin hệ thống), khớp việc `last_snippet` chỉ đổi theo các tin này.
- QĐ-651-c: hai trường mới tùy chọn, chỉ danh sách hội thoại của hộp chat điền; danh sách hội thoại theo khách (`listCustomerConversations`) để trống (không đổi hợp đồng cũ, màn không vẽ tiền tố).
- QĐ-651-d: dòng lỗi vẽ "Chưa gửi được · đoạn tin" (chữ đỏ đậm như `.fail` của mockup, không kèm "Bạn:"), theo mockup.
- QĐ-651-e: chip "Khách chưa trả lời": xin `limit=100` (tối đa của API); từ 100 dòng chip hiện "99+" (Count có sẵn). Không thêm API đếm.


## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có) Task không có mục kế hoạch riêng; làm theo QĐ-621-b của task-621.

## Việc phát hiện thêm

(không có)

## Reviewer

Tệp đổi (reviewer đọc toàn tệp): queries/conversation/read.sql, internal/modules/conversation/internal/{calls/calls.go, query/list_dynsql.go, query/last_message_test.go}, internal/modules/conversation/explain_test.go, internal/httpapi/{handlers_calls.go, conversation_last_test.go}, openapi/openapi.yaml (đoạn ConversationSummary), console/src/screens/inbox/{ConversationRow.tsx, FollowUps.tsx, inbox.css, ConversationList.test.tsx, FollowUps.test.tsx}; mã sinh qua diff.

Kết luận: ĐẠT (lượt 1, reviewer đọc toàn bộ tệp viết tay đã liệt kê; không có phát hiện phải sửa). Ghi chú: InboxTopBar.tsx nêu ở mục Ảnh hưởng nhưng không cần sửa (Count đã hiện "99+" từ 100); LATERAL chạy tối đa 50 lần mỗi trang, đã đo bằng TestRowExtras_Plan.
