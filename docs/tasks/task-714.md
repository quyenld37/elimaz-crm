# Task 714 — Chi tiết, thêm, sửa mở ngay trên danh sách (mẫu Khách + lô 1)

Kế hoạch: không có trong kế hoạch mốc; việc do chủ shop giao qua phiên điều phối 17/12 (hành vi mới, loại M: mockup
`docs/mockups/ux-1712-chi-tiet/`, chủ shop chốt mẫu Khách 17/12 "Chốt, làm lô 1"). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ `console/`, mockup, tài liệu).
- Gói phụ thuộc ngược (go list): không áp dụng (không chạm Go).
- Operation OpenAPI bị chạm, oasdiff: không có (các màn gọi đúng API cũ).
- Chỗ dùng trên màn hình: `ui/Dialog.tsx` thêm `headless` cho `Overlay` (mặc định tắt: 0 hộp cũ đổi) và export mới
  `DetailDialog`, `DetailHead`, `DialogCloseX`; `ui/useDetailParam.ts` mới. Dùng ở 5 danh sách: Khách (`CustomerList`
  → `CustomerProfile`), CTV (`CtvList` → `CtvProfile`), Kỳ chi (`PayoutRunsPage` → `PayoutRunPage`), Yêu cầu về đơn
  (`RequestList` → `RequestDetail`), Đối soát COD (`StatementsPage` → `StatementDetailPage`); trang chi tiết nhận thêm
  `id?`, `inPanel?` (trang cũ `/x/:id` giữ nguyên, không truyền gì). `CouponList` chuyển sang `useDetailParam("ma")`
  (cùng hành vi). `CreateCustomerDialog` thêm `onCreated?`. Trang "Bộ component" thêm mẫu "Chi tiết trên danh sách".
  `qa/routes.ts`: `--route` của check-ui nhận phần `?…` (để soát hộp đang mở).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npx vitest run` (toàn bộ), `npx tsc --noEmit`, `npx eslint .`, `npm run check-ui` các route
  trước/sau, `scripts/agent/ci-task.sh`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md`, `console/src/ui`
  (Dialog/Drawer/Overlay, PageHeader), tìm `useSearchParams` + mở hộp theo tham số URL: có sẵn ở `CouponList` (`?ma=`, viết
  tay), `OrderList` (Drawer `?don=`, giữ nguyên theo câu C).
- Dùng lại / viết mới vì: hộp dùng lại `Overlay` (Radix Dialog của shadcn, `components/ui/dialog`) thêm cờ `headless`, không
  viết hộp mới; đầu hộp dùng lại `PageHeader` của trang chi tiết (bỏ đường dẫn khi trong hộp). Viết mới `useDetailParam` vì
  6 màn cần cùng việc mở/đóng theo `?key=`; cách viết tay của `CouponList` chuyển sang hook này (xóa cách cũ). Không thêm
  thư viện, không thêm tệp CSS.
- Dò trùng (jscpd, CI lượt 50086491844 đỏ: 11 đoạn mới, đều trong các tệp test mới của task): gộp thao tác chung vào
  `ui/detailDialogTestkit.ts` (`openedDetail`, `closeDetail`, `backCloses`, `noDialog`, `expectOnList`); nút chờ quyền của
  test CTV → `clickWhenAllowed`; 4 ca COD chuyển vào `StatementDetailPage.test.tsx` để dùng chung `beforeEach` (bỏ tệp
  `StatementInList.test.tsx`). Chạy lại jscpd ở máy: không còn đoạn mới.

## Soát thiết kế

