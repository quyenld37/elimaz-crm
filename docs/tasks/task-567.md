# Task 567 — C2 ô nhập ui/ (rà UI 29/11 b2)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (task chỉ chạm `console/src/ui/`, chỉ THÊM ký hiệu TS mới, không đổi ký hiệu cũ nên findReferences cũ không đổi: 0 chỗ tham chiếu sẽ đổi).
- Gói phụ thuộc ngược (go list): không áp dụng, không đụng Go.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: chưa màn nào dùng (các task M1–M7 chuyển dần); chỉ trang "Bộ component" (screens của Task 562) có thể thêm mục ô nhập. `index.ts` của ui/ xuất thêm tên mới; không đổi tên cũ.
- Câu sqlc, bảng, pha migration: không có.
- Tệp CSS: `console/src/ui/ui.css` chỉ thêm khoảng 530 dòng lớp `ui-*` cho ô nhập (không sửa lớp cũ).
- Test sẽ chạy: vitest các tệp mới `console/src/ui/*Field*.test.tsx`, `Choice.test.tsx`, `Combobox.test.tsx`, `FileDrop.test.tsx`, `fieldFormat.test.ts` + `lint-guard.test.ts`/`Button.test.tsx` không đổi; `npx tsc --noEmit`; `npx eslint` trên tệp sửa. Không Playwright.

## Tái dùng

- Đã kiểm: `docs/danh-muc-dung-chung.md` chỉ liệt kê Go, không có ô nhập console. Tìm `console/src` theo debounce/Select/Combobox: các màn (OrderList, CouponList, SupplierPicker...) tự viết input/debounce riêng, đó là chính thứ M1–M7 sẽ thay. `ui/Display.formatMoney` có sẵn cho hiển thị tiền.
- Dùng lại token CSS của `styles.css` (--field, --edge, --buy, --soft...) và kiểu `ui-` của Task 562; viết mới các ô nhập vì chưa có bản dùng chung. Không thêm thư viện ngoài (không cần dòng `docs/phu-thuoc.md`). Không dùng lại `formatMoney` cho ô nhập vì nó thêm " đ" và dấu trừ; ô nhập chỉ nhóm chữ số.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Chỉ mục console, không đụng database, tiền thật, quyền, hàng đợi:
- 5.x/6.x database, khóa, transaction, tenant, hàng đợi, idempotency, nhật ký: không áp dụng: task chỉ có thành phần giao diện, không gọi API.
- Tiền: `MoneyField` giữ `number | null` là số nguyên đồng (int64 ở máy chủ), chặn số âm, chữ, số thập phân, và quá 15 chữ số (tránh vượt 2^53).
- Thời gian: `DateRange` luôn là giờ Việt Nam (UTC+7), đổi sang ISO có `+07:00`, không phụ thuộc múi giờ máy.
- Khóa bấm lại: ô, nút tải ảnh khóa khi `disabled`; việc tải thật là của màn gọi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tiền: nhóm dấu chấm, chỉ chữ số, không âm, ≤15 chữ số | `fieldFormat.test.ts` "tiền" (3 ca); `Fields.test.tsx` MoneyField (4 ca) | `cd console && npx vitest run src/ui` | 13 tệp, 141 test qua (trước khi thêm mục gallery) |
| SĐT: +84/dấu cách/chấm → số liền, hiện nhóm 4-3-3, lỗi có cách sửa | `fieldFormat.test.ts` "số điện thoại"; `Fields.test.tsx` PhoneField (2 ca) | như trên | qua |
| SearchField debounce 0,3 s, ✕ và Enter tìm ngay, gỡ khỏi trang hủy lượt chờ | `Fields.test.tsx` SearchField (4 ca, đồng hồ giả) | như trên | qua |
| HV26 kiểm lỗi khi rời ô; lỗi máy chủ hiện ngay; sửa đúng hết lỗi | `Fields.test.tsx` TextField "HV26…", "bắt buộc…", "lỗi từ máy chủ…"; `Combobox.test.tsx` "bắt buộc: rời ô…"; `DateFields.test.tsx` min/max, bắt buộc, "Đến sớm hơn Từ" | như trên | qua |
| Select: mũi tên trong ô, trên 7 mục thì có tìm | `Fields.test.tsx` Select (3 ca) | như trên | qua |
| Combobox: tìm không dấu, bàn phím, thêm mới, không trùng mới | `Combobox.test.tsx` Combobox (8 ca) | như trên | qua |
| MultiSelect: thẻ ×, Backspace, thêm nhãn mới | `Combobox.test.tsx` MultiSelect (3 ca) | như trên | qua |
| Checkbox/Radio/Switch/Segmented: bấm, bàn phím, khóa, busy | `Choice.test.tsx` (10 ca) | như trên | qua |
| DateField, DateRange giờ VN (+07:00), nút Hôm nay/7 ngày/Tháng này đúng cả khi máy ở múi khác | `fieldFormat.test.ts` "khoảng ngày giờ Việt Nam" (3 ca); `DateFields.test.tsx` (8 ca) | như trên | qua |
| FileDrop/ImageUpload: loại, dung lượng, kéo thả, khóa, ảnh bìa, tiến độ, đổi thứ tự bằng nút | `FileDrop.test.tsx` (9 ca) | như trên | qua |
| Trang Bộ component có mục "2. Ô nhập" | `ComponentGallery.test.tsx` "vẽ đủ 5 mục" | `npx vitest run src/screens/bo-component src/ui src/lint-guard.test.ts` | 16 tệp, 152 test qua |
| Cổng tĩnh (jscpd, prettier, tsc, eslint, vitest console) | — | ci-task (từ xa, github) | CI-TASK XANH, run 46236116718 (hai lượt trước đỏ vì jscpd mã lặp và prettier; đã gộp phần chung vào `Field.tsx` `useField`/`FieldBox`, `Combobox.tsx` `useComboNav`/`ComboInput`) |
| Kiểu và lint | — | `npx tsc --noEmit`; `npx eslint src/ui src/screens/bo-component` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task 567 không có trong tệp PLAN; phạm vi lấy từ dòng C2 của bảng đề xuất UI 29/11 và mockup `docs/mockups/ux-2911/bo-component.html` mục 2. Có thêm mục "2. Ô nhập" ở trang Bộ component (Task 562) để soát mắt; không đổi gì khác của 562.

