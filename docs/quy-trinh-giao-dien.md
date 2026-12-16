# Quy trình làm giao diện CRM

Bắt buộc cho mọi task chạm `console/src` (trừ test và mã sinh). Chủ shop chốt phạm vi 03/12/2026: chỉ cho CRM.
Cổng `scripts/agent/task-check.sh` chặn báo xong và commit khi tệp task thiếu mục "Giao diện" (bước 8).

## Vì sao có quy trình này

Giao diện CRM đã phải làm lại 3 lần (29/11, 02/12, 03/12). Năm nguyên nhân, mỗi bước dưới đây chặn một cái:

1. Không có hệ thống thiết kế viết ra, mỗi màn tự chọn màu, chữ đậm, khoảng cách → nay có `DESIGN.md` và `ui/`.
2. Agent được giao "sửa cho khớp", không ai giao "bớt": màn đủ chức năng nhưng rối, nhiều chữ, nói lặp → bước 2.
3. Chỉ máy kiểm chỗ **vỡ** (`check-ui`), không ai soát chỗ **xấu, rối** → bước 6 (skill `impeccable`, từ 05/12).
4. Gửi chủ shop trước khi tự soát, nên chủ shop thành người tìm lỗi → bước 7.
5. Đổi bố cục, hành vi mà không có ảnh để duyệt trước → bước 3.

## Nguồn chuẩn (đọc trước khi làm)

- `DESIGN.md`: màu theo vai, ba mức đậm, thang khoảng cách, đầu trang, bảng, chip, câu chữ. Luôn thắng.
- Mockup đã chốt: `docs/mockups/ux-0312/` (danh sách đơn, chi tiết đơn, tồn kho, bản B "dịu hơn" `mau-ab.html`),
  `docs/mockups/ux-1612/`, `docs/mockups/ux-ctv/` (16/12: khung màn chuẩn, xem mục "Mẫu màn làm việc" của `DESIGN.md`).
- Thành phần: `console/src/ui/` và trang "Bộ component" (`/bo-component`).

## Tám bước

**0. Phân loại.** Loại **M** (cần mockup chủ shop duyệt trước khi code): màn mới; đổi bố cục; đổi hành vi (nút đổi chỗ,
thêm/bỏ bước, cách mở). Loại **N** (không cần mockup): sửa màu, khoảng cách, câu chữ, lỗi vỡ trong màn có sẵn, không
đổi bố cục. Không chắc là M.

**1. Việc chính của màn.** Viết một câu "Nhân viên vào màn này để ___" và ba thứ phải thấy ngay ở màn đầu (1512×767
và 390×844). Mọi thứ khác là phụ.

**2. Bớt trước khi vẽ.** Trả lời sáu câu, ghi kết quả vào tệp task:
- Thông tin nào nói hai lần (tiêu đề, băng báo, mô tả)? Giữ một chỗ.
- Câu nào dài hơn một dòng ở chỗ nhân viên chỉ thao tác? Rút còn một dòng, chi tiết để ở màn chi tiết.
- Khung, băng nào gộp được? Nhiều cảnh báo cùng loại là một khung có danh sách.
- Nút nào phụ? Tối đa một nút chính; nút phụ hiếm dùng vào ⋯ (điện thoại luôn vào ⋯).
- Màn đầu có quá ba chỗ chữ đậm 600 trở lên ngoài tiêu đề không? Bớt.
- Mảng nền màu nào không báo trạng thái (vàng, đỏ, xanh) và không phải dòng đang chọn? Bỏ.

**3. Mockup (loại M).** HTML tĩnh trong `docs/mockups/<đợt>/` dùng `ux-0312/he-thong.css` + `diu.css`, dữ liệu giống
thật có ca khó (tên 120 ký tự, 0/1/200 dòng, số lớn, mọi trạng thái). Chụp 1512 và 390 (thêm 360 khi chữ dài). Gửi
trang "Hiện tại / Đề xuất" kèm bảng đổi hành vi đánh số. Chờ chủ shop chốt; chưa chốt không code.

**4. Code chỉ bằng `ui/`.** `PageHeader` (title, status, meta, actions), `Stack`, `DataTable` (khai `phone` cho cột),
`StatusChip` + `statusTone`, `Notice`, `StatTile`, `FilterBar`, ô nhập (`hideLabel` trên thanh lọc). Không
`style={{ margin… }}` (lint chặn), không màu, cỡ chữ, độ đậm mới, không chip nền đặc. Thiếu thành phần thì thêm vào
`ui/` kèm test và mục ở trang Bộ component.

**5. Máy kiểm.** `cd console && npm run check-ui -- --route <route> … --widths 1512,390 --profiles thuong,kho --out
<thư mục>/sau.txt --shots <thư mục>/sau/` (chụp cả bản trước để so). Không loại lỗi nào tăng so với trước. Thêm test,
`npx tsc --noEmit`, eslint các tệp đổi.

**6. Mắt kiểm (đổi 05/12: impeccable thay `design-critic`).** Tự mở từng ảnh sau (cả 390) trước, sửa chỗ thấy. Rồi gọi skill `impeccable` (`.claude/skills/impeccable`) lệnh `critique` cho màn đã đổi (màn mới, đổi bố cục: thêm `audit`), kèm ảnh mockup nếu có; nó đọc `DESIGN.md`. Sửa đến khi không còn lỗi mức nặng hay vừa. Lỗi nó báo mà là quyết định của chủ shop (đổi màu, bố cục, câu chữ đã chốt) thì ghi vào danh sách cần OK, không tự đổi; `DESIGN.md` và mockup đã chốt luôn thắng gợi ý của skill.

**7. Gửi chủ shop.** Chỉ sau bước 6. Một trang ảnh trước/sau (1512, 390) + danh sách đổi hành vi và câu chữ cần OK.

**8. Ghi tệp task**, mục `## Giao diện` (mẫu ở `docs/tasks/_mau.md`):

```
## Giao diện
- Loại: M (mockup docs/mockups/<đợt>/<tệp>, chủ shop chốt <ngày>) | N (<lý do không cần mockup>)
- Việc chính: Nhân viên vào màn này để …
- Bớt: <đã bỏ/gộp gì>
- Ảnh trước/sau: <thư mục>
- check-ui: TỔNG: … (trước) → TỔNG: … (sau)
- impeccable: critique <kết luận> (<số lỗi nhẹ còn lại>)
```

## Tự soát nhanh trước khi gọi impeccable (mười câu)

1. Một tiêu đề, tối đa một nút chính, thanh trên không lặp tiêu đề?
2. Việc chính thấy ngay ở màn đầu cả 1512 và 390?
3. Không ý nào nói hai lần?
4. Chữ đậm chỉ ở tên, tiêu đề khối, nút chính, mục đang chọn?
5. Nền màu chỉ ở dòng đang chọn, tin mình gửi, cảnh báo vàng/đỏ, "xong" xanh?
6. Đỏ chỉ cho việc gấp; nhãn thông tin (Hay hoàn…) không đỏ?
7. Khối thẳng mép, cách nhau theo thang; không thẻ nằm lẻ trên hàng?
8. Không cắt chữ ở nút, tab, chip, tiền; tên dài cắt "…" một dòng?
9. Điện thoại: bảng thành thẻ, nút phụ vào ⋯, không cuộn ngang, chạm được (44px)?
10. Trạng thái tải, rỗng, lỗi, không quyền có hình riêng?
