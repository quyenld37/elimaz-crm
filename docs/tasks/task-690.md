# Task 690 — Kho › Đóng gói dùng thanh chọn nhiều + khung làm việc chung

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

Yêu cầu: `docs/yeu-cau/2026-12-12-xu-ly-don-tai-cho.md` phần 3 = ca 16 (kèm ca 15, 17, 18 áp lên màn Kho). Mockup đã
duyệt: `docs/mockups/ux-1212/d-kho-dong-goi.html`, `anh/d-kho-dong-goi-*.png`. Nền: Task 684 (a13dd6c3) — `ui/BulkBar`,
`ui/BulkResult`, `ui/WorkPanel`, `don/OrderQuickView`; task này không sửa chúng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ đổi `console/src`).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; màn dùng lại các operation có sẵn `listOrders`, `listWarehouses`, `createLabelBatch`, `setPackingStatus` (qua `OrderQuickView` thêm `getOrder`, `getShipment`, `cancelShipment`).
- Chỗ dùng trên màn hình: `screens/warehouse/ShipmentsToPackPage.tsx` (màn /warehouse/pack); tệp mới `screens/warehouse/bulkPack.tsx` (gộp phần chọn nhiều trùng với màn Đơn, jscpd báo 5 đoạn); `screens/don/OrderList.tsx` (màn Đơn dùng `usePackMany`, `pickingAction`, `BulkReportView`, `shipIdsOf` từ `bulkPack`; `pickingListPath` dời từ `ShipmentsToPackPage.tsx` sang `bulkPack.tsx`, grep: trước đây chỉ OrderList nhập). Bỏ `selectionText`, `packingMessage` của `warehouseRules.ts` (grep: chỉ màn này và test của nó dùng). Bỏ lớp `.selbar` khỏi `warehouse.css` (grep: không màn nào khác dùng lớp của tệp này; `birthday-gifts` có `.bg .selbar` riêng trong `birthday-gifts.css`).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npx vitest run` (cả bộ, gồm `screens/don` vì OrderList đổi), `npx tsc --noEmit`, `npx eslint src/screens/warehouse`, `npm run check-ui -- --route /warehouse/pack --widths 1512,390`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui/index.ts` (BulkBar, BulkResult, WorkSplit, useWorkQueue, confirm, DialogHost); màn Đơn của Task 684 (`OrderList.tsx` cách tính "k/n", hộp hỏi Đã đóng gói, bắt bấm dòng; `OrderQuickView.tsx` khung làm việc).
- Dùng lại / viết mới vì: dùng lại nguyên `OrderQuickView` làm khung làm việc (bước In nhãn và đóng gói, hủy vận đơn, món cần nhặt đã có ở `PackStep` của 684) — không viết khung riêng cho Kho. jscpd (cổng CI, mốc nền chưa nới từ Task 3) báo 5 đoạn trùng với `OrderList.tsx`: hỏi lại + gửi + dựng kết quả "Đã đóng gói", việc ⋯ "In phiếu nhặt", khối `BulkResult`. Gộp vào `screens/warehouse/bulkPack.tsx` vì cùng mục đích và cùng lý do thay đổi (luật chủ shop 12/12 cho mọi màn đóng gói); đặt ở `warehouse` vì luật đóng gói (`PACK_TEXT`, phiếu nhặt) đã ở đó và màn Đơn vốn nhập từ `warehouse`. Luật chọn dòng nào làm được (`packable`, `printable`) giữ ở từng màn: màn Kho đã lọc `awaiting_pickup`, màn Đơn phải kiểm thêm. Câu báo kết quả đóng gói cũ (`packingMessage`) thay bằng `BulkResult`, nên xóa. Đoạn test trùng với `OrderWork.test.tsx` (Thôi → không gửi) viết lại bằng kiểm khác.

## Soát thiết kế

