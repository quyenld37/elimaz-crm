# Yêu cầu chức năng — Luồng xử lý đơn theo bước (bản 2)

Mockup: `docs/mockups/ux-1412/luong-don.html` (bản 2, 14/12/2026). Tham khảo: Shopee, TikTok Shop, Sapo, Haravan, Shopify (nguồn trong chat 14/12).
Nối tiếp `2026-12-12-xu-ly-don-tai-cho.md` (khung làm việc, thanh chọn nhiều, báo kết quả đã có).

## Phần chủ shop

**Mục tiêu:** nhân viên vào màn Đơn hàng biết ngay việc cần làm: mỗi tab, mỗi ô con chỉ có một việc, một chỗ bấm.

**Ai dùng, ở màn nào:** nhân viên bán, nhân viên kho; màn Đơn hàng và Kho › Đóng gói.

**Các ca**

| # | Loại | Tình huống | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Đơn đã xác nhận, chưa có vận đơn | Tab Đóng gói, ô "Chưa gửi hãng" |
| 2 | Thường | Gửi SPX thành công, chưa đóng gói | Tab Đóng gói, ô "Chờ đóng gói" (không còn sang Đang chuyển) |
| 3 | Thường | Đã có vận đơn, bấm "Đã đóng gói" | Tab Đóng gói, ô "Chờ SPX lấy" |
| 4 | Thường | SPX báo đã lấy hàng | Tab Đang chuyển |
| 5 | Khó | Đóng gói trước khi gửi SPX | Ở "Chưa gửi hãng", chip "Đã đóng gói"; gửi xong sang thẳng "Chờ SPX lấy" |
| 6 | Thường | Ô "Chờ đóng gói" có 7 đơn, 3 chưa in nhãn | Chip "Chưa in nhãn" trên 3 dòng; lọc "Chưa in nhãn 3" chỉ hiện 3 đơn; in xong chip mất |
| 7 | Thường | Bấm 1 dòng | Khung phải mở, nút chỉ làm cho đơn đó; không có thanh chọn nhiều |
| 8 | Thường | Tích 2 đơn trở lên | Khung phải đóng; thanh đáy "Đã chọn N đơn", nút ghi số đơn làm được ("Xác nhận 10/11") |
| 9 | Khó | Bỏ tích còn 1 đơn / bỏ hết | Còn 1: mở lại khung phải cho đơn đó; hết: đóng tất cả |
| 10 | Thường | Tab Xác nhận | Thanh đáy chỉ có Xác nhận; ⋯ có Giao cho… (Hủy đơn làm từng đơn ở khung, xem tệp task) |
| 11 | Thường | Ô "Chưa gửi hãng" / "Chờ đóng gói" / "Chờ SPX lấy" | Nút chính lần lượt: Gửi SPX / In nhãn + Đã đóng gói / không có; ⋯ có In phiếu nhặt, Giao cho…, Hủy vận đơn (khi có vận đơn) |
| 12 | Thường | Tab Đang chuyển, Thành công, Chuyển hoàn, Hủy | Không có ô tích, không có thanh nút; bấm dòng chỉ để xem |
| 13 | Thường | Hủy 2 vận đơn hàng loạt | Hỏi lại một lần, ghi mã đơn; xong đơn về "Chưa gửi hãng" với chip "Cần gửi lại", dòng nháy một lần |
| 14 | Lỗi | Gửi SPX 8 đơn, 1 đơn thiếu phường | Khung kết quả: 7 đã gửi, 1 chưa gửi kèm lý do và nút Mở đơn; đơn lỗi ở lại "Chưa gửi hãng" |
| 15 | Lỗi | Hủy vận đơn khi SPX đã lấy hàng | Không hủy được; báo lý do, đơn không đổi |

**Không làm:** quét mã vạch khi đóng gói, cảnh báo quá hạn gửi, gộp đơn trùng khách, thêm trạng thái đơn mới, đổi số đếm hay tên tab.

**Anh/chị bấm thử trên crm-thu:**
1. Xác nhận 3 đơn.
2. Vào tab Đóng gói, ô Chưa gửi hãng, gửi SPX cả 3.
3. Thấy cả 3 sang ô Chờ đóng gói, có chip Chưa in nhãn.
4. In nhãn, thấy chip mất.
5. Bấm Đã đóng gói, thấy đơn sang ô Chờ SPX lấy.
6. Hủy vận đơn 1 đơn, thấy đơn về Chưa gửi hãng với chip Cần gửi lại.

## Phần agent

**Kế hoạch**
- **Máy chủ:**
  - Xếp nhãn "Chờ thu gom" (`awaiting_pickup`) vào nhóm Đóng gói (`internal/queries/orderview/nhanh.go` `GroupLabels`).
  - Thêm 3 ô con của nhóm Đóng gói, suy từ dữ liệu có sẵn:
    - Chưa gửi hãng = `confirmed`, `packing`, `packed`, `sending`.
    - Chờ đóng gói = `awaiting_pickup` mà chưa đóng gói.
    - Chờ SPX lấy = `awaiting_pickup` mà đã đóng gói.
  - Thêm cờ "chưa in nhãn" lấy từ `shipments.label_printed_at`.
  - Thêm lệnh hủy vận đơn nhiều đơn: dùng lại lệnh hủy một đơn, mỗi đơn chạy riêng, báo kết quả từng đơn.
- **Màn hình:**
  - Thanh nút theo tab và ô con.
  - Luật chọn: 1 đơn dùng khung phải, từ 2 đơn dùng thanh đáy.
  - Tab xem không có ô tích.
  - Chip "Cần gửi lại", "Chưa in nhãn".
  - Màn Kho › Đóng gói dùng cùng luồng.
- Vùng rủi ro: `internal/queries/` và `openapi/`. Làm đủ thủ tục: tệp task, test trước, reviewer Opus.

**Chủ shop duyệt:** OK 14/12/2026 trong chat ("okay ra soát kĩ rồi xử lý toàn bộ luồng giúp t nhé"), chốt mockup bản 2 A–G.
OK 15/12/2026 trong chat ("ok") cho 3 điểm khác hình: không có "Hủy đơn" hàng loạt (hủy từng đơn ở khung phải); hủy vận đơn báo "Đã gửi yêu cầu hủy, chờ hãng xác nhận" + chip "Chờ hãng hủy"; hộp hủy vận đơn bắt buộc "Lý do".

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn | Cách khác |
|---|---|---|---|---|---|
| 14/12 | Đơn ở tab Đóng gói tới khi SPX lấy hàng (theo Shopee, TikTok) | Tab đúng nghĩa; In nhãn, Đã đóng gói không còn nằm ở tab Đang chuyển | Xếp tab khác Nhanh ở nhãn "Chờ thu gom" | ước 1–1,5 ngày một lần; mỗi lần dùng 0 | Chỉ sửa màn (nửa ngày, gốc rối còn) |
| 14/12 | Lọc "Chưa in nhãn" (theo Sapo, Haravan) | Không sót nhãn | Thêm một cờ vào dòng danh sách | ước nhỏ, dữ liệu đã có | Không làm |

## Kết quả

| Ca | Test | Kết quả |
|---|---|---|
