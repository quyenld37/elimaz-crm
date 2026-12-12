# Yêu cầu chức năng — Xử lý đơn tại chỗ + kiểu nhìn mới (Chàm)

Chủ shop yêu cầu 12/12/2026, chốt bố cục và kiểu nhìn cùng ngày. Mockup đã chốt: `docs/mockups/ux-1212/`
(trang so sánh `index.html`; bố cục = các trang `a-`, `b-`, `b2-`, `c-`, `d-`, `e-`; kiểu nhìn = `kieu-1.css` + `mau-cham.css`,
ảnh `anh/*-cham-1512.png`).

## Phần chủ shop điền

**Mục tiêu:** sale xử lý trọn một đơn (xác nhận → gửi SPX → in nhãn → đóng gói, sửa hoặc hủy khi nhầm) ở một chỗ,
không chuyển màn, không đi tìm lại đơn; CRM có kiểu nhìn đẹp, sống động, không cần giống web.

**Ai dùng, ở màn nào:** sale và kho; màn Đơn hàng › Danh sách đơn và Kho › Đóng gói; mọi màn sau này có luồng nhiều bước
dùng lại cùng component.

**Luật chung (chủ shop 12/12):** việc nhiều bước hay nhiều sản phẩm phải làm được ở một chỗ, ở mọi màn. Thành phần chung
nằm ở `console/src/ui/`, màn nào dùng thì dùng lại, không viết riêng.

**Các ca**

