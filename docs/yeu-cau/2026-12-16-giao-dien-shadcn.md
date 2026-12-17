# Yêu cầu chức năng — Viết lại giao diện CRM bằng shadcn/ui, mockup và code một bản

Chủ shop yêu cầu 16/12/2026. Việc lớn, gom **một task** (một tệp này, một nhánh, một lần gộp), chạy nhiều chặng nối tiếp.

## Phần chủ shop điền

**Mục tiêu:** chủ shop duyệt ảnh nào thì CRM chạy đúng như ảnh đó. Làm giao diện nhanh hơn: không vẽ mockup hai lần,
không phải sửa đi sửa lại.

**Ai dùng, ở màn nào:** nhân viên, mọi màn của console CRM (khoảng 40 nhóm màn trong `console/src/screens`).

**Vì sao (chủ shop 16/12):** mockup ux-1612 đã chốt (artifact U4eqPb7SzAxU7HYXC69RLx) nhưng code ra khác hẳn và xấu
hơn: ô chọn hiện menu xám của macOS, nhóm nút "Hôm nay" có viền đôi, lịch bị cắt trong popup, font và logo bị đổi.
Nguyên nhân đo được: component viết tay (`console/src/ui`, 31 tệp, 5.300 dòng), CSS tay 15.800 dòng, mockup là HTML vẽ
tay riêng (`mock.css`, class `m-*`, không dùng class nào của code), mỗi lần chép lại thì lệch.

**Các ca**

| # | Loại | Tình huống | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Ô chọn bất kỳ, ví dụ "Tất cả nền tảng / Facebook / Zalo OA" ở Hộp chat | Danh sách mở ra kiểu shadcn theo màu CRM, không còn menu của hệ điều hành; dùng được phím mũi tên, Enter, Esc |
| 2 | Thường | Nhóm nút kỳ "Hôm nay · Hôm qua · 7 ngày · Tháng này · Tùy chọn" ở Tổng quan, Báo cáo | Ô đang chọn đúng như mockup 16/12: nền chàm nhạt, chữ chàm đậm, **một** viền ngoài, không viền đôi |
| 3 | Khó | Ô ngày sinh trong popup "Thêm khách", popup đang cuộn | Lịch nổi lên trên popup, không bị cắt, không làm popup cuộn |
| 4 | Thường | 10 màn trong mockup 16/12 (Tổng quan, Báo cáo đơn, Bán chạy, Tồn kho, Phiếu kho, Kiểm kho, Quà sinh nhật, Chiến dịch, Khách hàng, Hướng dẫn) và các màn CTV (ux-ctv) | Ảnh code 1512 và 390 đặt cạnh ảnh mockup, cùng dữ liệu: khớp bố cục, màu, chữ, góc bo, font, logo |
| 5 | Khó | Dữ liệu khó (tên 120 ký tự, 0 / 1 / 200 dòng, số tiền lớn), bề ngang 390, 1280, 1512 | Không tràn, không cuộn ngang, không che (check-ui không tăng lỗi so với trước) |
| 6 | Lỗi / bị chặn | Một lần sửa code làm đổi hình một màn đã chốt (đổi font, viền, logo…) | Test so ảnh báo đỏ, không gộp được cho tới khi chủ shop duyệt ảnh mới |
| 7 | Lỗi / bị chặn | Viết `<select>` gốc, màu, cỡ chữ, góc bo ngoài theme, hoặc tệp CSS riêng trong màn | Lint chặn |
| 8 | Thường | Mọi chức năng đang chạy (lên đơn, tồn kho, tiền COD, CTV…) | Vẫn chạy như cũ: 190 test giao diện hiện có xanh, e2e chạy lại một lần cuối mỗi chặng |
| 9 | Thường | Ý tưởng giao diện mới sau task này | Làm thẳng trong code trên nhánh, chạy dữ liệu giả, tự chụp ảnh gửi chủ shop; ảnh chốt thành ảnh chuẩn. Không vẽ HTML tay nữa |

**Không làm:**
- Không đổi hành vi (nút, bước, cách mở) ngoài những gì mockup đã chốt; chỗ nào phải đổi thì ghi danh sách xin OK riêng.
- Không đổi máy chủ, API, dữ liệu.
- Không đo hay tối ưu tốc độ màn chạy (chủ shop chọn "làm nhanh hơn" = làm việc nhanh hơn, không phải màn nhanh hơn).
- Không push, không deploy.

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop:**
1. Trong lúc làm task này (ước 3–4 tuần), **dừng các task giao diện khác** của console để khỏi đụng nhau được không?
   Các task máy chủ vẫn chạy bình thường. Đề xuất: dừng, vì task này thay mọi component, task khác sửa song song sẽ
   xung đột liên tục.
2. Màn chưa có mockup chốt (khoảng 30 nhóm): làm theo khung chuẩn ux-ctv + DESIGN.md rồi gửi ảnh duyệt theo lô, được
   không?

