# Task 595 — Review bổ sung màn Khách + Khuyến mãi (sau 573)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (task chỉ chạm `console/src/screens/{khach,ma-giam-gia,web-campaigns,flash-sales}`; mã Go chỉ đọc để đối chiếu hợp đồng).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; màn gọi các operation customer, coupon, flash sale, web campaign như 573.
- Chỗ dùng trên màn hình: 4 thư mục màn trên; sửa theo phát hiện của reviewer (xem mục Reviewer). Kèm Task 570: nút Xóa/Đã xóa/Khôi phục khách đã có từ 573 (DeletedCustomers.tsx), review kiểm lại.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest 4 thư mục + errors.test.ts, tsc, eslint tệp sửa; ci-task một lần.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui/` và trang Bộ component; không viết thành phần mới trừ khi phát hiện bắt buộc.
- Dùng lại / viết mới vì: dùng lại hoàn toàn thành phần ui/ có sẵn.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x/6.x không áp dụng: task chỉ sửa mã console (màn hình), không đụng database, tiền phía server, hàng đợi hay khóa. Phần tiền ở màn: số đồng nguyên (6.10) do reviewer kiểm.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Khách: cột Nhận / hoàn (HV19), reset ô tìm khi qua Đã xóa, 409 ngưỡng tải bản mới | `cột Nhận / hoàn của danh sách`, `Danh sách khách: bổ sung sau review Task 595` (3 test) | `cd console && npx vitest run src/screens/khach` | 83 qua |
| Mã giảm giá: PATCH chỉ trường đổi, khóa Lưu/Tắt khi ghi, khóa Tạo đợt khi đang sinh, trạng thái tải, Bỏ lọc xóa ô tìm | `changedTerms…`, `lưu chỉ gửi trường đã đổi`, `đang lưu thì nút Tắt mã bị khóa`, `đang tải mã`, `Bỏ mọi bộ lọc xóa luôn chữ` | `npx vitest run src/screens/ma-giam-gia` | 61 qua |
| Chiến dịch: PageState cho đọc lỗi/404, toast, hộp dùng bản mới sau 409 | `lỗi đọc chiến dịch (500)`, `409 version_conflict trong hộp… bấm lại gửi revision mới`, `chép liên kết` | `npx vitest run src/screens/web-campaigns` | 53 qua |
| Flash sale: parseMoney chặt, version lúc mở hộp, lỗi nền không mất hộp, số live cũ có báo | `dấu chấm chỉ là ngăn nghìn…`, `số trực tiếp tải lại lỗi`, `đọc lại đợt lỗi nền` | `npx vitest run src/screens/flash-sales` | 72 qua |
| Cổng tĩnh + gói phụ thuộc ở bể | ci-task (từ xa) | lệnh ci-task | CI-TASK XANH, github run 46277312378 |
| Tổng + kiểu + lint | cả 4 thư mục + errors.test.ts | `npx vitest run <4 thư mục> src/app/errors.test.ts`; `npx tsc --noEmit`; `npx eslint <4 thư mục>` | 286 qua; tsc, eslint sạch |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-595-1: sửa mọi phát hiện về tính đúng (mất dữ liệu, ghi đè, trạng thái sai, tiền) và một chỗ khớp mockup rẻ, dữ liệu sẵn có (cột Nhận / hoàn của Khách). Không làm lại hàng loạt thành phần viết tay (Field, select, checkbox, savebar của Mã giảm giá, Chiến dịch, Flash) và các chỗ lệch mockup lớn (nhãn lọc mặc định "Đang chạy", cột "Còn", thanh tiến độ, menu ⋯, cột Nhãn của Khách): cần mockup chốt riêng và nhiều thành phần mới trong ui/; ghi ở "Việc phát hiện thêm". Vì sao: an toàn, dễ đảo ngược, trong phạm vi review. Khác: làm hết trong task này (rủi ro lớn, đêm không có chủ shop).
- QĐ-595-2: Task 570 (Xóa/Đã xóa/Khôi phục khách) đã có đủ từ 573 (DeletedCustomers.tsx, nút Xóa ở hồ sơ, Khôi phục) nên không làm thêm; reviewer đối chiếu API/quyền/lỗi đều khớp.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Chuyển nốt thành phần viết tay sang ui/ (QĐ-595-1): Mã giảm giá `CouponForm` (Field, TextField, toggle, check, box-err, `.bar` tiến độ), Chiến dịch `CampaignEditor` (Field, select, check, savebar, hộp 409 → useConflict, `useUnsavedGuard` khi Hủy), Flash (page-h, kpis, input, radio, nhãn lọc); `Pick` xuất từ CampaignList cho birthday-gifts.
- Lệch mockup mục 8 "Khuyến mãi" cần chốt: nhãn lọc mặc định "Đang chạy" (hiện "Tất cả"), cột "Còn…", "87 / 200 lượt · sắp hết", thanh tiến độ ở Chiến dịch/Flash, menu ⋯ mỗi dòng; mục 7 Khách: cột Nhãn.
- CSS chết ở `web-campaigns.css` (`.cp`, `.c-act`, `.wc-dlg`); `navigator.clipboard` không có trên trang không an toàn (ném lỗi đồng bộ); `MoreBar` ở ma-giam-gia chỉ còn màn khác dùng.
- Khách: Khôi phục trong Đã xóa không đưa liên kết `ownerId` khi `identity_taken`; `useCustomerCounts` lỗi chỉ thiếu số, không báo.
- Flash: `VariantSearch` không có trạng thái đang tìm / không kết quả; `FlashSaleList` lỗi 403 hiện câu "Kiểm tra mạng".
- Coupon: `now` chốt một lần lúc mở trang; hộp Tạo mã / Tạo đợt không truyền `dirty`.

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11, vòng cuối trên phần đã stage). Không có phát hiện phải sửa. Ghi chú không chặn: chưa có test riêng cho Khôi phục khóa theo dòng, khóa Tạo đợt, lỗi tải thêm của Chiến dịch, SaleFormDialog chụp version, hộp Thêm suất dùng món mới (mã đúng).

Bốn lượt review ĐỌC HẾT từng tệp (theo Luật review màn 29/11), mỗi thư mục một lượt, trước khi sửa:
- khach: CustomerList, DeletedCustomers, customerData, customerRules, route, SegmentSettingsDialog, khach.css, CustomerProfile, CreateCustomerDialog, ExportCustomersButton, ImportDialog, MergeView, MergeHistory, NotesPanel, TagsEditor, TagRuleEditor, khachTestkit (đọc hết); CustomerList.test (1–330), CustomerProfile.test (337–491); các test còn lại chỉ grep skip/only.
- ma-giam-gia: CouponList, CouponDetail, CouponForm, BatchForm, couponRules, couponData, MoreBar, route, ma-giam-gia.css, 5 tệp test + testkit (đọc hết).
- web-campaigns: CampaignList, CampaignEditor, CampaignDialogs, campaignData, campaignRules, route, web-campaigns.css, campaignTestkit, 4 tệp test (đọc hết).
- flash-sales: FlashSaleLive, FlashSaleList, FlashSaleEditor, FlashDialogs, RetryBox, flash-sales.css, flashData, flashRules, route, flashTestkit, 4 tệp test (đọc hết).
Đã đối chiếu mockup man-chinh.html mục 7, 8 (bo-component.html chỉ đếm tên thành phần). Vòng cuối: đọc đầy đủ phần mã đổi và manage.go phía máy chủ.
