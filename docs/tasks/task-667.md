# Task 667 — Màn Kết nối vận chuyển: cột Tài khoản không bị dồn ở 1280

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — sửa lỗi vỡ bảng "Tài khoản hãng" ở `/settings/carriers` (chủ shop gửi ảnh 04/12: cột Tài khoản dồn còn ~60px ở 1280). Chủ shop chọn cách "Gộp Lần kiểm vào Trạng thái" (04/12) và dặn chỉ chạy test phần bị ảnh hưởng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: chỉ bảng `carriers/CarrierAccountsPage.tsx` (`accountColumns`) và `carriers/carriers.css` (lớp `.ten`, `.trang-thai`, `.kho`, `.kho-mac`, `.kho-dot`, chỉ trong `.carriers`). Thêm `carrierRules.ts` `statusLine` (mới, chỉ bảng này dùng); `lastCheckCell` giữ nguyên (trang chi tiết `CarrierAccountDetail.tsx` vẫn dùng). Bỏ cột "Lần kiểm gần nhất" của bảng (gộp vào ô Trạng thái); cột Kho bỏ `truncate`; trang chi tiết tài khoản và màn Kênh không đổi.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy (chỉ phần bị ảnh hưởng, chủ shop 04/12): `npx vitest run src/screens/carriers`; `e2e/carriers.spec.ts` (chromium); tsc, eslint `src/screens/carriers`, prettier; check-ui `/settings/carriers`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `ui/DataTable` (`kind`, `truncate`, `grow`, `phone`), lớp `.ellip`, `.clamp2` của `styles.css`, `lastCheckCell`, `accountChip` của `carrierRules.ts`, `StatusChip`.
- Dùng lại / viết mới vì: dùng lại `lastCheckCell` bên trong `statusLine` (chỉ khác cách ghi ở bảng: nhập tay không có dòng, đạt chỉ giờ). CSS riêng của màn ở `carriers.css`; `ui/` không đổi (luật miễn trần bề ngang cho ô "chip + dòng nhỏ" viết ở màn, theo mẫu luật ô một chip của `ui.css`).

## Soát thiết kế

5.1–5.12, 6.1–6.13: không áp dụng — chỉ cách vẽ một bảng ở console; không đổi dữ liệu, quyền, tiền, hàng đợi, giao dịch hay API.

## Giao diện

