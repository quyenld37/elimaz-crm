# Task 568 — C3 hộp thoại ui/ (rà UI 29/11 b2)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console). Ký hiệu TS mới trong `console/src/ui`: Dialog, Drawer, FormDialog, DialogHost, ask, confirm, confirmDelete, clearDialogs, useUnsavedGuard, useConflict, isVersionConflict (mới, 0 chỗ dùng cũ). Đổi có sẵn: `shell/App.tsx` (BrowserRouter → createBrowserRouter+RouterProvider, thêm `<DialogHost />`), `shared/index.ts` (xuất thêm), trang Bộ component (thêm mục 6).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: chưa màn nào dùng (M1–M7 chuyển dần). Chỗ chạm thật: App (router dạng dữ liệu; các test `shell/Banner.test.tsx` render `<App />`), trang Bộ component.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/ui/Dialog.test.tsx`, `dialogHost.test.tsx`, `FormDialog.test.tsx`, `useUnsavedGuard.test.tsx`, `useConflict.test.tsx`, `screens/bo-component`, `shell/*`; tsc; eslint. Không Playwright.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: danh mục Go không liên quan; trong console tìm `<dialog>`, `Modal`, `confirm(` (window.confirm), `useBlocker`, `beforeunload`: các màn cũ có <dialog> viết tay (liệt kê ở eslint-legacy-ui.json), chưa có hộp chung.
- Dùng lại / viết mới vì: dùng lại Button, toast (Hoàn tác đã có ở C1). Viết mới hộp thoại vì chưa có thành phần chung; ô gõ chữ xác nhận dùng `<input>` thường có lớp `ui-dlg-input` vì TextField thuộc C2 (chưa có). Không đụng các <dialog> cũ (màn chuyển dần ở M1–M7).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x/6.x database, quyền, hàng đợi, tiền, đồng thời phía máy chủ: không áp dụng: chỉ giao diện, không gọi API mới.
- Đồng thời phía màn hình: hỏi xếp hàng (một hộp một lúc, mỗi câu trả về đúng lời hứa của nó); Esc chỉ đóng hộp trên cùng; đang lưu (busy) khóa mọi đường đóng; không có DialogHost thì mọi câu hỏi trả "hủy" (an toàn: không xóa, không bỏ).
- Xóa việc lớn: nút chính khóa tới khi gõ đúng chữ; focus đầu vào nút "Không xóa" để Enter lỡ tay không xóa.
- 409 version_conflict: không tự ghi đè; chỉ nhận ApiError status 409 + code version_conflict, mọi lỗi khác trả false cho bên gọi tự báo.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Dialog: Esc/bấm nền đóng; busy hoặc dirty thì không; focus vào, trả về; Tab quay vòng; hộp chồng chỉ trên cùng nhận Esc, khóa cuộn trả đúng | Dialog.test.tsx (9 ca) | `cd console && npx vitest run src/ui` | 17 file ĐẠT; sau cùng toàn bộ `npx vitest run`: 2268 passed |
| Drawer, tấm trượt <760px (HV25) | Drawer test; CSS `@media (max-width: 759px)` trong ui.css (nút full-width, primary lên trên) | vitest + đọc CSS (không Playwright theo luật) | ĐẠT; hình thật chờ chủ shop xem |
| confirm / confirmDelete, xếp hàng, không host thì hủy | dialogHost.test.tsx (7 ca) | như trên | ĐẠT |
| typeToConfirm (HV22): khóa tới khi gõ đúng | dialogHost.test.tsx "typeToConfirm…" 2 ca | như trên | ĐẠT |
| FormDialog (HV24): submit, dirty hỏi bỏ, busy khóa, lý do khóa nút | FormDialog.test.tsx (6 ca) | như trên | ĐẠT |
| useUnsavedGuard: chặn đổi trang, Ở lại / Bỏ, không chặn đổi query, beforeunload | useUnsavedGuard.test.tsx (5 ca) | như trên | ĐẠT |
| useConflict (409 version_conflict) | useConflict.test.tsx (5 ca) | như trên | ĐẠT |
| App chạy với router dạng dữ liệu + DialogHost | shell/Banner.test.tsx (render `<App />`), screens.test | `npx vitest run` toàn bộ console | 2268 passed |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/ui src/shell src/shared src/screens/bo-component` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-568-1: đổi `BrowserRouter` thành `createBrowserRouter` + `RouterProvider` (một route "*") trong `shell/App.tsx`. Vì sao: `useBlocker` (chặn rời trang khi chưa lưu) chỉ chạy trong router dạng dữ liệu; không có thì useUnsavedGuard chỉ là chữ. Phương án khác: guard chỉ bằng `beforeunload` (không chặn đổi trang trong ứng dụng); bị loại. Dễ đảo: trả về BrowserRouter, guard còn beforeunload.
- QĐ-568-2: ô gõ chữ xác nhận dùng `<input>` thường (lớp `ui-dlg-input`), chưa dùng TextField vì C2 chưa có; C2 xong thì đổi.
- QĐ-568-3: không phân biệt hoa thường, bỏ khoảng trắng thừa khi so chữ xác nhận ("xoa 200 ma" qua).
- QĐ-568-4: không có DialogHost thì confirm/ask trả "hủy" (an toàn) thay vì treo.

## E2E viết sẵn, chưa chạy

Không có (chủ shop 28/11: không Playwright cho CRM).

## Khác kế hoạch

(task 568 không có trong tệp PLAN; theo bảng C3 của đề xuất rà UI 29/11.) Thêm mục "6. Hộp thoại" vào trang Bộ component để xem tay.

## Việc phát hiện thêm

- FormDialog: focus ban đầu rơi vào nút ✕ vì đứng trước ô nhập; khi dùng thật ở M1 cho ô đầu `data-autofocus` (hoặc sửa Overlay ưu tiên nội dung hộp).
- `createBrowserRouter` trong App chưa `dispose()` khi unmount (production chỉ có một App, không ảnh hưởng).
- Biểu tượng hộp xóa là "!" chứ không phải thùng rác như mockup (chưa có icon chung).

## Reviewer

Kết luận: ĐẠT (reviewer 29/11). Không có phát hiện ảnh hưởng tính đúng; ghi chú không bắt buộc đã chép vào "Việc phát hiện thêm". Tên một ca test useConflict hơi nói quá ("Esc cũng không tải lại" nhưng chỉ bấm Đóng).
