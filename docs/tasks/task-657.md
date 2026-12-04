# Task 657 — UI ux-2911 SỬA Giao hàng + Kho hoàn (check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Không có Go. TS: thêm `exampleFor` (carrierRules.ts, dùng ở FulfillmentSettingsPage, AutoDispatchPage); `clipLabel` nội bộ ReviewPage.
- Không áp dụng (chỉ console).
- Không có.
- /settings/fulfillment, /settings/auto-dispatch, /warehouse/returns/receive[/:id] (ReceiveReturnCard trong don/ReceiveReturnDialog, dùng cả ở Đơn), /ops/review, /kho/hang-hoan-cu (Select Kho nhận, m7.css).
- Không có.
- vitest các thư mục ops-lists, carriers, auto-dispatch, don, inventory, warehouse; tsc; eslint; check-ui 14 route.

## Tái dùng

- Đã tìm placeholder, Select.placeholder (ui/Fields), overflow-wrap sẵn có (stocktake.css .stk-sku).
- Dùng lại prop `placeholder` của ui Select/Fields; viết mới `exampleFor` vì hai màn cùng cần ví dụ theo đơn vị (một chỗ).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng mục 5.1–5.12, 6.1–6.13: chỉ sửa CSS, chữ gợi ý, cắt nhãn ở console; không chạm database, tiền, quyền, hàng đợi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 0 lỗi Cuộn ngang trang, Tràn mép phải, Chữ tràn, Ô thiếu gợi ý trên 14 route | check-ui | `CRM_QA_PORT=5167 npm run check-ui -- --route … --widths 1512,1280,390 --profiles thuong,kho` | Trước: 84 lượt, 52 lỗi lượt, 276 lỗi (Khung cuộn 33, Thiếu gợi ý 21, Tràn mép 13, Cuộn trang 11, Chữ tràn 8). Sau: 34 lượt, 41 lỗi, toàn "Khung cuộn ngang bên trong (soát)" (mục lục Cài đặt, ui-dt-scroll: của khung/654) |
| exampleFor, CSS chữ dài | carriers/exampleFor.test.ts | `npx vitest run src/screens/carriers/exampleFor.test.ts` | 8 passed |
| Không vỡ test màn | vitest 6 thư mục | `npx vitest run src/screens/{ops-lists,carriers,auto-dispatch,don,inventory,warehouse}` | 46 files, 521 passed |
| Kiểu, lint | tsc, eslint | `npx tsc --noEmit; npx eslint …` | sạch |

## Test bị xóa hoặc tắt

(không có)

## Sửa sau review lượt 1

Reviewer: CSS warehouse.css không có phạm vi, rò sang .tl, .sp, .card, .cell-a của màn khác. Đã sửa: thêm lớp `rcv` ở gốc ReturnReceiptPage, mọi luật dưới `.rcv`, riêng `.rline` dùng chung với hộp Nhận hàng hoàn của Đơn; bỏ `flex: 1 1 0` của `.row-between > h2`. check-ui chạy lại (14 route): vẫn 0 lỗi loại cần sửa, 34 lượt "Khung cuộn ngang (soát)". vitest carriers + warehouse: 106 passed.

## Khác kế hoạch

Task 654 chưa vào ui-2911 (git log ui-2911 không có "Task 654"): lỗi do khung/ui/ để nguyên, không merge thêm.

## Quyết định thay chủ shop

- Nhãn nút lọc /ops/review cắt 20 ký tự + "…" ở màn (Segmented thuộc ui/ của 654). Phương án khác: sửa Segmented (ngoài phạm vi).
- Chữ dài dùng overflow-wrap:anywhere (xuống dòng) thay vì cắt, để thấy đủ mã.
- Ví dụ placeholder theo đơn vị (VD: 48 giờ…) là gợi ý, không phải mặc định.
- Tệp đã sửa ngoài vùng thuần giao hàng: don/ReceiveReturnDialog.tsx (thêm placeholder "0"), inventory/m7.css, LegacyReturnForm (Kho nhận).

## Việc phát hiện thêm

(không có)

## Reviewer

Lượt 1: CẦN SỬA (warehouse.css không có phạm vi) → đã sửa (lớp `.rcv`, bỏ flex:1 1 0).
Lượt 2: **ĐẠT.** Tệp đã đọc: task-657.md, ReceiveReturnDialog.tsx (nguyên tệp); ReturnReceiptPage.tsx 90–305, warehouse.css 60–165, ui/Fields.tsx 280–347, LegacyReturnList.tsx 85–115; diff đầy đủ AutoDispatchPage, FulfillmentSettingsPage, carrierRules, carriers.css, exampleFor.test.ts, LegacyReturnForm, m7.css, ReviewPage. Ghi chú không chặn: clipLabel cắt cả nhãn đã biết >20 ký tự (đã nêu ở Quyết định); Select placeholder thêm một option "Chọn kho nhận" vô hại; carriers.css còn áp CarrierAccountsPage/Detail, m7.css còn áp ScanCounter (chỉ thêm min-width:0, overflow-wrap). ci-task chạy hai lần (trước và sau sửa review): XANH (github, runs 46960313891 và 46964083397).
