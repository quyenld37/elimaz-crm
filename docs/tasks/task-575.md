# Task 575 — M7 Cài đặt, Website, Hệ thống, Quản trị sang ui/ (cuối)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console TypeScript).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: 33 tệp màn của Cài đặt (cai-dat-don, carriers, router.tsx, shared/ActCell.tsx), Website (web-banners, web-carriers, web-intake, web-looks), Hệ thống (audit, errors, health, imports, lost-files, service-keys), Quản trị (roles, staff). ActCell dùng chung ở nhiều màn khác: giữ props.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: eslint (bỏ 33 tệp khỏi eslint-legacy-ui.json → đỏ trước, xanh sau), vitest các thư mục màn đổi và màn dùng ActCell, tsc. Không Playwright (chủ shop 28/11).

## Tái dùng

- Đã kiểm: console/src/ui/index.ts (Button, DataTable, Dialog, FormDialog, PageState, Select, Switch…), mẫu màn cod/, reports/, payments/.
- Dùng lại toàn bộ thành phần ui/; chỉ thêm thành phần mới vào ui/ nếu thiếu (ghi ở Khác kế hoạch).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng: chỉ đổi giao diện console, không đổi database, tiền, quyền, hàng đợi hay hợp đồng API; hành vi giữ nguyên.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 33 tệp màn Cài đặt/Website/Hệ thống/Quản trị không còn `<dialog>`, `<table>`, lớp `btn` viết tay | eslint (rule no-restricted-syntax; đỏ 123 lỗi sau khi gỡ khỏi danh sách, xanh sau chuyển) | `cd console && npx eslint .` | không lỗi |
| Hành vi giữ nguyên | vitest các thư mục màn đổi + màn dùng Dialog đã chuyển | `npx vitest run src/screens/{inventory,live,payments,returns,warehouse,carriers,roles,staff,imports,service-keys,audit,errors,health,lost-files,web-*,cai-dat-don} src/app src/shared` | 81 tệp, 761 test qua (sau sửa LabelBatchDialog closeButton={false}) |
| Kiểu | tsc | `npx tsc --noEmit` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- `Dialog` viết tay của staffData bị xóa; 8 tệp màn nhóm khác (inventory/DocumentEdit, inventory/opening/OpeningStocktakePage, live/SessionPicker, payments/RecordPaymentDialog, payments/RefundDialogs, returns/CorrectionDialog, returns/PartialDeliveryDialog, warehouse/LabelBatchDialog) chỉ đổi import sang `Dialog` của ui/ (thêm `open`), phần còn lại của các tệp đó vẫn thuộc danh sách ngoại lệ.
- Dialog của ui/ mặc định có ✕ và đóng khi bấm nền/Esc; hộp khóa dịch vụ hiện một lần (SecretDialog) đặt closeButton={false} + dirty để chỉ nút "Tôi đã chép, đóng" đóng được (reviewer lượt 1). Hộp có ô nhập (tạo khóa, thêm tài khoản hãng, thay khóa) nay có ✕ và đóng được bằng bấm nền: chấp nhận, ghi để M-sau cân nhắc `dirty`.
- Hộp "Thêm nhân viên" từ tấm trượt phải thành hộp giữa màn (FormDialog); nút Thêm khóa khi thiếu email/tên.

## Quyết định thay chủ shop

- QĐ-575-a: Phạm vi theo tên task = 4 nhóm (Cài đặt, Website, Hệ thống, Quản trị). 34 tệp của nhóm khác (inventory, products, live, birthday-gifts, feedback, returns, warehouse, payments) chưa được M1–M6 chuyển nên GIỮ trong console/eslint-legacy-ui.json; không làm hộ vì ngoài phạm vi, mỗi nhóm đó cần task riêng. Phương án khác: chuyển hết 67 tệp trong một task (quá lớn để review). Danh sách chỉ giảm.

## Việc phát hiện thêm