| # | Loại | Tình huống | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Tab Tất cả, chọn 4 đơn: 2 "Mới", 1 "Chờ duyệt giảm giá", 1 "Đã xác nhận" | Thanh chọn nhiều hiện "Xác nhận 2/4" và "Giao cho…"; không hiện In nhãn / Đã đóng gói; không có dòng chữ xám dưới nút |
| 2 | Thường | Bấm "Xác nhận 2/4" | Chỉ gửi 2 đơn hợp lệ, không hỏi lại; khung kết quả "Đã xác nhận 2 đơn" |
| 3 | Lỗi | Trong 2 đơn gửi đi, 1 đơn bị máy chủ từ chối (ví dụ 409 đổi phiên bản) | Khung kết quả một dòng tóm tắt + danh sách đơn chưa được kèm lý do; mã đơn bấm mở khung làm việc; không có chữ "tải lại"; danh sách tự cập nhật |
| 4 | Thường | Bấm một đơn trong danh sách | Khung làm việc ghim bên phải (không phủ danh sách), dòng đó tô nền; danh sách ẩn cột Món, Phụ trách, Lúc khi khung mở |
| 5 | Thường | Đơn "Mới" đang mở trong khung | Thấy Giao tới (Sửa), Sản phẩm (Sửa, đơn 6 món hiện 3 + "Xem thêm 3 món"), Thanh toán; nút chính "Xác nhận đơn", nút "Hủy đơn" (có hộp hỏi lý do như cũ) |
| 6 | Thường | Đơn đã xác nhận, chưa có vận đơn | Bước "Kiểm trước khi gửi SPX": người nhận, địa chỉ, thu hộ (ghi "= tổng đơn" khi bằng), cân nặng — mỗi dòng có Sửa tại chỗ; phí SPX; nút "Gửi SPX · <phí>" chạy luôn không hỏi |
| 7 | Thường | Ô "Xong thì mở đơn kế tiếp" đang tích, bấm xong bước chính | Khung chuyển sang đơn kế tiếp trong cùng tab; nút ‹ › và chữ "n/N trong <tab>" đúng; bỏ tích thì ở lại đơn vừa làm |
| 8 | Khó | Vừa chuyển sang đơn kế tiếp ngay sau khi bấm | Bấm đúp không gửi luôn đơn kế tiếp (nút chính của đơn mới khóa tới khi đơn mới tải xong) |
| 9 | Thường | Tab Đóng gói, chọn 5 đơn: 2 chưa gửi, 3 đã có vận đơn | Nút "Gửi SPX 2/5", "In nhãn", "Đã đóng gói", ⋯ (In phiếu nhặt); số "k/n" đúng theo từng nút |
| 10 | Thường | Bấm "Gửi SPX 2/5" | Hộp hỏi lại: từng đơn + phí, tổng phí ước, số đơn bỏ qua và vì sao; "Thôi" không gửi gì; "Gửi 2 đơn" gửi lần lượt, máy chủ kiểm từng đơn |
| 11 | Lỗi | SPX không trả lời một đơn khi gửi | Khung kết quả ghi đơn đó "chưa rõ kết quả, CRM đang tra lại"; không tự gửi lại |
| 12 | Thường | Đơn đã gửi SPX, chưa lấy hàng, đang mở ở bước In nhãn / Đóng gói | Thấy mã vận đơn, phí, nhãn; nút chính "In nhãn", nút "Đã đóng gói"; dòng "Gửi nhầm? Hủy vận đơn" |
| 13 | Thường | Bấm "Hủy vận đơn" → đồng ý | Hộp hỏi lại trước; hủy xong khung quay về bước gửi, giữ nguyên thông tin, báo xanh "Đã hủy vận đơn …", nút "Gửi lại SPX · <phí>" |
| 14 | Bị chặn | Hủy vận đơn khi SPX đã lấy hàng | Báo lỗi của máy chủ (shipment_not_cancellable) bằng lời dễ hiểu, vận đơn giữ nguyên |
| 15 | Thường | Chọn 3 đơn, bấm "Đã đóng gói" | Hộp hỏi lại "Đánh dấu 3 đơn đã đóng gói?" (máy chủ chỉ cho đi tới); 1 đơn thì chạy luôn |
| 16 | Thường | Kho › Đóng gói | Dùng đúng thanh chọn nhiều + khung làm việc của màn Đơn; bỏ thanh `selbar` viết riêng |
| 17 | Khó | Điện thoại 390: tên khách 60+ ký tự, đơn 6 món, chọn nhiều | Thanh chọn nhiều nổi đáy (dòng 1: số đã chọn + Bỏ chọn; dòng 2: nút); khung làm việc phủ toàn màn, nút "‹ Danh sách", nút chính dính đáy; không tràn chữ |
| 18 | Bị chặn | Người không có quyền (xác nhận, gửi hãng ở kho, in) | Nút tương ứng không hiện trong thanh chọn nhiều; trong khung hiện lý do một dòng |
| 19 | Thường | Kiểu nhìn | Mọi màn CRM theo Kiểu 1 + màu nhấn Chàm #4f46e5: nền xám nhạt ở menu, vùng làm việc trắng, bo góc 8/12px, nút chính chàm; màu trạng thái giữ nghĩa (đỏ gấp, vàng chú ý, xanh lá xong) |

**Không làm:** gộp hay bỏ màn Kho › Đóng gói, Giao hàng, trang chi tiết đơn (giữ nguyên, khung có "Mở trang đầy đủ" trong ⋯);
so phí nhiều hãng (chỉ có SPX); nút "Hoàn tác" (máy chủ chưa lùi trạng thái đơn); lợi nhuận ở Tổng quan (phiên khác đang làm).

**Anh sẽ bấm thử thế nào trên crm-thu:** vào Đơn hàng, chọn mấy đơn lẫn trạng thái → thấy "Xác nhận k/n"; mở một đơn,
xác nhận → gửi SPX → in nhãn → đã đóng gói mà không rời màn; gửi rồi hủy vận đơn → thấy quay về bước gửi, bấm "Gửi lại SPX".

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop:** không còn. SPX không thu phí hủy vận đơn trước lúc lấy hàng (chủ shop 12/12).

**Kế hoạch:** chia 3 task, làm lần lượt (mỗi task một phiên, tối đa 2 phiên viết code):
1. **Kiểu nhìn:** cập nhật `DESIGN.md` (bỏ dòng "giữ họ màu của web", thêm Kiểu 1 + Chàm), đổi biến màu, bo góc trong
   `console/src/styles.css` và `ui/`; chụp lại các màn chính 1512/390, rà màn nào dùng màu riêng.