- Loại: N — sửa lỗi vỡ (cột Tài khoản dồn ~60px ở 1280, tên và dòng phụ vỡ 4 dòng). Đổi bố cục một phần (gộp cột "Lần kiểm gần nhất" vào "Trạng thái") do chủ shop chọn trong chat 04/12 giữa hai cách tôi đưa (gộp, hoặc ẩn cột Trên web dưới 1400px).
- Việc chính: nhìn tên tài khoản và tình trạng kết nối của từng hãng, bấm "Thay khóa" khi hãng từ chối khóa.
- Bớt: bỏ một cột; dòng kiểm đạt bỏ chữ "Đạt" (chip đã nói); tài khoản nhập tay bỏ dòng "Không kiểm (nhập tay)" (lặp dòng phụ dưới tên); "Mặc định" bỏ dấu "·" khi xuống dòng.
- Ảnh trước/sau: scratchpad `t667/truoc/` (spec e2e 1280/1512/390) → `t667/sau3/` (1280/1512/390/360, cả bảng và màn hình).
- check-ui: `/settings/carriers` 1280,1512 × thuong,kho: TỔNG trước (sau Task 666) 4 lượt, 1 lượt có lỗi, 1 lỗi (khung bảng cuộn trong 763/734px ở 1280 kho) → TỔNG sau 4 lượt, 0 lượt có lỗi, 0 lỗi. Đo thêm bằng spec (dữ liệu 9 tài khoản): bảng rộng bằng khung ở 360/390/1280/1512 (326, 356, 734, 966px), trang không cuộn ngang; 1280 cột 234/106/172/100/122px (trước: Tài khoản ~60px).
- design-critic: Đạt, có lỗi nhỏ (lượt 3, 04/12: task gây 0 Nặng, 0 Vừa, 2 Nhẹ — câu lỗi dài vẫn 2 dòng ở 1512 dù cột tên còn trống; dòng "Mặc định" ở 1280 chưa đọc ra là dòng phụ. Lượt 1 không qua: 1512 cột tên giành chỗ làm ô kho, dòng kiểm xuống dòng thừa; 390 dòng kiểm lấn dòng phụ; "·" treo; "Không kiểm (nhập tay)" lặp ý. Lượt 2: chip "Nháp · chưa có khóa" xuống 2 dòng ở 360. Lượt 3 thấy thêm và đã sửa: chip đó đè cột "Hiện trên web" ở 1280 do trần bề ngang ô chữ của ui.)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tên một dòng "…" có `title`; lần kiểm cùng ô chip trạng thái, không còn cột "Lần kiểm gần nhất"; câu lỗi đủ, đỏ, có `title` | `CarrierAccountsPage.test.tsx` "auth_failed: 'Cần cấp quyền lại', lần kiểm đỏ cùng ô trạng thái…" | `cd console && npx vitest run src/screens/carriers` | qua |
| Đạt chỉ giờ, nhập tay không có dòng kiểm | `CarrierAccountsPage.test.tsx` "5 tài khoản (VTP 1, Best 3, SPX 1)…"; `carrierRules.test.ts` "dòng dưới chip ở bảng…" (5 khẳng định) | như trên | Test Files 6 passed (6), Tests 69 passed (69) |
| Không tràn, mọi nút trong màn ở 1512/1280/390 | `e2e/carriers.spec.ts` (`noHorizontalScroll`, `inside()`) | `CRM_E2E_PORT=5166 npx playwright test e2e/carriers.spec.ts --project=chromium --output=<scratchpad>/t667/e2e-out6` | `9 passed (5.5s)` |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit -p .`; `npx eslint src/screens/carriers`; `npx prettier --check src/screens/carriers` | TSC-OK; ESLINT-OK; prettier sạch |

## Test bị xóa hoặc tắt

Không xóa, không tắt test nào. Ba khẳng định đổi theo hành vi mới chủ shop chọn (không nới):
- `CarrierAccountsPage.test.tsx` (auth_failed): "tên có `clamp2 wrap-any`" → "tên có `ellip` và `title` đủ tên"; thêm: dòng lỗi có `title`, nằm cùng ô với chip, không còn tiêu đề cột "Lần kiểm gần nhất".
- `CarrierAccountsPage.test.tsx` (5 tài khoản): "chứa `09:12 · 21/11 · Đạt`" → "có ô `09:12 · 21/11`, dòng không chứa `Đạt`"; "chứa `Không kiểm (nhập tay)`" → "không chứa `Không kiểm`" (tài khoản nhập tay bỏ dòng kiểm).

## Khác kế hoạch

Không có trong kế hoạch mốc: chủ shop gửi ảnh lỗi trong chat 04/12.

## Việc phát hiện thêm

- Từ reviewer Task 667: chỉ bỏ chữ "Đạt" khi trạng thái `active` (để `paused`/`revoked` vẫn biết lần kiểm cuối đạt); thêm khẳng định `statusLine` cho `check_not_supported` và "ok" + `auth_failed`.

- (Có từ trước, `ui/` dùng chung) thẻ điện thoại của dòng `is-err` tô nền hồng từng ô chứ không cả thẻ, có khe trắng giữa các mảng (`ui.css` `.ui-dt-cards`); nên tô nền ở `tr`.
- (Có từ trước) khung bảng cuộn trong (`.ui-dt-scroll` max-height) cắt ngang dòng cuối ở 1280/1512.
- (Nhẹ, Task 667) ở 1512 câu lỗi dài của hãng vẫn xuống 2 dòng dù cột Tài khoản còn trống; có thể đặt trần cột tên ở khổ ≥ 1400. Dòng "Mặc định" của ô kho (khi xuống dòng) chưa đọc ra là dòng phụ dù đã đặt `--muted` 13px — cần soát màu thực tế.
- (Có lẽ có từ trước) chip "Nháp · chưa có khóa" viền đậm hơn các chip khác; soát biến thể chip nháp trong trang "Bộ component".

## Reviewer

Kết luận: ĐẠT (lượt 1, 04/12/2026). Không phát hiện ảnh hưởng tính đúng.

- Đã đối chiếu: `statusLine` đúng mọi trường hợp (nhập tay không dòng; đang hỏi, chưa kiểm như cũ; `check_not_supported` và kiểm không đạt hiện đỏ đủ chữ, kể cả khi chip "Đang hoạt động"); trang chi tiết vẫn dùng `lastCheckCell` đủ chữ "Đạt"; lọc kho theo `warehouseId` không đổi; lớp CSS mới chỉ có ở `CarrierAccountsPage` (màn khác có `.carriers` không dùng chúng); e2e chống tràn vẫn dò `.clamp2` của dòng kiểm.
- Ghi chú không chặn: kết quả "ok" khi trạng thái `paused`/`revoked` chỉ còn giờ (mất chữ "Đạt" — thông tin phụ); nên thêm khẳng định cho `check_not_supported` và "ok" + `auth_failed`; `textContent` trong test đọc cả dấu "·" đang ẩn.
