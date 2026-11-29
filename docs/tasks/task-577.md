# Task 577 — K1 menu và khung trang (rà UI 29/11 vòng 2)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console, không đụng Go).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; chỉ dùng lại `listOrders`, `listCustomers`, `listProducts` (tham số `q`) cho ô tìm ⌘K.
- Chỗ dùng trên màn hình: `src/shell/Layout.tsx` (khung, dùng ở `App.tsx`), `src/shell/NavCount.tsx` (dùng bởi 4 route.tsx qua `src/shared`; chữ ký `NavCount` giữ nguyên), `src/app/router.tsx` (trang chủ, `/cai-dat`), thêm `src/app/menu.ts`, `src/shell/SearchPalette.tsx`, `src/shell/SettingsHub.tsx`, `src/shell/icons.tsx`; CSS `src/styles.css`. Không sửa route.tsx của màn nào: menu gom theo `group` và đường dẫn có sẵn.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/app/menu.test.ts`, `src/shell/*.test.tsx`, `src/app/screens.test.tsx`, `src/app/router*.test`; `npx tsc --noEmit`; `npx eslint` các tệp sửa. Không Playwright.

## Tái dùng

- Đã kiểm: `console/src/ui/` (Dialog, SearchField, OfflineBanner, useOnline, Button), `NavCount`, `navSections/isCurrent/canSee` ở `app/nav.ts`, `useDebounced`.
- Dùng lại: Dialog + SearchField cho ⌘K, OfflineBanner cho khung, `canSee`/`isCurrent` cho quyền và mục sáng, NavCount hiện có làm nguồn số. Viết mới: `app/menu.ts` (gom 52 mục thành 12 mục theo mockup), vì `navSections` theo nhóm cũ không biểu diễn được mục mở xuống, tên mục và nhóm mới.

## Soát thiết kế

5.x/6.x: không áp dụng (không database, tiền, hàng đợi, khóa; chỉ giao diện). Quyền: menu, ⌘K và nút + Lên đơn chỉ hiện khi `canSee` đúng quyền của màn đích; ⌘K chỉ gọi API tìm đơn/khách/mẫu khi người dùng có quyền xem màn tương ứng; API vẫn kiểm quyền thật. Lỗi tải ⌘K hiện trạng thái lỗi riêng, không vẽ như "không có kết quả".

## Quyết định thay chủ shop

- QĐ-577-1: giữ nguyên `group`/`path` trong 35 tệp route.tsx; `app/menu.ts` ánh xạ nhóm cũ → 12 mục mới (Hộp chat→Hộp chat; Đơn hàng→Đơn hàng; Vận chuyển→Giao hàng; Tiền→Tiền COD; Live tách khỏi Hộp chat). Vì sao: sửa 35 tệp rủi ro, dễ đảo ngược khi chỉ đổi một bảng. Khác: sửa từng route.tsx.
- QĐ-577-2: Cài đặt (HV8) = mọi màn đường `/settings/*`, `/cai-dat/*`, `/website/khoa-dich-vu` và nhóm Hệ thống, Quản trị; giữ nguyên URL từng màn, thêm trang `/cai-dat` (thẻ liên kết) và mục lục bên trái bọc quanh mọi màn cài đặt. Khác: gộp nội dung vào một trang (sẽ phải viết lại 12 màn).
- QĐ-577-3: ⌘K tìm: tên màn trong menu + đơn (`q` theo mã đơn, 4 số cuối SĐT), khách, mẫu (mã/tên) bằng API sẵn có, tối đa 5 dòng mỗi loại (gõ xong ngừng 300 ms hay Enter thì tìm; bấm dòng để nhảy tới). Khác: API tìm riêng (ngoài phạm vi, không có trong bảng K1).
- QĐ-577-4: số cạnh mục cha = tổng số của các `badge` mục con (NavCount báo số lên khung qua context); Hộp chat chưa có số đếm (chưa có API đếm chưa đọc) nên chưa hiện số đỏ.
- QĐ-577-5: Tổng quan (HV13) = màn `/bao-cao/tong-quan` có sẵn; trang chủ chuyển tới đó nếu người dùng thấy nó, không thì tới mục đầu tiên. Màn "chỉ khối Việc cần làm cho người không có quyền doanh số" thuộc nội dung màn Tổng quan, không thuộc khung: để task màn đó.
- QĐ-577-6: thanh dưới điện thoại (HV11) = Tổng quan, Chat, Đơn, Giao, Thêm; mục người dùng không có quyền thì ẩn, "Thêm" luôn có.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 12 mục chia 4 khu, đổi tên Giao hàng, Tiền COD, Lên đơn không có trên menu (HV7, HV10) | menu.test.ts: "bốn khu theo mockup", "đổi tên theo mockup", "HV10: Lên đơn không có trên menu" | `npx vitest run src/shell src/app ...` | 156 + ô tìm 7 test qua |
| Mục mở xuống, chỉ mục đang đứng mở sẵn (HV7) | Layout.test.tsx "mục mở xuống (HV7)" | như trên | qua |
| Cài đặt gom, mục lục bên trái (HV8) | menu.test.ts "HV8", Layout.test.tsx "Cài đặt gom một chỗ (HV8)" | như trên | qua |
| ⌘K tìm đơn, khách, mẫu theo quyền, lỗi riêng (HV9) | SearchPalette.test.tsx (7 test), Layout.test.tsx "ô tìm mọi thứ (HV9)" | như trên | qua |
| Nút + Lên đơn thanh trên theo quyền (HV10) | Layout.test.tsx "nút + Lên đơn (HV10)" | như trên | qua |
| Thanh 4 mục dưới đáy (HV11) | Layout.test.tsx "thanh 4 mục dưới đáy điện thoại (HV11)" | như trên | qua |
| Tổng quan là trang mở đầu (HV13) | menu.test.ts "homePath", Layout.test.tsx "Tổng quan là trang mở đầu" | như trên | qua |
| Số đếm cha = tổng con, quá hạn đỏ | Layout.test.tsx "số đếm cạnh tên mục cha…", "mục cha có nhiều màn con…" | như trên | qua |
| OfflineBanner trong khung (Task 562) | Layout.test.tsx "băng mất mạng" | như trên | qua |
| Kiểu, lint | tsc, eslint | `npx tsc --noEmit`; `npx eslint src/shell src/app` | không lỗi |

## Test bị xóa hoặc tắt

Không xóa, không tắt. Một số test trong `Layout.test.tsx` và một assertion trong `screens.test.tsx` được viết lại vì menu đổi cấu trúc (nhóm cũ → 12 mục, tên "Kho" thay "Màn thử"); mỗi test có test thay thế tương đương cho cấu trúc mới.

## Khác kế hoạch

Task không có trong tệp PLAN (K1 của bảng rà UI 29/11). Chưa làm: số đỏ chưa đọc ở Hộp chat (chưa có API đếm), nội dung màn Tổng quan cho người không có quyền doanh số (task màn), thẻ thay bảng trên điện thoại (từng màn). E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, bản đã gộp main). Không có phát hiện phải sửa. Ghi chú đã xử lý: mục "Test bị xóa hoặc tắt" bổ sung dòng test viết lại.
