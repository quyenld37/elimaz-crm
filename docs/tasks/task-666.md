# Task 666 — Sửa 37 e2e hỏng sẵn trên main

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — sửa test e2e Playwright hỏng sẵn trên main (lộ khi gộp ui-2911 vào main, nhánh gop-0412) và 2 lỗi tràn của màn; không đổi API. Chủ shop OK "Gộp, chạy test" rồi "Sửa đi" (04/12, qua phiên điều phối). Bản sửa áp nguyên từ gop-0412 (bản gốc 8 tệp giống hệt ở hai nhánh); SHA commit này được gộp lại vào gop-0412.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không; spec khai thêm route giả cho operation có sẵn: `orders/counts` (`OrderCounts`, `don.spec.ts`), `inventory/balances/counts` (`BalanceCounts`, `inventory.spec.ts`, `stock-documents.spec.ts`), `refund-obligations?orderId` (trả rỗng, `van-chuyen-sau-gui.spec.ts`).
- Chỗ dùng trên màn hình: `carriers/CarrierAccountsPage.tsx` cột "Lần kiểm gần nhất" bỏ `kind: "date"` (thành cột chữ kẹp 2 dòng của `ui/DataTable`) — chỉ màn Kết nối vận chuyển; `don/don.css` `.o-quick` thêm `position: relative` (khung chứa của chữ `sr-only` trong chip lọc nhanh) — chỉ hàng lọc nhanh của danh sách đơn.
- Câu sqlc, bảng, pha migration: không.
- Thêm `e2e/fixtures.ts` `balanceCountsOf` (hàm dùng chung mới, chỉ e2e).
- Test sẽ chạy: 6 spec e2e `e2e/{carriers,don,inventory,stock-documents,van-chuyen-sau-gui,warehouse}.spec.ts` (chromium); vitest `src/screens/don`, `src/screens/carriers`; tsc, eslint, prettier; check-ui `/settings/carriers` 1280/1512, `/don` 360/390.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `e2e/fixtures.ts` (`api.live`, `api.on`, `json`, `forEachViewport`, `noHorizontalScroll`); kiểu dữ liệu `src/api` (`OrderCounts`, `OrderGroup`, `OrderLabel`, `BalanceCounts`).
- Dùng lại / viết mới vì: route giả số đếm khai trong từng spec (chỉ spec đó cần, tính từ dữ liệu giả của chính spec); `inventory.spec.ts` và `stock-documents.spec.ts` cùng tính `BalanceCounts`; jscpd báo trùng (9 dòng, 120 token), nên gộp thành `balanceCountsOf` trong `e2e/fixtures.ts`. Hai spec cùng lý do đổi (cách máy chủ đếm), jscpd chạy lại báo 0 đoạn trùng mới. `moreItem` (`van-chuyen-sau-gui.spec.ts`) và `byCode` (`inventory.spec.ts`) là hàm cục bộ của spec.

## Soát thiết kế

5.1–5.12, 6.1–6.13: không áp dụng — không đổi dữ liệu, quyền, tiền, hàng đợi, giao dịch hay API; chỉ test trình duyệt với API giả và hai chỉnh CSS/cột của màn.

## Giao diện

