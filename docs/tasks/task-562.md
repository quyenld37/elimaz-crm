# Task 562 — C1 console/src/ui nền + PageState (rà UI 29/11 bản 2)

Kế hoạch: không có trong tệp PLAN; bảng task rà UI 29/11 bản 2, dòng C1. Mockup: `docs/mockups/ux-2911/bo-component.html` (vòng 3, chủ shop chốt bộ component + HV22–HV27). Loại việc (quy trình mục 3): A

Phiên trước làm theo đề cũ U4 (khuôn chung trong `shared` + sửa 6 màn). Phiên này chuyển khuôn vào `console/src/ui/` (PageState) và HOÀN LẠI mọi sửa ở màn (`git checkout` 8 tệp màn, `styles.css`, `shared/index.ts`; xóa `shared/LoadState*`, `cod/Paged.test.tsx`). Việc chuyển màn thuộc M1–M7.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console).
- Gói phụ thuộc ngược (go list), operation OpenAPI, oasdiff, câu sqlc, bảng, migration: không có.
- Ký hiệu console thêm mới: thư mục `console/src/ui/` (Button, IconButton, ActionMenu, StatusChip, Count, Avatar, ProductThumb, Money, Progress, InfoList, Notice, Banner, toast/ToastHost, PageState + LoadingState/EmptyState/ErrorState/ForbiddenState/NotFoundState/OfflineBanner/useOnline, STATUS_TONE/statusTone, ui.css); màn mới `src/screens/bo-component/` (route `/bo-component`, nhóm Quản trị, quyền `identity.users.manage` = chỉ vai trò owner); re-export ở `shared/index.ts` (Banner của ui đổi tên `TopBanner` vì `Banner` của khung đã có).
- Sửa tệp chung: `shell/App.tsx` (thêm `<ToastHost />`, 1 chỗ), `eslint.config.js` (khối `no-restricted-syntax`), `lint-guard.test.ts`, `docs/danh-muc-ghi-chu.yaml`, `docs/danh-muc-dung-chung.md` (sinh).
- Chỗ tham chiếu màn hiện có: 0 (không màn nào bị đổi; 173 tệp màn chưa chuyển nằm trong `eslint-legacy-ui.json`). `screens.test.tsx` ghim "Nhật ký thao tác" cuối nhóm Quản trị: Bộ component để order 25 (trước audit 30), test này vẫn qua.
- Test sẽ chạy: vitest `src/ui`, `src/screens/bo-component`, `src/lint-guard.test.ts`, `src/shell`, `src/app`, `src/shared`; tsc; eslint (ci-task chạy console-check).

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` mục console/src/shared: có `Banner` (băng khung realtime), `errorMessage`/`ApiError`, `.sr-only`; chưa có Button/chip/toast/PageState. Dùng lại `errorMessage`, `ApiError.requestId`, token `:root`. Viết mới vì chưa có.
- Lớp CSS mới có tiền tố `ui-` (không đụng `.btn`, `.box`, `.empty` cũ của từng màn; M7 xóa CSS cũ). Không màu, cỡ chữ, bo góc mới: chép nguyên token của mockup, vốn chép từ `styles.css`.
- Phần khuôn U4 (khung xương trễ 0,3 s, hộp lỗi Thử lại) lấy từ phiên trước, đổi tên và gộp vào PageState.

## Soát thiết kế

5.x, 6.x: không áp dụng (không database, tiền, quyền máy chủ, hàng đợi, API). Hành vi giao diện: nút Thử lại gọi `refetch` (đọc, lặp an toàn) và khóa khi `isFetching`; lỗi tải lại khi đã có dữ liệu cũ giữ dữ liệu và báo lỗi phía trên, không vẽ như rỗng (bẫy CLAUDE.md "màn lúc đang tải / 403"); `isError` loại trừ khung xương; 403 → ForbiddenState, 404 → NotFoundState. Quyền của trang Bộ component là `identity.users.manage` (chỉ owner theo docs/quyen.md); API không có gì để gọi nên không có dữ liệu nhạy cảm.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Nút: loading giữ chữ (giữ bề rộng), khóa, aria-busy; khóa kèm lý do + aria-describedby; `to` thành liên kết, khóa thì thành nút; IconButton có tên | `Button.test.tsx` (7 ca) | `npx vitest run src/ui` | qua |
| ActionMenu: mở/đóng, focus, ↑↓ đi vòng bỏ mục khóa, Escape trả focus, mục khóa nói lý do, bấm ngoài đóng | `ActionMenu.test.tsx` (4) | như trên | qua |
| Bảng trạng thái→tông: đủ 17 nhãn đơn, 9 vận đơn, mọi dòng thuộc 5 tông; kiểu Record theo máy chủ (thiếu dòng thì tsc đỏ) | `statusTone.test.ts` (4) | như trên + `npx tsc --noEmit` | qua |
| Hiển thị: Money (âm, nghìn, giá gốc), Count 99+, initials/Avatar, ProductThumb (trống/tải/mất), Progress (đỏ ≥90%, max=0, vượt max), InfoList "—" | `Display.test.tsx` | như trên | qua |
| Thông báo: Notice 4 tông (err = alert), Banner có nút | `Notice.test.tsx` | như trên | qua |
| toast: 5 s tự tắt, Hoàn tác 10 s, lỗi không tự tắt + Thử lại + ×, tối đa 3, hẹn giờ không tắt nhầm | `toast.test.tsx` (6) | như trên | qua |
| PageState: khung xương không hiện <0,3 s, hiện ≥0,3 s, biến mất khi xong, đúng số khối 3 kiểu; reduced-motion; EmptyState nút/liên kết; ErrorState mã lỗi, Thử lại, khóa khi đang thử; 403/404/mạng/lỗi; lỗi khi có dữ liệu cũ; mất mạng | `PageState.test.tsx` (20) | như trên | qua |
| Trang Bộ component: đủ 4 mục + mọi trạng thái bảng tông; route đúng quyền owner, order 25 | `ComponentGallery.test.tsx`, `route.test.tsx`, `src/app/screens.test.tsx` | `npx vitest run src/screens/bo-component src/app` | qua |
| Lint chặn `<dialog>`, `<table>`, lớp btn (chuỗi, mẫu chuỗi, điều kiện) ngoài src/ui; `ui-btn`, src/ui không bị chặn; danh sách ngoại lệ chỉ chứa tệp còn tồn tại và còn vi phạm | `lint-guard.test.ts` (4 ca mới) | `npx vitest run src/lint-guard.test.ts` | qua |
| Toàn bộ console không vỡ do rule mới | eslint cả `src` (trước khi lập danh sách: 173 tệp vi phạm → vào json; sau đó mọi tệp khác sạch) | `npx eslint src ...` | sạch |
| Cổng tĩnh đầy đủ (tsc, eslint, prettier, vitest cả console, vite build, jscpd, gitleaks, test-guard, catalog) | ci-task (từ xa) | lượt 1 đỏ vì prettier 9 tệp (đã `prettier --write`); lượt 2 `CI-TASK XANH` (run 46228054211 trên github). Sau review vòng 1 sửa thêm 2 lỗi nhỏ, tsc, eslint, prettier, vitest các tệp đổi qua lại trên máy | qua |
| Sửa theo reviewer vòng 1: dữ liệu rỗng + tải lại lỗi vẫn báo lỗi; ProductThumb đổi `src` bắt đầu lại trạng thái; regex danh sách ngoại lệ khớp `className="btn"` | `PageState.test.tsx` "dữ liệu cũ đang rỗng…", `Display.test.tsx` "ProductThumb đổi ảnh" | `npx vitest run src/ui src/lint-guard.test.ts` | 84 qua |
| Gom lại | 18 tệp test, 206 test | `npx vitest run src/ui src/screens/bo-component src/lint-guard.test.ts src/shell src/app src/shared` | 206 qua |

## Quyết định thay chủ shop

- QĐ-562-1: lớp CSS tiền tố `ui-` thay vì tên trần của mockup (`.btn`, `.chip`…), vì CSS cũ của 35 màn dùng cùng tên; đổi tên sau khi M7 xóa CSS cũ thì thêm việc. Phương án khác: ghi đè `.btn` cũ (làm vỡ mọi màn chưa chuyển).
- QĐ-562-2: trang "Bộ component" dùng quyền `identity.users.manage` (chỉ owner có) thay vì thêm khóa quyền mới, để không đổi `docs/quyen.md`, migration, seed. Đặt nhóm Quản trị, order 25 để "Nhật ký thao tác" vẫn đứng cuối (test M5 ghim).
- QĐ-562-3: danh sách ngoại lệ lint theo TỪNG TỆP (`console/eslint-legacy-ui.json`, 173 tệp, gồm cả testkit dùng `<table>`), có test bắt tệp đã sạch mà còn nằm trong danh sách, để danh sách chỉ giảm. Phương án khác: miễn cả thư mục `src/screens/**` (không giảm được, tệp mới vi phạm cũng lọt).
- QĐ-562-4: lint bắt lớp `btn` bằng regex trong selector `className` (chuỗi, mẫu chuỗi, điều kiện); không bắt được lớp lấy từ biến (hạn chế đã biết, 173 tệp cũ cũng chưa dùng cách đó để lách).
- QĐ-562-5: `Banner` của ui xuất ở `shared` là `TopBanner` (tránh trùng `Banner` realtime của khung). Banner khung không đổi.
- QĐ-562-6: PageState nhận kết quả truy vấn (kiểu `PageQuery`, tương thích `UseQueryResult`) thay vì tự gọi API; màn giữ quyền gọi client sinh.
- QĐ-562-7: ToastHost gắn một lần ở `shell/App.tsx` (ngoài Layout), toast gọi được từ bất kỳ đâu qua `toast()`.
- QĐ-562-8: không có DateField, ô nhập, hộp thoại, DataTable ở đây: thuộc C2, C3, C4. Phần "Mất mạng giữa chừng" làm thành `OfflineBanner` + `useOnline()`; chưa gắn vào khung (khung đã có băng realtime), M-task gắn khi cần khóa nút lưu.
- QĐ-562-9 (quy trình): mã được viết trước test ở lượt này (đã có sẵn khuôn U4 từ phiên trước); test viết ngay sau và phủ từng ca. Không có test bị xóa hay nới.

## E2E viết sẵn, chưa chạy

Không có (chủ shop 28/11: không Playwright cho CRM).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Đề cũ U4 (sửa 6 màn) được chuyển thành C1: khuôn vào `src/ui`, màn hoàn lại. Phần mockup "Khung trang", "Mẫu Thêm/Xem/Sửa/Xóa", ô nhập, hộp thoại, bảng thuộc C2–C4/M.

## Việc phát hiện thêm

- 173 tệp màn còn `<dialog>`, `<table>` hay lớp btn viết tay (danh sách `console/eslint-legacy-ui.json`): chuyển dần ở M1–M7; M7 xóa danh sách.
- Hộp thoại đang mượn từ màn Nhân viên (52 màn) thuộc C3.

## Reviewer

Kết luận: ĐẠT (vòng 2).
Vòng 1: CẦN SỬA 2 điểm đúng-sai: (1) PageState vẽ ô trống mà bỏ báo lỗi khi dữ liệu cũ rỗng và tải lại lỗi; (2) ProductThumb dính trạng thái "mất ảnh" khi đổi `src`. Đã sửa cả hai (`staleError` dùng cho cả nhánh trống; `LoadedThumb key={src}`), thêm 2 test, sửa regex test danh sách ngoại lệ (ghi chú reviewer) và ghi chú `to` bỏ onClick ở Button. Vòng 2: ĐẠT, không có phát hiện phải sửa.
