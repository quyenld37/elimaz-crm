# Task 603 — C5 bổ sung ui/: DateTimeField, SaveBar nhiều nút, FileDrop theo đuôi, Chip ×; chuyển chỗ còn viết tay

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console, không Go). Ký hiệu TS: thêm `ActionBar`, `RemovableChip`, prop `SaveBar.extra`, `isReturnsRisk` (mới, 0 chỗ dùng cũ); xóa `DateTimeField` xuất từ `web-campaigns/CampaignEditor` (1 chỗ dùng ngoài: `flash-sales/FlashDialogs`, chuyển sang ui/) và bản riêng trong `ma-giam-gia/CouponForm`; `RETURNS_TAG` của `inbox/side-panel/CustomerCard` thay bằng bản của `khach/customerRules`.
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: Chiến dịch (ngày giờ, thanh nút), Flash (ngày giờ), Mã giảm giá (ngày giờ), Gọi lại lúc/Nhắc tôi (`TimeField` → ui DateTimeField; dùng ở CallResultDialog, ReminderForm), Ghi tiền (Lúc nhận), Điều chỉnh COD (hộp 2 bước sang ui/), Gộp khách, Nhãn khách (thanh nút, nút × điều kiện), Nhập khách (FileDrop .xlsx), thanh lọc (chip ×), danh sách Khách/Cần xem/thẻ khách (Hay hoàn), trang Bộ component.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest src/ui, payments, khach, web-campaigns, flash-sales, ma-giam-gia, inbox, ops-lists, bo-component, shipping; tsc; eslint.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui` (đã có DateTimeField, FileDrop có `extensions`, StatTile từ 567/594/597), FilterBar có chip × viết tay trong tệp, eslint-legacy-ui.json.
- Dùng lại / viết mới vì: DateTimeField, FileDrop, StatTile dùng lại (đã đủ, QĐ-600-6 lỗi thời). Viết mới chỉ `ActionBar` + `SaveBar.extra` (chưa có thanh nút nhiều nút không gắn "chưa lưu") và `RemovableChip` (FilterBar giữ bản chip × riêng; gom vào một thành phần).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng cho phần lớn (chỉ console, không database, tiền, quyền, hàng đợi). 6.x (đồng thời): màn vẫn khóa nút khi đang ghi (`busy`/`loading` ở hộp Điều chỉnh COD; ActionBar không đổi logic ghi). Khóa idempotency, 409 `preview_stale` giữ nguyên.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| SaveBar có `extra`, ActionBar, RemovableChip | `Layout.test.tsx` (3 ca mới) | `npx vitest run src/ui` | qua |
| Hay hoàn một nguồn: cùng tên, cùng ngưỡng 20% | `customerRules.test.ts` "Hay hoàn một nguồn" | `npx vitest run src/screens/khach` | qua |
| Điều chỉnh COD sang ui/, hành vi giữ nguyên | `CodAdjustmentDialog.test.tsx` (không sửa) | `npx vitest run src/screens/payments` | 29 qua |
| Nhập khách dùng FileDrop, báo tệp sai đuôi | `ImportDialog.test.tsx` (đổi câu báo lỗi) | `npx vitest run src/screens/khach` | qua |
| Tổng 10 thư mục | — | `npx vitest run <10 thư mục>`; `npx tsc --noEmit`; `npx eslint` các thư mục sửa | 828 test qua (sau sửa COD: payments 29 qua); tsc, eslint sạch |

## Test bị xóa hoặc tắt

- `ImportDialog.test.tsx`: câu báo tệp .csv đổi từ "Chỉ nhận tệp Excel .xlsx…" sang "khach.csv: Chỉ nhận Excel" (FileDrop báo lý do từng tệp); hành vi chặn giữ nguyên.

## Quyết định thay chủ shop

- QĐ-603-1: DateTimeField, FileDrop theo đuôi (`extensions`), StatTile đã có trong ui/ (task 567, 594, 597); không làm lại, chỉ chuyển chỗ còn viết tay (Chiến dịch, Flash, Mã giảm giá, TimeField, Lúc nhận, Nhập khách).
- QĐ-603-2: "SaveBar nhiều nút" = `SaveBar.extra` (nút phụ cạnh Lưu) + `ActionBar` (thanh nút không gắn trạng thái chưa lưu) cho Chiến dịch, Gộp khách, Nhãn khách. Không ép SaveBar có "dirty" lên các màn này vì Lưu ở đó không khóa theo thay đổi (đổi sẽ đổi hành vi).
- QĐ-603-3: "Hay hoàn": chip (tỷ lệ hoàn ≥ 20%) và thẻ (nhãn quy tắc cùng tên) dùng chung `RETURNS_TAG` và `isReturnsRisk`/`RETURN_WARN_BP` (customerRules); CustomerCard và opsRules lấy tên từ đó. Hai nguồn dữ liệu còn khác (API danh sách không trả nhãn), nên quy tắc nhãn "Hay hoàn" cần đặt ngưỡng 20%; ghi ở comment. Phương án khác (thêm trường nhãn vào API) cần đổi máy chủ, ngoài phạm vi.
- QĐ-603-4: "Pick" không còn trong mã (không tìm thấy), bỏ qua. "Hộp nhập COD" hiểu là hộp Điều chỉnh COD (chuyển sang ui/, gỡ khỏi legacy) và hộp Ghi tiền (Lúc nhận).

## Khác kế hoạch

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 30/11, hai lượt). Lượt 1 CẦN SỬA: nút "Xác nhận điều chỉnh" (CodAdjustmentDialog) mất khóa busy sau 409 preview_stale → đã thêm `disabled={busy}`; ghi chú tệp 0 byte ở Nhập khách → thêm chặn "Tệp trống" + 1 test. Lượt 2: ĐẠT.
Tệp reviewer đã đọc: CodAdjustmentDialog.tsx và ImportDialog.tsx (toàn tệp); diff + ký hiệu ui/ liên quan của CampaignEditor, CouponForm, FlashDialogs, TimeField, CustomerCard, RecordPaymentDialog, ImportDialog.test, MergeView, TagRuleEditor, CustomerList, customerRules(.test), opsRules, GalleryTables, ui/{Display,FilterBar,SaveBar,index,Layout.test,DateFields,FileDrop,Button,Fields}.
CI-TASK XANH từ xa (github, run 46313099951) trước hai sửa nhỏ sau review; sau sửa: vitest khach+payments 121 qua, tsc, eslint sạch. Không có test chạy cho khóa Xác nhận sau 409 (gợi ý reviewer, không bắt buộc).

## Review bổ sung (luật review màn 29/11, 30/11)

Hai lượt reviewer đọc TOÀN TỆP (so với `988acb12^`). Kết luận: không có lỗi tính đúng; không sửa mã.
- Lượt A: `screens/flash-sales/FlashDialogs.tsx`, `screens/web-campaigns/CampaignEditor.tsx`, `screens/ma-giam-gia/CouponForm.tsx`, `screens/payments/RecordPaymentDialog.tsx`, `screens/inbox/side-panel/TimeField.tsx`, `screens/inbox/side-panel/CustomerCard.tsx`, `screens/bo-component/GalleryTables.tsx` (+ `ui/DateFields.tsx`, `ui/Field.tsx`, `ui/SaveBar.tsx`).
- Lượt B: `screens/khach/CustomerList.tsx`, `MergeView.tsx`, `TagRuleEditor.tsx`, `customerRules.ts`, `screens/ops-lists/opsRules.ts`, `ui/Display.tsx`, `ui/FilterBar.tsx`, `ui/SaveBar.tsx`, `ui/index.ts` (+ `ui/ui.css` đoạn savebar, `IconButton`).
- Cùng lượt trước: `CodAdjustmentDialog.tsx`, `ImportDialog.tsx` (toàn tệp).
- Ghi chú không bắt buộc: chip "Hay hoàn" (tỷ lệ ≥ 20%) và thẻ (nhãn quy tắc) chỉ khớp khi quy tắc nhãn đặt ngưỡng 20% (QĐ-603-3); `DateTimeField` giờ báo "Chưa nhập …" khi rời ô trống; `CustomerCard.tsx` có hai dòng import cùng nguồn (eslint sạch ở ci-task).
