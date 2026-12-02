# Task 643 — UI ux-2911 UI-HT: Hệ thống + khung H1–H24

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có — task chỉ đổi `console/src` (TypeScript), không chạm Go.
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi `openapi.yaml`. Chỉ dùng API đã có: getPlatformHealth, listJobs, abandonJob, retryJob, listStaff, listRoles(ToManage), listPermissions, lockStaff/unlockStaff, replaceStaffGrants, listAuditLogs (lọc entityType), listAuditActors, listWarehouses, listChannelAccounts, getMe.
- Chỗ dùng trên màn hình (tệp console đổi): shell/{Layout,SettingsHub,SearchPalette,Banner}.tsx + tệp mới shell/{settingsGroups.ts,useAccount.ts,useSystemAttention.ts}; screens/health/HealthPage.tsx(+healthRules.ts); screens/errors/ErrorsPage.tsx; screens/jobs/JobsPage.tsx; screens/lost-files/LostFilesPage.tsx; screens/staff/{StaffList,StaffGrants,staffData,staffRules}; screens/roles/{RoleList,RoleEdit,roleRules}; screens/audit/{AuditLog,auditRules}; styles shell. Màn bo-component: không đổi nội dung (chỉ xuống đáy mục lục).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp *.test.tsx của tệp đổi (Layout, SearchPalette, Banner, SettingsHub, health, errors, jobs, lost-files, staff, roles, audit, menu) + `tsc --noEmit` + `eslint` tệp đổi; ci-task một lần ở GitHub.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui/index.ts` (ActionMenu, DataTable, Tabs/Segmented, SaveBar, useUnsavedGuard, Dialog/FormDialog, confirm/ask, toast có Hoàn tác, PageState, Notice, StatusChip, Avatar, SearchField, Select, Checkbox, EmptyState). docs/danh-muc-dung-chung.md là danh mục Go, không liên quan.
- Dùng lại / viết mới vì: dùng lại toàn bộ thành phần `ui/` ở trên. Viết mới chỉ phần logic của riêng màn (nhóm mục lục Cài đặt, gộp cảnh báo cùng tên, nhãn tiếng Việt cho cảnh báo, hàm chọn/bỏ cả nhóm quyền, tên kho/Page). Thành phần thiếu ở `ui/` (không tự chế): xem "Việc phát hiện thêm".

## Soát thiết kế

5.1–5.12 và 6.1–6.13: không áp dụng — task chỉ đổi giao diện console (React), không đổi database, tiền, hàng đợi, khóa, API, quyền ở máy chủ. Điểm cần chú ý ở phía màn: (1) mọi thao tác ghi vẫn đi qua `useWriteAction` (khóa chống trùng, gửi lại cùng khóa) như cũ — Bỏ việc nền (H9) dùng đúng cách đó; (2) quyền: màn chỉ ẩn/hiện, máy chủ vẫn kiểm; Sức khỏe chỉ gọi khi có platform.health.read; (3) không đưa SĐT, email khách vào log (chỉ chép mã lỗi đã che sẵn).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| H1–H4 ⌘K có chọn bằng phím, nhóm; Cài đặt chia 5 nhóm, mục lục, Bộ component ở đáy | SearchPalette.test.tsx, settings.test.tsx, Layout.test.tsx (HV8) | `cd console && npx vitest run src/shell` | 3 tệp qua |
| H5–H8 Banner, góc tài khoản, đếm cảnh báo hệ thống | Banner.test.tsx, Layout.test.tsx | như trên | qua |
| H9 Bỏ việc (POST abandon có Idempotency-Key, hộp xác nhận), H10 số trên thẻ chỉ khi có platform.health.read | JobsPage.test.tsx (nhóm "số trên thẻ (H10) và bỏ việc (H9)", 3 test) | `npx vitest run src/screens/jobs` | 18 qua |
| H7 gộp cảnh báo, H8 chép lỗi, H11 thẻ nhân viên, H16–H17 tìm/chọn cả nhóm quyền, H19 loại mục | healthRules/errorsRules/staffRules/roleRules/auditRules test (khối mới ở cuối mỗi tệp) | vitest 5 tệp | 56 qua |
| H6, H12–H15, H18, H20–H23 (giao diện: ?trang-thai=, ActionMenu Khóa, toast Hoàn tác, PermPicker, hàng bấm được, Dialog không lưu trữ, Drawer, Xóa lọc) | CHƯA có test thành phần riêng; chỉ qua tsc + eslint + các test màn cũ còn xanh | — | ghi rõ: chưa kiểm bằng test hành vi |
| Kiểu và lint | — | `npx tsc --noEmit`; `npx eslint <tệp đổi>` | không lỗi |
| Sau `git merge ui-2911` (giữ phần ẩn "+ Lên đơn" của Task 621; bổ sung: shell/App.tsx, app/router.tsx, styles.css, screens/roles/PermPicker.tsx; screens/lost-files, staff/StaffGrants, staffData, jobsRules.ts không đổi) | Layout.test.tsx + shell + health/audit/staff/roles | vitest như trên, tsc | 15 tệp / 132 test qua |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

- QĐ-643-a: chỉ dùng API đã có, không đổi openapi (đếm cảnh báo lấy từ getPlatformHealth, chỉ gọi khi có platform.health.read). Vì: an toàn, dễ đảo ngược. Khác: thêm endpoint đếm riêng (để task máy chủ).
- QĐ-643-b: hộp xác nhận Chạy lại/Bỏ việc đổi từ confirm (alertdialog) sang FormDialog (dialog) để hiện lỗi ngay trong hộp; sửa test theo.
- QĐ-643-d: màn Việc nền lấy quyền từ useGrants (khóa /me chung) để chỉ gọi Sức khỏe khi có platform.health.read (reviewer vòng 1 bắt lỗi 403).
- QĐ-643-c: màn bo-component không đổi nội dung, chỉ xuống đáy mục lục.

## E2E viết sẵn, chưa chạy

(không có — chủ shop 28/11: không Playwright)

## Tệp reviewer đã đọc

Vòng 2 đã đọc: screens/jobs/{JobsPage.tsx,JobsPage.test.tsx}, shipping/useShipment.ts (useGrants), các test rules mới. Vòng 1 đã đọc toàn bộ shell/{Layout,SettingsHub,SearchPalette,Banner,App}, settingsGroups, useAccount, useSystemAttention, app/router, và các màn health, errors, jobs, staff, roles (PermPicker, RoleEdit, RoleList), audit.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (vòng 1 CẦN SỬA: Việc nền gọi Sức khỏe không kiểm quyền + bảng bằng chứng nêu test không có; đã sửa, vòng 2 ĐẠT).
