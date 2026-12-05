# Yêu cầu chức năng — <TÊN NGẮN>

Mẫu cho việc vừa và lớn (quy trình trong `CLAUDE.md` mục "Quy trình làm việc", chủ shop chốt 06/12/2026; việc nhỏ không cần tệp này). Chép tệp này thành
`docs/yeu-cau/<ngày>-<tên>.md`, điền phần của chủ shop, rồi dán **Câu lệnh mẫu** ở cuối vào một phiên CRM mới.

## Phần chủ shop điền (5–10 phút)

**Mục tiêu** (một câu: ai được gì):

**Ai dùng, ở màn nào:**

**Các ca** — mỗi ca: tình huống cụ thể, có số → kết quả mong muốn. Mỗi ca sẽ thành một test.

| # | Loại | Tình huống (có số thật) | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | | |
| 2 | Khó | | |
| 3 | Lỗi / bị chặn | | |

**Không làm** (để agent không làm thừa):

**Anh sẽ bấm thử thế nào trên crm-thu** (các bước, thấy gì là đúng):

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop** (chỗ yêu cầu chưa rõ; chưa trả lời thì chưa code):

**Kế hoạch** (5–10 dòng: làm gì, chạm vào đâu, vì sao là cách gọn nhất). Việc lớn: 2 phương án, mỗi phương án ghi
được gì · mất gì / rủi ro · tốn bao nhiêu, và phương án đề xuất.

**Chủ shop duyệt:** chưa (ghi "OK <ngày>" hoặc sửa)

## Quyết định (mỗi điểm quyết định một dòng; chủ shop chốt 06/12/2026)

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|

## Kết quả (agent điền khi xong)

| Ca | Test | Kết quả |
|---|---|---|

Commit · CI · reviewer (OCR) · đã lên crm-thu chưa · chủ shop bấm thử: chưa / đạt / trả về (lý do).

---

## Câu lệnh mẫu (dán vào phiên CRM mới, đứng ở `apps/crm`)

```
Làm yêu cầu docs/yeu-cau/<tệp>.md theo đúng 7 bước:
1. Đọc yêu cầu và code liên quan. Điền "Câu hỏi cho chủ shop" và "Kế hoạch" (gọn nhất qua hết các ca; việc lớn 2
   phương án kèm đánh đổi). DỪNG, báo tôi duyệt. Chưa có "OK" của tôi thì không viết code.
2. Sau khi tôi OK: tạo task bằng scripts/agent/new-task.sh, mỗi ca trong bảng thành một test, viết test trước.
3. Code phần nhỏ nhất cho test qua. Không làm thứ ngoài "Các ca"; thấy việc khác thì ghi vào "Việc phát hiện thêm".
4. Chạy kiểm theo CLAUDE.md (hook, ci-task, reviewer), sửa đến khi qua.
5. Điền bảng "Kết quả": ca → tên test → kết quả. Commit cục bộ, không push, không deploy.
6. Báo tôi bằng tiếng Việt: đã xong ca nào, chưa kiểm gì, và các bước để tôi bấm thử.
```
