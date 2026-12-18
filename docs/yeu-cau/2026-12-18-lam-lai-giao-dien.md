# Làm lại toàn bộ giao diện CRM (chủ shop 18/12/2026)

## Chủ shop đã chốt
- Kiểu dáng **mới hoàn toàn**, không lấy mẫu cũ (ux-1612, ux-ctv) làm chuẩn. Không cần theo website.
- Chỉ tập trung việc giao diện, dừng việc giao diện khác (Task 714 lô 2, 3 gộp vào đây).
- Luật, runbook, mockup giao diện cũ đã xóa (commit fec14b8e). Bản lưu ngoài git: `~/Documents/luu-tru-ui-crm-1812/`.
- **Code là bản gốc, không Figma**: mockup dựng bằng chính code (component shadcn, dữ liệu giả); chủ shop chỉ xem ảnh chụp rồi góp ý.
- Giữ: shadcn/ui qua CLI chính thức + Tailwind + Radix (luật chung 16/12); code nghiệp vụ, API không đổi.

## Vì sao 6 lần trước hỏng
1. Mockup vẽ riêng (HTML tay), code viết riêng → chuyển sang code lệch.
2. Chỉ chốt vài màn mẫu, phiên khác "làm theo" mỗi phiên một kiểu.
3. Làm nửa chừng: component mới trên bố cục cũ, CSS cũ không xóa.

## Quy trình 5 bước
1. **Chọn kiểu dáng** (ước 1–2 ngày): 3 hướng (Sổ cái · Cửa hàng ấm · Bàn làm việc) trên cùng 3 màn mẫu (danh sách Đơn, hồ sơ Khách, form Sản phẩm), dữ liệu giả khó (tên dài, trống, nhiều dòng, lỗi), ảnh 1512×767 và 390×844. Chủ shop chọn hoặc ghép.
2. **Chốt khung màn** (ước 3–4 ngày): 6 khung dùng chung (Danh sách · Xem nhanh · Trang chi tiết · Form thêm/sửa · Màn chia đôi · Cài đặt) + Tổng quan/báo cáo; mỗi khung có đang tải, trống, lỗi. Luật khi nào dùng hộp / ngăn bên / trang riêng; đổi hành vi so với hiện tại thì hỏi từng mục.
3. **Khóa** (ước 1–2 ngày): lint (màn chỉ ghép từ khung, cấm giá trị Tailwind tùy ý và màu ngoài theme, cấm nhập CSS cũ); test so ảnh Playwright trên GitHub, ảnh chuẩn chỉ cập nhật khi chủ shop OK; `impeccable detect` trong CI; luật mới viết ngắn từ chính khung code.
4. **Chuyển từng module** (ước 1,5–2 tuần): 14 menu lần lượt, mỗi module một trang ảnh mọi màn cho chủ shop duyệt; tối đa 2 phiên, mỗi phiên một module.
5. **Dọn và deploy** (ước 1 ngày): xóa CSS, component cũ (lint đỏ nếu còn), gộp một lần, deploy một lần.

## Nguồn tham khảo (research 18/12)
- Bố cục: satnaing/shadcn-admin (MIT, Vite + React 19 + Tailwind 4), sadmann7/tablecn (danh sách + lọc), shadcn blocks.
- Mẫu trang: Shopify App Home (Homepage, Index, Details, Settings), Stripe Apps (Drawer, FullPage, Settings), Primer.
- Màu trạng thái: Radix Colors. Font có tiếng Việt: Inter, Be Vietnam Pro, IBM Plex Sans, Geist, Manrope… (không dùng Figtree, DM Sans, Outfit, Sora — thiếu tiếng Việt).
- Không dùng coss ui / bản Base UI của shadcn (không phải Radix).