## E2E viết sẵn, chưa chạy

Không có (chủ shop 28/11: không Playwright cho CRM; màn kiểm bằng vitest + tsc + eslint).

## Quyết định thay chủ shop

- QĐ-567-1: đổi thứ tự ảnh bằng nút ◀ ▶ (có tên đọc được, dùng được bàn phím và điện thoại), không làm kéo thả đổi chỗ. Vì: mockup chỉ nói "kéo để đổi thứ tự"; nút an toàn hơn cho trợ năng, dễ thêm kéo thả sau. Phương án khác: thêm kéo thả bằng HTML5 DnD (để task màn Sản phẩm M4 nếu chủ shop muốn).
- QĐ-567-2: DateRange dùng ô `datetime-local` gốc của trình duyệt cộng ba nút Hôm nay / 7 ngày / Tháng này; chưa có lịch hai tháng tự vẽ và chưa có nút "Tùy chọn" (hai ô tự nhập đã là tùy chọn). Giờ hiển thị đúng chữ "Giờ Việt Nam (UTC+7)" và `onIsoChange` trả ISO `+07:00`. Phương án khác: tự vẽ lịch (nặng, thêm thư viện hoặc nhiều mã).
- QĐ-567-3: SĐT lưu số liền dạng 0xxxxxxxxx (đổi +84 thành 0); chỉ kiểm 10 số bắt đầu bằng 0 (SĐT bàn, số nước ngoài chưa hỗ trợ). Spec chưa nói khác; đổi quy tắc ở một chỗ `fieldFormat.phoneError`.
- QĐ-567-4: Select tự thành ô có tìm khi trên 7 lựa chọn (đúng mockup); bản ≤7 dùng `<select>` gốc để điện thoại mở bộ chọn của hệ điều hành.
- QĐ-567-6 (sau review vòng 1): ô tiền chặn CHỮ DÁN (onPaste, `isPasteableMoney`) không đúng kiểu "1800000" / "1.800.000" (vd. "1800000.50", "1,5") thay vì bỏ dấu rồi nhân giá lên; gõ phẩy bị bỏ; còn mọi thao tác gõ, xóa, bôi đen rồi thay đều nhận (dấu chấm coi là dấu nhóm nghìn kiểu Việt, chữ cái và dấu trừ bị bỏ). Không hỗ trợ số thập phân (tiền là số nguyên đồng). Hạn chế đã biết: kéo thả chữ vào ô hoặc tự điền của trình duyệt không qua onPaste. `FileDrop.maxFiles`: thả quá chỗ còn lại thì nhận đủ chỗ, phần dư bị từ chối kèm lý do; một tệp mỗi lần cũng báo tệp dư. Mục khóa (disabled) của Combobox/MultiSelect không chọn được bằng Enter.
- QĐ-567-5: HV26 làm bằng hook `useBlurError`: lỗi tại chỗ chỉ hiện sau lần rời ô đầu tiên rồi cập nhật theo từng lần sửa; lỗi từ máy chủ (`error`) hiện ngay. Màn gọi cần gọi kiểm cả form lúc bấm Lưu (task M sẽ nối với FormDialog của C3).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (vòng 3)

- Vòng 1 CẦN SỬA: Enter chọn được mục disabled ở Combobox/MultiSelect; ô tiền bỏ dấu thập phân rồi nhân giá; ImageUpload `max` không chặn thả quá chỗ. Đã sửa, có test (`Combobox.test.tsx` "mục bị khóa", `fieldFormat.test.ts`, `FileDrop.test.tsx` "thả nhiều hơn chỗ còn lại").
- Vòng 2 CẦN SỬA: luật đoán theo độ dài chặn sửa nhiều ký tự ở ô tiền. Đã sửa: onChange nhận mọi thao tác sửa (chỉ từ chối dấu phẩy và quá 15 chữ số), chữ dán kiểm ở onPaste bằng `isPasteableMoney`.
- Vòng 3 ĐẠT, không phát hiện phải sửa. Ghi chú: kéo thả chữ hay tự điền của trình duyệt không qua onPaste (đã ghi ở QĐ-567-6); Backspace ngay sau dấu chấm nhóm có thể làm con trỏ kẹt (trải nghiệm, không sai dữ liệu).