2. **Component + màn Đơn:** sửa `ui/BulkBar` (lọc nút theo mục làm được, "k/n", ⋯, điện thoại nổi đáy); thêm `ui/` báo
   kết quả và `ui/` khung làm việc (từ `Drawer`); màn Đơn dùng chúng, gắn khối có sẵn (sửa địa chỉ, sửa món, hủy đơn,
   `ShippingPanel` thu về bước "Kiểm trước khi gửi SPX", in nhãn, đóng gói, hủy vận đơn). Các ca 1–15, 17–18.
3. **Kho › Đóng gói** dùng lại component (ca 16), xóa `selbar` riêng.

**Chủ shop duyệt:** OK 12/12/2026 (bố cục mockup ux-1212, kiểu nhìn Kiểu 1 + Chàm).

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn | Cách khác |
|---|---|---|---|---|---|
| 12/12 | Giữ các màn hiện có, làm trọn một đơn trong khung bên phải của danh sách (cách A) | Không chuyển màn, dùng lại khối có sẵn | Khung dài, phải chỉ hiện việc của bước hiện tại | ước 2 task | Nút "bước kế" trên dòng (không đủ cho việc nhiều bước); nút "Đơn kế tiếp" ở trang chi tiết (vẫn phải rời danh sách) |
| 12/12 | Component chung ở `ui/`, chỉ chốt khi 2 màn thật dùng (Đơn + Kho › Đóng gói) | Đồng bộ, không phình | Sửa `BulkBar` đổi cả màn đang dùng (chỉ Đơn + trang mẫu) | +1 task | Sửa riêng màn Đơn trước rồi tách sau |
| 12/12 | Hỏi lại chỉ ở: gửi SPX nhiều đơn, đã đóng gói nhiều đơn, hủy vận đơn, hủy đơn | Nhanh; hộp hỏi còn được đọc | Bấm nhầm "Xác nhận" phải hủy đơn để sửa | 2 hộp hỏi dùng `ui/Dialog` | Hỏi mọi nút (chậm, quen tay bấm qua) |
| 12/12 | Gửi nhầm: "Hủy vận đơn" trong khung, hủy xong quay về bước gửi giữ nguyên thông tin | Sửa nhầm 2 lần bấm, không tốn phí (SPX không thu phí hủy, chủ shop 12/12) | Hủy được chỉ khi SPX chưa lấy hàng | Dùng `cancelShipment` có sẵn | Đi tìm màn khác để hủy |
| 12/12 | CRM không cần giống web; Kiểu 1 "Sáng gọn" + màu nhấn Chàm #4f46e5 | Đẹp, có điểm nhấn, tách màu trạng thái | Mọi màn đổi màu cùng lúc, phải rà | ước 1–2 task | Kiểu 0 nâu be, Kiểu 2 menu tối; Tím, Xanh ngọc, Hồng mận (lẫn chip đỏ) |

## Kết quả (agent điền khi xong)

| Ca | Test | Kết quả |
|---|---|---|

Commit · CI · reviewer (OCR) · đã lên crm-thu chưa · chủ shop bấm thử: chưa.

---

## Câu lệnh mẫu (dán vào phiên CRM mới, đứng ở `apps/crm`)

```
Làm phần <1|2|3> của yêu cầu docs/yeu-cau/2026-12-12-xu-ly-don-tai-cho.md (bố cục và kiểu nhìn đã chốt 12/12, mockup
docs/mockups/ux-1212/). Đọc yêu cầu, mockup và code liên quan; tạo task bằng scripts/agent/new-task.sh; mỗi ca của phần
đó thành một test, viết test trước; code khớp mockup; chạy kiểm theo CLAUDE.md (hook, ci-task, impeccable, reviewer);
điền bảng "Kết quả"; commit cục bộ, không push, không deploy; báo tôi bằng tiếng Việt.
```