- Loại: N — sửa lỗi vỡ có sẵn trên main (bảng Kết nối vận chuyển ở 1280 đẩy nút Thao tác ra ngoài màn; danh sách đơn ở 360 cuộn ngang 305px vì chữ `sr-only` thoát khung cuộn); không đổi bố cục.
- Việc chính: thấy và bấm được "Thay khóa"/⋯ của tài khoản hãng ở 1280; danh sách đơn trên điện thoại không cuộn ngang.
- Bớt: không thêm chữ.
- Ảnh trước/sau: scratchpad `t666/truoc-carriers`, `t666/truoc-don` → `t666/shots-carriers`, `t666/shots-don`.
- check-ui: `/settings/carriers` 1280,1512 × thuong,kho: TỔNG trước 4 lượt, 1 lỗi (khung bảng cuộn trong: nội dung 862px / khung 734px ở 1280 kho) → TỔNG sau 4 lượt, 1 lỗi (763px / 734px). `/don` 360,390 × thuong,kho: TỔNG trước 4 lượt, 6 lỗi → TỔNG sau 4 lượt, 6 lỗi, y hệt (hàng tab "Nhóm đơn" cuộn ngang cố ý; chip "Hay hoàn" cắt không "…" ở dữ liệu kho — có sẵn, không do task này). Tràn 305px ở 360 không lộ ở check-ui, kiểm bằng `noHorizontalScroll` của `don.spec.ts`.
- design-critic: Đạt, có lỗi nhỏ (lượt 2, 04/12: task gây 0 Nặng, 0 Vừa, 1 Nhẹ — ở 1512 "09:12 · 21/11 · Đạt" của cột Lần kiểm gần nhất xuống 2 dòng, dấu "·" treo cuối dòng 1. Lượt 1 xếp phần cuộn 29px ở 1280 dữ liệu kho là Vừa do task; lượt 2, xem thêm ảnh spec e2e 1280 có "Thay khóa" nằm trong màn, xếp lại là lỗi có từ trước đã giảm (128 → 29px, gốc ở cột Tài khoản). /don trước và sau giống hệt.)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 6 spec hỏng sẵn trên main qua lại (locator theo bản B, route số đếm, menu "Thêm", chọn nhiều bằng giữ lâu trên điện thoại) | `e2e/{carriers,don,inventory,stock-documents,van-chuyen-sau-gui,warehouse}.spec.ts` | `cd console && CRM_E2E_PORT=5166 npx playwright test e2e/carriers.spec.ts e2e/don.spec.ts e2e/inventory.spec.ts e2e/stock-documents.spec.ts e2e/van-chuyen-sau-gui.spec.ts e2e/warehouse.spec.ts --project=chromium --output=<scratchpad>/t666/e2e-out` | `53 passed (46.4s)`; sau khi gộp `balanceCountsOf` chạy lại `inventory`, `stock-documents`: `14 passed (9.6s)` |
| Danh sách đơn 360 không cuộn ngang | `don.spec.ts` (`noHorizontalScroll` ở 360) | như trên | qua |
| Bảng carriers 1280 không đẩy nút ra ngoài | `carriers.spec.ts`; check-ui `/settings/carriers` 1280 kho | như trên; `CRM_QA_PORT=5179 npm run check-ui -- --route /settings/carriers --widths 1280,1512 --profiles thuong,kho` | qua; khung bảng cuộn trong 862 → 763px (khung 734px) |
| Không đoạn trùng mới | — | `jscpd --config .jscpd.json --similarity --baseline jscpd-baseline.json --fail-on-new-clones=0 .` (cấu hình tạm bỏ mẫu `**/.worktrees/**`) | `Found 0 clones.` |
| Unit màn đổi, kiểu, lint, định dạng | — | `npx vitest run src/screens/don src/screens/carriers`; `npx tsc --noEmit -p .`; `npx eslint e2e src/screens/don src/screens/carriers`; `npx prettier --check <8 tệp>` | Test Files 15 passed (15), Tests 195 passed (195); TSC-OK; ESLINT-OK; prettier sạch |

## Test bị xóa hoặc tắt

Không xóa, không tắt test nào (không `skip`, `fixme`, `.only`). Không nới kiểm nào: mỗi `expect` bỏ đi được thay bằng kiểm tương đương theo màn hiện tại:
- `carriers.spec.ts`: `aria-current` của "Kết nối vận chuyển" kiểm trong "Mục lục cài đặt" thay cho menu chính (màn nằm trong Cài đặt); thêm `blur()` vì lỗi tại ô chỉ hiện sau khi rời ô (ux-0312).
- `don.spec.ts`: nút "Tải thêm 50 đơn" → "Tải thêm 50"; link "Đơn trùng (2)" (Task 638 D1 bỏ) → chip "Nghi trùng" trên 2 dòng; băng "Cần duyệt giảm giá trước" (Task 638 D4 bỏ) → bước đang làm "Duyệt giảm giá" + không có băng chờ; "Sửa đơn" ở 360 → mục trong menu "Thêm" (H3).
- `inventory.spec.ts`: `toHaveClass(/is-err/)`, `/is-muted/` và chữ "Thiếu n so với phần giữ", "Ngừng bán" → chip `.ui-chip-danger` "Thiếu 2"/"Thiếu 1", `.ui-chip-off` "Ngừng bán"; "Đang hiện cả 7 mã…" → "7 trên 7 mã hàng"; xem "Theo mã" trước khi kiểm từng mã (mặc định gom theo mẫu, kiểm thêm 7 dòng mẫu); thêm cột "Tồn trong kho", "Đang giữ" → "Tạm giữ"; kiểm thêm tham số `countBalances`, tab lọc `aria-selected`, "Đã xem hết 60 mẫu".
- `stock-documents.spec.ts`: "Tạo phiếu" → "Tạo phiếu nhập" `.first()` (ô trống cũng có link cùng tên); `.chip` → `.ui-chip` trong `main`.
- `van-chuyen-sau-gui.spec.ts`: "Hủy / đổi hãng", "Đổi địa chỉ" kiểm/bấm trong menu "Thêm" của khối Vận chuyển (D10, D21).
- `inventory.spec.ts:342`: chữ option ô chọn kho "Kho chính" → "Kho · Kho chính" (nhãn ẩn của ô lọc bản B), vẫn kiểm chỉ có một kho.
- `warehouse.spec.ts`: chọn nhiều qua nhãn ô tích (máy tính) và giữ lâu thẻ đầu rồi chạm (điện thoại, Task 646); mỗi lần vẫn kiểm `toBeChecked()`.