Các mục 5.1–5.10, 5.12 và 6.1–6.12 của `docs/quy-trinh-lam-viec.md` nói về Go, database, transaction, hàng đợi: không
áp dụng (task chỉ đổi giao diện console, không đổi máy chủ, API, dữ liệu). 5.11: không thêm thư viện. 6.13 (quyền): hộp vẽ
đúng component trang chi tiết cũ, nút theo quyền như cũ, máy chủ vẫn kiểm; test mock quyền như cũ (vd. "Thêm CTV" chờ quyền
tải xong). 6.2 (bấm hai lần): đường ghi không đổi, khóa chống trùng giữ như cũ.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M: mockup `docs/mockups/ux-1712-chi-tiet/` (mẫu Khách, chụp từ code thật), chủ shop chốt 17/12 ("Chốt, làm lô 1").
  Câu B, C, D chủ shop chưa trả lời riêng: làm theo phương án khuyên: (B) link cũ `/x/:id` vẫn là trang riêng; (C) Đơn giữ
  ngăn bên; (D) 6 màn làm việc vẫn là trang.
- Việc chính: bấm một dòng → chi tiết mở trong hộp rộng (1080 px; điện thoại phủ cả màn) ngay trên danh sách; ✕, Esc, Quay
  lại đóng hộp về đúng chỗ (lọc, thẻ, trang giữ nguyên); F5 / link chép `?khach=`, `?ctv=`, `?ky=`, `?yc=`, `?bk=` mở lại
  đúng hộp; thêm mới xong mở luôn hồ sơ trong hộp (Khách, CTV, Kỳ chi).
- Bớt: thanh tiêu đề riêng của hộp (đầu trang chi tiết làm đầu hộp, ✕ bên phải); đường dẫn (breadcrumb) khi ở trong hộp.
- Ảnh trước/sau: `docs/mockups/ux-1712-chi-tiet/anh/` (Khách 1512/390, hiện tại/đề xuất); lô 1 chụp ngoài repo
  (ctv, ky, yc, cod × 1512/390, cả trang cũ) gửi kèm báo cáo.
- check-ui: trang cũ `/khach/:id`, `/ctv/:id`, `/ctv/ky-chi/:id`, `/don/yeu-cau/:id`, `/cod/statements/:id` × 1512,390 ×
  thuong,kho: TỔNG 20 lỗi / 9 lượt. Sau (cùng 5 hộp mở trên danh sách + 5 danh sách): 40 lượt; trừ loại "Bị che" (danh sách
  nằm dưới hộp modal, đúng thiết kế) còn 36 lỗi ở 20 lượt có hộp, đều cùng loại với trang cũ hoặc của danh sách bên dưới
  (thẻ cuộn ngang, nhãn "Trang 36000", 2 nút không tên của RequestDetail, ô ẩn của Select). Lỗi mới duy nhất: thân hộp CTV
  ở 390 px cuộn ngang (tên 120 ký tự trong `.ctv-bars`; trang cũ bị khung trang cắt) → sửa: thân hộp chi tiết
  `overflow-x-hidden`; chạy lại `/ctv?ctv=:id` 390 kho: hết.
- impeccable: critique hai bên (A soát thiết kế 28/40, B detector 0 phát hiện trên 11 tệp). Đã sửa: F1 (P1) focus lúc mở
  rơi vào nút thao tác đầu (vd. "Từ chối", "Đang kiểm tra") → focus vào hộp; F4 (P2) đóng bằng ✕ để lại bước danh sách lặp,
  Quay lại lần sau "bấm không ăn" → mở trong app thì đóng lùi một bước. Còn lại ghi ở "Việc phát hiện thêm": F2 (P1) hộp
  không hỏi khi đang gõ ghi chú dở (trang cũ cũng không hỏi khi rời trang), F3 (P2) ✕ cuộn mất trên điện thoại khi hồ sơ dài,
  F6–F8 (P3).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hộp chi tiết: tiêu đề ẩn, một nút "Đóng hộp"; đang bận không đóng | `ui/Dialog.test.tsx` › DetailDialog (Task 714) (2 ca) | `npx vitest run src/ui/Dialog.test.tsx` | xanh |