Mục 5 (khớp kiến trúc):
- 5.1–5.12: chỉ màn hình gọi client sinh `console/src/api` có sẵn; không thêm module, route API, bảng, quyền, việc nền. Mọi yêu cầu ghi qua `useWriteAction` (khóa `Idempotency-Key` sinh lúc bấm). Quyền vẫn do máy chủ kiểm; màn chỉ ẩn nút theo `usePerms` (`fulfillment.print`, `fulfillment.pack`) như cũ. Các mục còn lại: không áp dụng — không chạm Go, database, OpenAPI.

Mục 6 (đồng thời): không áp dụng — không chạm database, hàng đợi, tiền, tồn. Đóng gói chỉ đi tới là luật máy chủ (`already_further`, `not_allowed` báo từng đơn ở khung kết quả). Bấm đúp ở khung làm việc: `OrderQuickView` khóa nút tới khi đơn mới đọc xong (Task 684, ca 8).

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M: mockup `docs/mockups/ux-1212/d-kho-dong-goi.html`, chủ shop chốt 12/12/2026.
- Việc chính: thanh `selbar` viết tay → `ui/BulkBar` (chỉ hiện nút làm được, "k/n", ⋯ In phiếu nhặt + Đang đóng gói, điện thoại nổi đáy); câu báo/toast → `ui/BulkResult` (mã đơn bấm mở khung); bấm mã đơn hoặc chỗ trống của dòng → khung làm việc của màn Đơn (`WorkSplit` + `OrderQuickView`: "n/N trong <tab>", ‹ ›, tự mở đơn kế, In nhãn / Đã đóng gói, Hủy vận đơn, Sản phẩm cần nhặt); khung mở thì ẩn cột Món, Nhãn.
- Bớt: thanh đen `selbar` và CSS của nó; câu "Đã chọn 5 vận đơn · Viettel Post 3…"; toast "Xem đơn" (thay bằng mã đơn bấm được trong khung kết quả); nút "Đang đóng gói", "In phiếu nhặt" vào ⋯.
- Ảnh trước/sau: trước `/tmp` (check-ui bản HEAD, không lưu); sau `docs/tasks/anh-690/chon-1512.png`, `chon-390.png` (chọn nhiều), `khung-1512.png`, `khung-390.png` (khung mở). Dữ liệu là hồ sơ khó "kho" của check-ui (tên 120 ký tự, 200 dòng, số lớn).
- check-ui: TỔNG 4 lỗi → 4 lỗi (8 lượt: 1512, 390 × kho, rỗng, lỗi 500, 403). Cả 4 là cùng một lỗi có từ trước: thanh tab "Lọc vận đơn" cuộn ngang ở 390 (572 px trong 358 px), bản trước cũng có.
- impeccable: critique một lượt, chạy trong phiên này (chủ shop bảo làm nhanh, không chạy hai agent soát; lệnh `impeccable context` bị hook chặn vì đường `.claude`, đọc thẳng DESIGN.md, mockup). Kết luận: thanh chọn nhiều và khung khớp mockup ở 1512 và 390, một nút chính mỗi vùng (nút chính chỉ ở khung). 0 lỗi nặng; 3 lỗi nhẹ ngoài phạm vi ca 16, ghi ở "Việc phát hiện thêm" (tab cuộn ngang ở 390; cột danh sách khác mockup; tiêu đề, ô tìm khác mockup). Đã sửa trong task: mã đơn (nay là nút) lệch lề so với dòng mã vận đơn → `.pk .pk-code .ui-btn` bỏ đệm.

## Bằng chứng

