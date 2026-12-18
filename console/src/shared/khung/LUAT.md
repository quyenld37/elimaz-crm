# Luật ghép màn từ khung (bước 3, Task 718)

Viết từ chính khung đã chốt (chủ shop 18/12, `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md`). Màn mẫu đích kiểu dáng:
`src/mau1812`; trang thử mọi mảnh và trạng thái: `khung-1812.html` (`src/khung1812`).

## Mảnh nào cho việc gì

| Việc                                        | Dùng                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------ |
| Vỏ app, menu                                | `AppShell`                                                                           |
| Đầu màn, bộ lọc, khối trong chi tiết        | `PageHeader`, `FilterBar`, `Section`                                                 |
| Danh sách                                   | `DataTable` (cột ghim, ẩn cột dưới bề ngang, thẻ trên điện thoại), `Pager` 25/50/100 |
| Danh sách + chi tiết một trang              | `ListDetail` (`?mo=`, ↑ ↓, Esc, hỏi khi còn thay đổi chưa lưu)                       |
| Chọn nhiều                                  | `BulkBar`: chỉ hiện việc làm được, ghi "k/n"                                         |
| Ô chữ                                       | `OneLine` (cắt "…" cố ý), tiền, số, mã, SĐT che, ảnh, nhãn +N từ `cells`             |
| Trạng thái                                  | `StatusBadge` + `ORDER_HUE`/`SHIPMENT_HUE`; không tự chọn màu                        |
| Đang tải, trống, lỗi, không quyền, đang lưu | `LoadingLines`, `EmptyBlock`, `ErrorBlock`, `ForbiddenBlock`, `Saving`               |
| Form ≤ 5 ô                                  | `FormDialog` (hỏi "Bỏ thay đổi chưa lưu?")                                           |
| Form dài                                    | ngăn phải của `ListDetail` + `FormBar` (Ctrl/⌘ S) + `ErrorSummary`                   |
| Xóa nhỏ                                     | `ConfirmPopover` cạnh nút                                                            |
| Xóa lớn, việc cần lý do, gõ xác nhận        | `ConfirmDialog`                                                                      |
| Sửa nhiều                                   | `BulkPreview` trước, `BulkResult` sau (xong · chưa làm được · chưa rõ kết quả)       |

Mảnh nhỏ (nút, ô nhập, menu, popup, tab…) lấy component shadcn ở `@/components/ui` (thêm bằng `npx shadcn add`).

## Không được

- Nhập bộ cũ `src/ui` hay CSS cũ (lint `crm/khong-dung-bo-cu`, `crm/khoa-khung`).
- Màu, cỡ chữ, góc bo ngoài theme `theme.css`; màu viết tay; thuộc tính `style` (lint `crm/khoa-khung`; lớp không có
  trong theme: `qa/lopKhung.test.ts`).
- Ở màn: giá trị Tailwind tùy ý (trừ khuôn lưới `grid-cols-[…]`), thẻ `button`/`input`/`select`/`textarea`/`table`/
  `dialog` viết tay, nhập Radix thẳng.
- Chữ cắt "…" không qua `OneLine` (máy dò vỡ báo `cat-chu-an`).
- Vá kiểu dáng ở màn khi khung thiếu: thêm vào khung, đổi màn mẫu trước nếu là kiểu dáng, rồi khung khớp mẫu (so-mau
  "Lệch: 0").

## Kiểm trên GitHub (workflow do-vo)

Thêm ca của màn vào `qa/khungCases.ts` (dữ liệu khó, mọi trạng thái). Máy dò vỡ soát 6 bề ngang; so ảnh với ảnh chuẩn
chủ shop đã OK (`qa/anh-chuan`); `impeccable detect` soát từng ca ở 1512.
