# Task 665 — Hộp chat 360px: ô chọn Page co lại, hết tràn ngang 3px trên Linux

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — sửa CSS một màn

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ CSS console).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: `console/src/screens/inbox/inbox.css`, chỉ trong `.lh` (đầu danh sách Hộp chat): lưới `.ui-fb` một cột `minmax(0, 1fr)`; ≤ 379 px ô chọn Page co từ 120 px xuống tối thiểu 88 px.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `e2e/inbox.spec.ts` (cả 360), vitest `src/screens/inbox`; e2e đủ trên bản gộp main.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: luật co của `.ui-fb-*` ở `src/ui/ui.css`.
- Dùng lại / viết mới vì: không đổi `ui/` (thanh lọc dùng chung đúng cho màn khác); chỉ ghi đè trong `.lh` vì chỉ Hộp chat đặt ô chọn Page rộng cố định trong khe `ui-fb-extra`.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13: không áp dụng — chỉ CSS, không dữ liệu, quyền, tiền, hàng đợi, API.

## Giao diện

- Loại: N — sửa lỗi vỡ (tràn ngang 3 px ở 360 trên máy CI Linux, lượt 2 gộp main: `inbox.spec.ts` 360 "danh sách…" và "mở hội thoại…"); không đổi bố cục.
- Việc chính: xem danh sách hội thoại trên điện thoại hẹp không bị cuộn ngang.
- Bớt: không áp dụng.
- Ảnh trước/sau: trước — dò phần tử ở 330 px trên Mac: `.ui-fb-row` right 336 > 330, do `.pagesel` 120 px không co; sau — scratchpad `inbox-320.png`, `inbox-330.png`, `inbox-360.png` không tràn.
- check-ui: chạy sau khi sửa (04/12, máy Mac, `CRM_QA_PORT=5178 npm run check-ui -- --route /inbox --widths 1512,390,360 --profiles thuong,kho`): TỔNG: 6 lượt (route × bề ngang × hồ sơ), 0 lượt có lỗi, 0 lỗi. Không có bản "trước" có ích: Mac vốn không tràn ở 360 (lỗi chỉ có trên phông Linux của máy CI); tràn kiểm thêm bằng spec e2e ở 320/330/360/390/1512.
- design-critic: Đạt, có lỗi nhỏ (lượt 1, 04/12: 0 Nặng, 0 Vừa, 2 Nhẹ chỉ ghi nhận — chữ gợi ý ô tìm vừa khít ở 320; bề rộng nút đọc từ ảnh ~84 px so với tối thiểu 88 px, có thể sai số đọc ảnh)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Không tràn ngang ở 320/330/360 (và 390, 1512 không đổi) | `inbox.spec.ts` "danh sách: tên 60 ký tự không tràn…", "mở hội thoại…" (bản sao tạm thêm khổ 320, 330) | `CRM_E2E_PORT=5167 npx playwright test <bản sao tạm của e2e/inbox.spec.ts> --project=chromium` | `10 passed`; trước khi sửa ở 330: 2 failed, phần tử tràn `.ui-fb-row`, `.pagesel` |
| Unit Hộp chat | — | `npx vitest run src/screens/inbox` | 166 passed |
| Định dạng | — | `npx prettier --check src/screens/inbox/inbox.css` | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Lộ ra ở lượt e2e thứ hai trên bản gộp `ui-2911` vào main (04/12): chỉ máy CI Linux tràn 3 px ở 360 (phông rộng hơn), máy Mac không tràn.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1, 04/12/2026). Không phát hiện ảnh hưởng tính đúng.

- `.lh` chỉ có ở `InboxPage.tsx:162`; `minmax(0, 1fr)` cho lưới `.ui-fb` và `min-width: 0` cho `.ui-fb-row` chỉ cho cột co dưới bề rộng nội dung, ở 1512 và 390 bố cục không đổi. Tên Page cắt "…" thật (`PageColumn.tsx:107` `.ellip`; `.pagesel` `min-width: 0`); menu thả không tràn.
- Ghi chú không chặn: phần media ≤ 379 px gần như không tác dụng ở 320–360 (ô tìm `flex: 1 1 0` nhận phần thiếu trước, ô Page giữ 120 px); thứ thật sự hết tràn là `minmax(0, 1fr)` + `min-width: 0`. Bằng chứng gốc (Linux) cần trích kết quả `e2e/inbox.spec.ts` ở 360 trên lượt e2e của bản gộp main.
