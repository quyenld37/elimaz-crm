# Task 640 — UI ux-2911 UI-KH: nhóm Khách K1–K14

Kế hoạch: đề bài `trien-khai-ui-2911.md` mục UI-KH; mockup `nhom-khach.html` (nhánh `mockup/ux-2911-30-11`). Loại việc (quy trình mục 3): A. Chỉ đổi console (màn `khach/*`, `feedback/*`); nhánh gốc `ui-2911`, miễn điều kiện M1–M5 như ghi chú điều phối.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không áp dụng, không đổi Go. Ký hiệu TS xuất ra ngoài đổi: `CustomerTimeline` thêm prop `composer` (chỉ `CustomerProfile` dùng); `NotesPanel` bỏ khung thẻ (chỉ `CustomerProfile` dùng); `ExportCustomersButton` thành `ExportCustomersDialog` + hàm `useCanExportCustomers` (chỉ `CustomerList` dùng); `TagsDialog` đổi nội bộ (chỉ `CustomerList` dùng); `FeedbackPanel` giữ tên, chuyển vào Drawer (chỉ `FeedbackList`).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; dùng lại `listCustomers`, `getCustomer`, `addCustomerIdentity`, `removeCustomerIdentity`, `createCustomer` (có `birthday`), `listFeedback`, `countFeedback`, `updateFeedback`...
- Chỗ dùng trên màn hình: `/khach`, `/khach/:id`, `/khach/:id/gop`, `/khach/gop-y`; khối Góp ý trong hồ sơ khách.
- Câu sqlc, bảng, pha migration: không áp dụng.
- Test sẽ chạy: vitest các tệp `screens/khach/*.test.*`, `screens/feedback/*.test.*`; `npx tsc --noEmit`; eslint các tệp đổi; ci-task một lần.

## Tái dùng

- Đã kiểm: `console/src/ui/index.ts` (ActionMenu, Drawer, Avatar, Tabs, RemovableChip, StatTiles, Notice, toast có Hoàn tác, FormDialog, DataTable `more.total`), `docs/danh-muc-dung-chung.md` (chỉ Go, không có phần console).
- Dùng lại toàn bộ thành phần `ui/` ở trên. Viết mới chỉ CSS nhỏ trong `khach.css` (thanh nhận/hoàn, liên kết kéo giãn phủ cả dòng, bố cục thẻ điện thoại) vì `ui/` chưa có `onRowClick` và thanh tỷ lệ (ghi "Việc phát hiện thêm").

## Soát thiết kế

Chỉ đổi giao diện console; không đổi API, tiền, quyền máy chủ, hàng đợi, database.
- 5.x / 6.x: không áp dụng: không có mã Go, không có migration, không có khóa, không có tiến trình nền.
- Quyền (màn chỉ vẽ cái máy chủ làm): giữ nguyên điều kiện quyền hiện có (`customer.write`, `customer.merge`, `customer.tags.manage`, `order.settings.manage`, `customer.import`+`files.upload`, xuất theo `useReportAccess`, `customer.feedback.manage`); menu "Công cụ" và "⋯" ẩn khi không mục nào hiện.
- Ghi (PATCH/POST): giữ `useWriteAction` (một khóa cho một lần bấm), sửa chỉ gửi trường đổi, 409 giữ đang gõ.
- Hoàn tác (K7, K9): chỉ gọi lại API có sẵn (thêm lại danh tính, khôi phục khách), lỗi hiện toast.

## Quyết định thay chủ shop

- QĐ-640-1 (K6): nút "Lên đơn cho khách này" dẫn tới `/don/moi?khach=<mã hồ sơ gốc>`; KHÔNG sửa `screens/len-don` (thuộc UI-DON, tránh đụng tệp). Việc đọc tham số `khach` ở Lên đơn ghi vào "Việc phát hiện thêm" cho UI-DON. Phương án khác: tự sửa OrderPage (bị bỏ vì chia tệp).
- QĐ-640-2 (K3): dòng bảng bấm được bằng liên kết kéo giãn phủ cả dòng (CSS) vì `ui/DataTable` chưa có `onRowClick` và `ui/` chỉ T0 sửa. Phương án khác: tự thêm vào DataTable (cấm).
- QĐ-640-3 (K14): điện thoại chia thẻ Hoạt động/Liên hệ/Nhãn/Góp ý bằng `Tabs` hiện chỉ dưới 760px (CSS), thanh Sửa + Lên đơn dính đáy bằng CSS.
- QĐ-640-4: thanh nhận/hoàn là CSS riêng (`Progress` của ui/ ghi "x / y đơn", không hợp).
- QĐ-640-5: số "Đã xóa · n" lấy từ danh sách đã xóa (một lần gọi, tối đa như API trả).
- QĐ-640-6: bỏ qua mục ★ cần máy chủ (số hồ sơ gộp trên dòng, xóa nhãn, chọn từng trường khi gộp, sắp xếp, nhãn tay trên danh sách) và hai câu "chưa chắc" (sửa/xóa địa chỉ, Không liên hệ), theo luật chung.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| K1–K3 danh sách, công cụ, xuất, đã xóa, dòng bấm được | `khach640.test.tsx`, `CustomerList.test.tsx` | `npx vitest run src/screens/khach src/screens/feedback` | 13 file, 128 test qua |
| K4–K9, K14 hồ sơ, nhãn, hoàn tác | `khach640.test.tsx`, `CustomerProfile.test.tsx`, `TagRuleEditor.test.tsx` | cùng lệnh | qua |
| K10–K11 gộp khách | `khach640.test.tsx` | cùng lệnh | qua |
| K12–K13 góp ý (tab, drawer) | `feedback640.test.tsx`, `FeedbackList.test.tsx` | cùng lệnh | qua |
| Kiểu và lint | — | `npx tsc --noEmit`; `npx eslint src/screens/khach src/screens/feedback` | không lỗi |

- QĐ-640-7: khối "Sau khi gộp" (MergeView) theo mô hình nhóm hồ sơ của `customer/merge.go` (gộp = đổi root_id, không xóa hồ sơ; tên/mã/ngày sinh đọc từ gốc), lời đúng mockup.
- Sửa sau review lần 1: lớp phủ liên kết dòng chỉ áp cho `.k-cus` (không cho Góp ý); liên kết hồ sơ trong Góp ý có z-index trên lớp phủ của dòng.

## Test bị xóa hoặc tắt

(không có; chỉ chỉnh test cũ cho khớp UI mới của mockup)

E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- UI-DON: `OrderPage` đọc `?khach=<id>` để chọn sẵn khách (K6).
- T0: `DataTable` thiếu `onRowClick` (đang dùng liên kết kéo giãn); thiếu thanh tỷ lệ nhận/hoàn.

## Reviewer

Kết luận: ĐẠT (vòng 2). Vòng 1 CẦN SỬA: lớp phủ liên kết dòng của khach.css áp nhầm lên Góp ý (K12); đã sửa (`.k-cus .cell-a::after`, `.fb-who .cell-a` z-index 1). Reviewer đã đọc: khach/{CustomerList,CustomerProfile,DeletedCustomers,ExportCustomersDialog,MergeView,NotesPanel,TagRuleEditor,CreateCustomerDialog}.tsx, customerData.ts, feedback/{FeedbackList.tsx,feedback.css,feedback640.test.tsx}, khach.css, feedback.css, khach640.test.tsx (dòng 60–185); khachTestkit và test cũ qua diff. Lưu ý: hành vi bấm của lớp phủ (jsdom không có hình học) chỉ kiểm bằng mắt, không có test tự động.