**Đo trước khi làm (16/12):**
- Code chết gần như không có: 2 tệp, 42 dòng (`screens/don/CountLabel.tsx`, `shared/ActCell.tsx`); khoảng 100 trong
  1.389 class CSS không thấy chỗ dùng (đếm thô). Xóa thẳng chỉ bớt vài phần trăm.
- Phần giảm lớn đến từ viết lại: bỏ 15.800 dòng CSS tay (thay bằng theme + Tailwind), 31 component thay bằng shadcn,
  gộp đoạn trùng khi làm lại từng màn. Nên "dọn style" và "viết lại component" là **một việc**, làm một lần.

**Kế hoạch (một task, các chặng nối tiếp trên cùng nhánh `ui/shadcn-1612`, mỗi chặng test xanh + ảnh cho chủ shop):**

| Chặng | Làm gì | Ước (chưa đo) |
|---|---|---|
| 0 | Xóa 2 tệp chết và class CSS chết đã xác nhận | 0,5 ngày |
| 1 | Cài Tailwind + shadcn/ui (Radix bên dưới); một tệp theme lấy màu, font (Mulish tiêu đề, font hệ thống cho chữ), góc bo, khoảng cách từ DESIGN.md và mockup 16/12; sửa ADR-44, thêm dòng vào `docs/phu-thuoc.md` | 0,5–1 ngày |
| 2 | Viết lại 31 component `ui/` trên shadcn, **giữ nguyên tên và cách gọi** nên màn chưa phải sửa; xóa `ui.css`; 26 test của `ui/` xanh; ca 1, 2, 3 | 2–3 ngày |
| 3 | Khóa đồng bộ: ảnh chuẩn cho từng màn (Playwright so ảnh trên dữ liệu giả của `qa/check-ui`), trang so "Mockup / Code"; lint chặn `<select>` gốc, màu ngoài theme, CSS riêng trong màn; ca 6, 7. Sửa `docs/quy-trinh-giao-dien.md` bước 3 (mockup làm bằng code, ca 9) | 1 ngày |
| 4 | 10 màn mockup 16/12 + màn CTV: làm lại bằng Tailwind cho khớp ảnh, xóa CSS cũ của màn; chủ shop duyệt ảnh, ảnh duyệt thành ảnh chuẩn; ca 4, 5 | 3–4 ngày |
| 5 | Khoảng 30 nhóm màn còn lại, theo lô; xóa `styles.css` và mọi CSS màn còn sót | 8–12 ngày |

Tổng ước 3–4 tuần, tối đa 2 phiên song song trên các nhóm màn tách nhau. Sau chặng 4 (khoảng 1 tuần) các màn chính đã
khớp mockup.

**Vì sao cách này:** giữ tên component nên chặng 2 thay ruột mà không vỡ 72.000 dòng màn; ảnh chuẩn và lint làm
"lệch mockup" thành lỗi máy bắt, không cần chủ shop đi soi.

**Chủ shop duyệt:** OK 16/12 (cả kế hoạch; câu 1: dừng task giao diện khác của console trong lúc làm; câu 2: màn chưa có mockup làm theo khung ux-ctv + DESIGN.md, gửi ảnh duyệt theo lô)

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn (một lần / mỗi lần; ước ghi "ước") | Cách khác |
|---|---|---|---|---|---|
| 16/12 | Dùng shadcn/ui + Tailwind + Radix cho mọi component (chủ shop yêu cầu) | Component đẹp, chạy đúng (dropdown, lịch, popup, phím); chỉnh theo mockup được vì mã nằm trong dự án | Thêm 3 thư viện ngoài, sửa ADR-44; chạm mọi màn | Một lần: chặng 1–2, ước 3–4 ngày. Mỗi lần: bớt công vì có sẵn | Giữ component tự viết và vá: đã thử nhiều lần, không dứt |
| 16/12 | Mockup làm bằng chính code + ảnh chuẩn + lint (một bản duy nhất) | Ảnh duyệt là màn chạy; lệch thì test đỏ | Phác ý tưởng lạ chậm hơn HTML; ý bị gạt thì bỏ code trên nhánh | Một lần: ước 1 ngày. Mỗi lần: bỏ được lần vẽ thứ hai | Mockup HTML dùng chung CSS: vẫn hai bản, vẫn lệch |
| 16/12 | Một task, chạy theo chặng trên một nhánh | Một lần gộp, không nửa cũ nửa mới lâu dài trên main | Nhánh sống 3–4 tuần; phải dừng task giao diện khác | Không thêm | Chia nhiều task gộp dần: an toàn hơn nhưng chủ shop muốn một task |

## Kết quả (agent điền khi xong)

| Ca | Test | Kết quả |
|---|---|---|

Commit · CI · reviewer (OCR) · đã lên crm-thu chưa · chủ shop bấm thử: chưa / đạt / trả về (lý do).