| Khách: link `?khach=`, mở hộp, ✕ giữ thẻ nhóm, Esc, Quay lại, F5/link chép, trang cũ, thêm xong mở hộp, xóa đóng hộp, ✕ rồi Quay lại rời danh sách, focus vào hộp | `screens/khach/ProfileInList.test.tsx` (10 ca) | `npx vitest run src/screens/khach/ProfileInList.test.tsx` | `Tests 10 passed (10)`; bỏ hai chỗ sửa F1, F4 thì 2 ca tương ứng đỏ |
| CTV và Kỳ chi: dòng mở `?ctv=`/`?ky=`, ✕, Quay lại, vào thẳng, trang cũ, thêm/lập kỳ xong mở hộp | `screens/ctv/ProfileInList.test.tsx` (7 ca) | `npx vitest run src/screens/ctv` | xanh |
| Yêu cầu về đơn: link `?yc=`, mở hộp không có đường dẫn, Quay lại, trang cũ | `screens/order-requests/DetailInList.test.tsx` (3 ca), `RequestList.test.tsx` (href mới) | `npx vitest run src/screens/order-requests` | xanh |
| COD: nút Xem `?bk=`, mở hộp, thẻ nhóm trong hộp không đè `?bk`, trang cũ | `screens/cod/StatementDetailPage.test.tsx` › "Bảng kê COD mở trên danh sách (Task 714)" (4 ca), `StatementsPage.test.tsx` (href mới) | `npx vitest run src/screens/cod` | xanh |
| check-ui nhận `--route /khach?khach=:id` | `qa/routes.test.ts` (ca mới) | `npx vitest run qa/routes.test.ts` | `Tests 5 passed (5)` |
| Không vỡ màn khác | toàn bộ | `npx vitest run`; `npx tsc --noEmit`; `npx eslint .` | `Test Files 277 passed (277)`, `Tests 3238 passed (3238)` (277 tệp: 4 ca COD gộp vào tệp có sẵn); tsc sạch; eslint 0 lỗi, 1 cảnh báo có từ trước (`inbox/ConversationList` useVirtualizer) |
| Cổng kiểm của task (tĩnh, jscpd, console) | toàn bộ cổng | `ci-task.sh` (từ xa) | lượt 50086491844 ĐỎ (jscpd: đoạn trùng trong test mới) → gộp → lượt 50091925785 `CI-TASK XANH (từ xa trên github)`; sửa lời chú thích đầu `ui/useDetailParam.ts` (xuống dòng) rồi chạy lại: lượt 50095765805 `CI-TASK XANH` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Lô 2, lô 3 theo bảng màn trong mockup (chưa làm): còn các danh sách khác; `CouponList` mới dùng `useDetailParam`, hộp vẫn
  là `Dialog wide` chứ chưa phải `DetailDialog`.
- impeccable F2 (P1): hộp chi tiết đóng không hỏi khi đang gõ dở (ghi chú khách) hay đang lưu; cần profile báo `dirty`/`busy`
  lên `DetailDialog` (Overlay đã hỗ trợ). Trang cũ cũng mất ghi chú khi rời trang. Cần chủ shop OK hành vi hỏi trước khi đóng.
- impeccable F3 (P2): trên điện thoại đầu hộp (✕, nút chính) cuộn mất khi hồ sơ dài; cân nhắc đầu hộp dính trên.
- impeccable F6–F8 (P3): ✕ cao hơn hàng nút ở Kỳ chi; ✕ sát nút chính; trong hộp tiêu đề COD/CTV không nói loại bản ghi
  (đường dẫn đã bỏ). F9: thẻ nhóm của bảng kê trong hộp không giữ qua F5 (trang riêng giữ `?nhom=`).
- `ImportDialog` "Xem bảng kê đó" và trang Chênh lệch COD vẫn mở trang bảng kê riêng (cố ý, theo câu B).
- Có từ trước, giống hệt trang cũ: tên hồ sơ bị bóp trên điện thoại ở trang riêng; cột trạng thái Kỳ chi gãy chữ ("Bị chặn",
  "Nháp" bị cắt); thẻ nhóm COD tràn không có dấu; 2 nút không tên `-customer`/`-internal` ở RequestDetail; ô thống kê CTV
  "Đã trả" tràn 11 px ở 390 px dữ liệu khó.

## Reviewer

Kết luận: CHƯA REVIEW