## Khác kế hoạch

Không có trong kế hoạch mốc: lộ ra khi chạy e2e đủ trên bản gộp main + ui-2911 (nhánh gop-0412).

## Việc phát hiện thêm

- Từ reviewer Task 666: dời chú thích `noHorizontalScroll` về đúng chỗ trong `e2e/fixtures.ts`; cho `balanceCountsOf` lọc mã đang bán như `balance_counts_dynsql.go` (hay sửa chú thích); kiểm cột "Lần kiểm gần nhất" với câu dài nhất (`check_not_supported`) ở 1280/1512 và cân nhắc `title`.

- `/don` dữ liệu khó: chip "Hay hoàn" bị cắt không "…" ở 360/390 (check-ui, có từ trước task này).
- `/settings/carriers` (design-critic Task 666, có từ trước): cột "Tài khoản" dồn còn khoảng 60px ở 1280, tên và dòng phụ vỡ nhiều dòng (Nặng); tên tài khoản in đậm 2 dòng không cắt "…" (Vừa); ở 1280 dữ liệu khó, bảng còn cuộn ngang trong khung 29px (đã giảm từ 128px). Lỗi Nhẹ do task: cột "Lần kiểm gần nhất" ở 1512 xuống 2 dòng, "·" treo; nên cho cột bề ngang tối thiểu hoặc ngắt dòng có chủ ý. Thẻ tài khoản lỗi ở 390: nền hồng có thể chỉ phủ từng dòng chữ (cần chụp riêng để kiểm).
- `/don` dữ liệu khó: ô mã đơn bị cắt "…" (có thể do dữ liệu giả nhét tên dài vào mã).
- Lúc chạy spec có cảnh báo console "Query data cannot be undefined … ["shipment.changed","counts"]" (route giả số đếm vận đơn trả rỗng); không làm test đỏ.

## Reviewer

Kết luận: ĐẠT (lượt 1, 04/12/2026). Không phát hiện ảnh hưởng tính đúng.

- Đã đối chiếu: route giả `OrderCounts` khớp `types.gen.ts` và bảng nhóm/nhãn/`NeedsAttention`/`CancelKinds` của `internal/queries/orderview`; `BalanceCounts`, `RefundObligationPage` đúng kiểu; mọi kiểm bị bỏ đều có kiểm thay (không `skip`/`fixme`/`.only`); `warehouse.spec.ts` đi đúng đường giữ lâu của Task 646 (`useLongPress` 500 ms → `toggleOne`, rồi `tap` → `rowClick`); bỏ `kind: "date"` không đổi căn lề hay vai trò điện thoại của cột; `position: relative` trên `.o-quick` không tạo lớp xếp chồng mới.
- Ghi chú không chặn (chưa sửa, chỉ là tài liệu/chú thích, đưa vào Việc phát hiện thêm): chú thích `noHorizontalScroll` ở `e2e/fixtures.ts` bị `balanceCountsOf` chen vào giữa; chú thích "như máy chủ" của `balanceCountsOf` nói quá (máy chủ chỉ đếm mã đang bán, `balance_counts_dynsql.go:76-80`; bản giả đếm cả mã ngừng bán, chưa spec nào khẳng định các số này); cột "Lần kiểm gần nhất" kẹp 2 dòng không có `title`, câu dài "Hãng chưa nối API trong CRM" ở cột hẹp có thể mất phần cuối (nên chụp ca `check_not_supported`).