Lệnh chạy ở `console/`, sau khi dời nhánh lên task-684 (a13dd6c3).

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 16: thanh chọn nhiều chung, chỉ nút làm được, k/n, ⋯; bỏ selbar; thiếu quyền in thì không có In nhãn, In phiếu nhặt (ca 18) | `ShipmentsToPackPage.test.tsx` › "ca 16: chọn 5 dòng → thanh chọn nhiều chung: In nhãn 3/5, Đã đóng gói 4/5, ⋯ In phiếu nhặt + Đang đóng gói 3/5; …" | `npx vitest run src/screens/warehouse` | 5 tệp, 38 test qua |
| Ca 16: khung làm việc của màn Đơn, "2/5 trong Chờ thu gom", bước In nhãn và đóng gói, Sản phẩm cần nhặt, ẩn cột Món/Nhãn; Đã đóng gói một đơn chạy luôn, tự mở đơn kế | "bấm mã đơn: khung của màn Đơn bên phải, …" | như trên | qua |
| Ca 15: Đã đóng gói nhiều đơn hỏi lại, Thôi không gửi; đồng ý gửi đúng đơn còn đóng gói được; kết quả ở BulkResult, không chữ "tải lại"; already_further kể lý do | "ca 15: Đã đóng gói 4 đơn hỏi lại, …" | như trên | qua |
| not_allowed kể trong khung kết quả, đơn đó vẫn chọn; lỗi API một dòng lỗi chung | "đơn không đổi được (not_allowed) …", "lỗi API khi đóng gói: …" | như trên | qua |
| In nhãn theo lô chỉ gửi vận đơn in được (bỏ đơn đã đóng gói, tự giao), hộp lô như cũ; lỗi in hiện câu lỗi | các test "Đóng gói — in nhãn theo lô (VC04)" | như trên | qua |
| In phiếu nhặt (⋯) mở tab mới đúng vận đơn và kho; trần 200 dòng, Bỏ chọn | "In phiếu nhặt mở trang in …", "trang 201/203 dòng …" | như trên | qua |
| Màn Đơn sau khi gộp `bulkPack` (ca 15 màn Đơn, In phiếu nhặt, khung kết quả) | `OrderList.test.tsx`, `OrderWork.test.tsx` (không sửa) | `npx vitest run src/screens/don src/screens/warehouse` | 15 tệp, 184 test qua |
| Không vỡ màn khác | cả bộ | `npx vitest run` | 258 tệp, 3095 test qua |
| Không đoạn trùng mới | — | `jscpd --config .jscpd.json --similarity --baseline jscpd-baseline.json --fail-on-new-clones=0 .` | "Found 0 clones." (lần ci-task đầu đỏ 5 đoạn, đã gộp) |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`; `npx eslint src/screens/warehouse src/screens/don/OrderList.tsx`; `npx prettier --check src/screens/warehouse src/screens/don` | không lỗi |
| Ca 17 (390): thanh nổi đáy hai dòng, khung phủ màn, "‹ Danh sách", nút chính dính đáy, tên dài cắt "…" | ảnh `docs/tasks/anh-690/*-390.png` | `npm run check-ui -- --route /warehouse/pack --widths 1512,390` (CRM_QA_PORT=5165) + chụp bằng Playwright với API giả của check-ui | TỔNG 4 lỗi trước = 4 lỗi sau (tab cuộn ngang, có từ trước) |
| Cổng CI của task | — | `scripts/agent/ci-task.sh` | CI-TASK XANH, run 48968252404 |

ci-task: `scripts/agent/ci-task.sh` → "CI-TASK XANH (từ xa trên github …)", run 48968252404, static success 12 phút. Lần đầu (run 48967055658) đỏ: jscpd 5 đoạn trùng với `OrderList.tsx` và prettier `ShipmentsToPackPage.tsx`; đã gộp vào `bulkPack.tsx` và định dạng lại.

## Test bị xóa hoặc tắt

- `warehouseRules.test.ts` › `selectionText`, `packingMessage` (2 describe, 3 test): xóa cùng hai hàm (màn không còn dùng; câu kết quả nay do `BulkResult` dựng, có test ở `ShipmentsToPackPage.test.tsx`).
- `ShipmentsToPackPage.test.tsx`: test "chọn 5 dòng: thanh chọn nhiều kể số theo hãng…" viết lại thành test ca 16; test "Đã đóng gói rồi chọn lại Đang đóng gói…" viết lại thành test ca 15 (vẫn kiểm "đã ở bước sau"); câu "1 vận đơn tự giao không có nhãn hãng" không còn kiểm ở màn này vì In nhãn nay không gửi vận đơn tự giao (như màn Đơn).

## Khác kế hoạch

- Không commit tạm rồi rebase: nhánh task-690 chưa có commit riêng và không tệp nào trùng với Task 684, nên dời nhánh bằng `git reset --keep task-684` (giữ thay đổi đang làm; kết quả như rebase), rồi chạy lại vitest.
- "In nhãn k/n" đếm theo luật của màn Đơn (chưa đóng gói, có vận đơn hãng; đơn đã in vẫn đếm để in lại cả lô), nên mockup ghi "2/3" thì màn hiện "3/3" khi một đơn đã in. Chọn vậy để hai màn cùng một luật và kho vẫn in lại được theo lô (máy in kẹt). Đổi sang "chỉ đơn chưa in" là một dòng nếu chủ shop muốn.
- Test viết cùng lúc với mã (không viết test thất bại trước) vì chủ shop bảo làm nhanh; các test mới đều chạy trên màn thật.

- Phạm vi lan sang màn Đơn (`OrderList.tsx`, của Task 684) để gộp đoạn trùng jscpd chặn. Màn Đơn đổi một chút: đơn máy chủ báo "đã ở bước sau" nay cũng được kể trong khung kết quả ("Đã ở bước sau (…), không đổi."); trước đó chỉ kể đơn bị từ chối. Câu "Đã đánh dấu n đơn đã đóng gói." giữ nguyên; màn Kho đổi theo câu này (trước: `"Đã đóng gói"` trong ngoặc kép). Test màn Đơn qua không sửa.

## Việc phát hiện thêm

- Thanh tab "Lọc vận đơn" cuộn ngang ở 390 (có từ trước, check-ui báo cả trước và sau).
- Danh sách Kho chưa giống mockup d-kho-dong-goi: mockup có cột Khách (tên + "SPX · n món"), ô tìm "Mã đơn, mã vận đơn", tiêu đề "Đóng gói", không có tab; màn giữ cột Món/Nhãn, tab lọc, tiêu đề cũ. Ngoài ca 16; ô tìm cần xem `listOrders` có lọc theo mã vận đơn chưa.
- `screens/birthday-gifts/TodoTab.tsx` còn thanh `selbar` viết tay (`.bg .selbar`), nên chuyển sang `ui/BulkBar` theo luật chung 12/12.
- `ui/`: chưa thiếu gì cho màn này. `DataTable` chưa có `onRowClick`, nên màn Kho cũng bắt bấm ở khung bọc như màn Đơn (đã ghi ở Task 638).

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet, Open Code Review trên `git diff --cached`, 13 tệp).

- Đã soát: lựa chọn còn lại sau khi đóng gói (Kho bỏ đơn khác `not_allowed`, Đơn giữ cách lọc cũ; `DataTable refreshing={busy}` khóa chọn khi đang ghi); khóa nút (`busy` gồm `packMany.pending`, Đơn truyền `pack.pending`); Idempotency-Key qua `useWriteAction`; hộp hỏi chỉ khi Đã đóng gói > 1 đơn, Thôi không gửi; quyền ẩn nút đúng hai chiều; `pickingListPath` còn một nơi định nghĩa; bỏ `.selbar` an toàn; bảng bằng chứng khớp tên test.
- Phát hiện phải sửa: không có.
- Ghi chú không bắt buộc (không sửa): `bulkPack.tsx` ở `screens/warehouse` thay vì `console/src/shared/` (lý do ở mục Tái dùng); màn Đơn không xóa khung kết quả cũ lúc đang gửi lệnh đóng gói mới (chỉ hiển thị).