- 34 tệp của nhóm khác còn trong console/eslint-legacy-ui.json (inventory, products, live, birthday-gifts, feedback, returns, warehouse, payments): cần task chuyển riêng rồi mới bỏ hẳn danh sách (HV27).
- e2e/imports.spec.ts (hai selector `.etbl`) và e2e/errors.spec.ts (`table.tbl`) đã đổi sang `table.ui-dt` (reviewer lượt 1 phát hiện); e2e/staff.spec.ts, e2e/roles.spec.ts: viết sẵn, chưa chạy (selector dialog/tbody còn khớp theo đọc; hộp Thêm nhân viên đổi từ drawer sang hộp giữa). Điều phối chạy Playwright sau M7.

## Reviewer

Kết luận: ĐẠT (lượt 2). Lượt 1 CẦN SỬA hai điểm (SecretDialog đóng được bằng bấm nền/✕; selector e2e `.etbl`, `table.tbl` chết) — đã sửa.
Tệp reviewer đã đọc đủ nội dung (lượt 1): ui/Dialog, FormDialog, Button; ServiceKeys, StaffList, RoleEdit, CarrierAccountForm, CarrierAccountsPage, CarrierAccountDetail, CredentialsDialog, LocationsPanel, AuditLog, BannerImage; đọc một phần: DataTable, SaveBar, DocumentEdit, OpeningStocktakePage, carrierRules, WebIntake.test. Các tệp màn còn lại đọc qua diff đối chiếu mã cũ. Lượt 2: đọc đủ ServiceKeys.tsx, imports.spec, errors.spec; grep e2e không còn lớp cũ.

## Review bổ sung đọc đủ tệp màn (30/11)

3 lượt reviewer đọc TOÀN TỆP (không chỉ diff), tệp đã đọc đủ:
- Nhóm A: app/router.tsx, cai-dat-don/OrderSettings, TrafficSources, carriers/FulfillmentSettingsPage, PickupPanel, carrierRules, errors/ErrorsPage, health/HealthPage, imports/ImportErrors, ImportPage, live/SessionPicker, lost-files/LostFilesPage.
- Nhóm B: inventory/DocumentEdit, inventory/opening/OpeningStocktakePage, payments/RecordPaymentDialog, RefundDialogs, returns/CorrectionDialog, PartialDeliveryDialog, warehouse/LabelBatchDialog, roles/RoleList, staff/StaffGrants, staffData, shared/ActCell.
- Nhóm C: web-banners/BannerEditor, BannerForm, ProductPicker, listEditor, web-carriers/WebCarriers, web-intake/WebIntake, web-looks/LookEditor, LookForm, LookList.

Phát hiện thật (đã sửa, commit "fix(console): review bổ sung Task 575"):
1. Hộp có ô nhập đóng bằng bấm nền/Esc làm mất chữ và không khóa khi đang ghi (ui/Dialog chỉ khóa khi busy/dirty): RecordPaymentDialog, PayRefundDialog, WaiveRefundDialog, CorrectionDialog, PartialDeliveryDialog, WebIntake ChangeDialog, SessionPicker AddSessionDialog → thêm `busy` + `dirty`; "Hủy" của SessionPicker khóa khi đang ghi.
2. Hộp xác nhận không khóa khi đang chạy: ImportPage "Áp dụng tệp nhập?", OpeningStocktakePage (đăng, hủy phiên) → thêm `busy`.
3. ui/Button nhánh `to`/`href` làm rơi `aria-label` (RoleList mất tên "Sửa <vai trò>") → truyền qua; thêm test Button.test.tsx.
Không thấy: mất chữ/nút/quyền/trạng thái tải-lỗi-rỗng-403, mất kiểu đỏ ở hộp nguy hiểm.
Chưa làm (ghi nhận, nhẹ): PartialDeliveryDialog hẹp hơn bản cũ (440px) — cần nhìn thật ở 1512/390 khi chủ shop xem màn.
Bằng chứng: tsc sạch; eslint các tệp sửa sạch; vitest 43 tệp / 423 test qua + Button.test (10) qua.
Reviewer (diff đã stage của lượt sửa): ĐẠT. Không hộp nào kẹt (dirty chỉ chặn Esc/bấm nền, ✕ và nút Đóng vẫn đóng); busy khớp trạng thái ghi. CI-TASK XANH (github, run 46326423677).
