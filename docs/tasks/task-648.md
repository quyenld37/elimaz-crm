# Task 648 — UI ux-2911 UI-DON đợt 2

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (đợt UI/UX ux-2911, mục UI-DON của `trien-khai-ui-2911.md`; mockup `nhom-don.html` D5, D12–D14 nhánh `mockup/ux-2911-30-11`). Nhánh gốc `ui-2911`, đã gộp `ui-2911` một lần (có 639, 640). Điều kiện "M1–M5 đóng" được miễn. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không áp dụng — chỉ sửa console (TypeScript), không chạm Go. Ký hiệu TS: `labels.ts` bỏ `ORDER_GROUPS`, `groupOf`, `groupCounts`, `attentionByGroup`, `CANCEL_CHIP` (mọi chỗ dùng nằm trong `OrderList.tsx` + `labels.test.ts`, đã sửa; không file nào khác nhập), thêm `GROUP_KEYS`, `GROUP_TEXT`, `findGroup`, `CANCEL_KIND_TEXT`; `rowChip` thêm tham số tùy chọn `cancelKind` (4 chỗ gọi: OrderList, OrderDetail, OrderQuickView, DuplicatePairs — chữ ký tương thích). `orderRules.sameAddressInput` mới (1 chỗ dùng: AddressFields). `OrderPage` đọc `?khach=`.
- Gói phụ thuộc ngược: không áp dụng (không có gói Go đổi).
- Operation OpenAPI bị chạm: không đổi hợp đồng. Dùng `countOrders` (trường `groups`, `cancelKinds` của Task 635), `listOrders` (`cancelKind` của dòng), `getCustomer`, `listCustomers` có sẵn.
- Chỗ dùng trên màn hình: /don (OrderList: thanh nhóm, nhãn con, chip hủy, cột Phụ trách, mã đơn), /don/moi (OrderPage, OrderForm, AddressFields, CouponField), và OrderForm dùng lại ở khung hộp chat (inbox/side-panel/OrderPanel) và sửa đơn (thanh lưu mới cũng hiện ở đó).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/don`, `src/screens/len-don`, `src/screens/khach`; `npx tsc --noEmit`; eslint tệp đổi; `npm run check-ui` cho /don và /don/moi ở 1512/1280/390. Không Playwright e2e, không tests/e2e. ci-task một lần ở cuối.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` là danh mục Go, không áp dụng; đọc `console/src/ui/index.ts` (ActionBar, Select, Notice, DataTable, Tabs). Tìm "sameAddress" (có bản riêng tư của `orderRules.ts` so địa chỉ đơn với địa chỉ khách, khác mục đích: chuẩn hóa SĐT) → thêm `sameAddressInput` so hai ô nhập.
- Dùng lại / viết mới vì: dùng `ActionBar` (thanh dính đáy, thay hai thẻ nút), `Select` (ô chọn địa chỉ), `Notice`. Không thêm thành phần vào `ui/`.

## Soát thiết kế

- 5.x (khớp kiến trúc): không áp dụng cho máy chủ — chỉ đổi cách trình bày; nguồn nhóm/nhãn/loại hủy chuyển về máy chủ (Task 635) đúng "nguồn duy nhất"; không thêm đường gọi API ngoài `getCustomer`/`listCustomers` (đọc) cho `?khach=`.
- 6.x (đồng thời): ba nút lưu giữ nguyên hợp đồng (khóa chống trùng, gửi lại an toàn, cùng điều kiện khóa nút); thanh lưu chỉ đổi chỗ đặt. Danh sách đơn không gọi `listOrders` khi chưa biết nhãn của nhóm (tránh trả mọi đơn dưới tab nhóm). Chọn địa chỉ đã lưu không ghi gì lên máy chủ; địa chỉ gửi đi vẫn lấy từ ô nhập như cũ.
- Quyền: giữ nguyên (`order.create` + `customer.read`, `catalog.read`, `order.read` của route).

## Quyết định thay chủ shop

- QĐ-648-a (nhãn con đỏ): máy chủ chỉ trả `attention` theo NHÓM, chưa theo từng nhãn, nên bảng `ATTENTION` (4 nhãn) còn ở màn để tô đỏ số của nhãn con; câu "Nhãn có số đỏ…" lấy `attention` của máy chủ. Phương án khác: thêm trường theo nhãn ở máy chủ (ngoài phạm vi UI-DON). Ghi vào "Việc phát hiện thêm".
- QĐ-648-b (chi tiết đơn): `getOrder` chưa trả `cancelKind`; chi tiết và xem nhanh suy loại hủy từ `cancelReason` + `cancelledViaCarrier` đúng bảng QĐ-635-2 (hàm `deriveCancelKind` 4 dòng), danh sách dùng `cancelKind` của máy chủ. Bảng gộp `CANCEL_CHIP` (7 dòng) đã xóa.
- QĐ-648-c (danh sách khi chưa có số đếm): nhóm cần nhãn từ `countOrders`, nên danh sách của nhóm chờ số đếm (đang tải); số đếm hỏng thì hiện lỗi kèm "Thử lại" (đếm lại), không tải mọi đơn. "Tất cả" không phụ thuộc số đếm. Số đếm giữ bản cũ khi đổi bộ lọc (`keepPreviousData`) để tab không nháy.
- QĐ-648-d (D14): khách có địa chỉ đã lưu → ô chọn "Địa chỉ giao" tự điền địa chỉ MẶC ĐỊNH khi ô nhập còn trống (theo mockup: ô chọn có sẵn một địa chỉ); đã có chữ nhân viên gõ, địa chỉ từ tin nhắn hoặc địa chỉ của đơn đang sửa (kể cả trùng địa chỉ đã lưu) thì giữ nguyên và mở sẵn các ô ("Nhập địa chỉ khác"). Đổi sang khách không có địa chỉ đã lưu (hoặc bỏ khách) thì địa chỉ do ta tự điền cho khách trước bị xóa (reviewer lượt 1). "Nhập địa chỉ khác" xóa trắng 4 ô để nhập mới. Sửa đơn (đã có địa chỉ) mở sẵn các ô. Khách mới/chưa có địa chỉ: các ô mở sẵn, không có ô chọn. Phương án khác: không tự điền (nhân viên phải chọn) — chậm hơn, bỏ.
- QĐ-648-e (D12): thanh lưu dùng `ActionBar` ở cuối form (sticky đáy trang); ghi chú trái "Thu hộ (COD) … · n món"; thứ tự nút Lưu nháp, Lưu (mới), Lưu và xác nhận (nút chính bên phải); câu giải thích và lý do khóa nút vẫn ở thẻ bên phải. Sửa đơn: một nút "Lưu thay đổi/Lưu và xác nhận" trên cùng thanh.
- QĐ-648-f (`?khach=`): nhận id hồ sơ (Task 640 gửi `rootId`) hoặc mã KH; hồ sơ không có → báo "Không mở được khách …" và form để trống; hồ sơ đã gộp → lên đơn cho hồ sơ gốc.
- QĐ-648-g (D5): giữ lại — thành phần nhấn lâu chọn nhiều của Task 646 chưa vào `ui-2911` (đang làm ở worktree riêng, chưa commit); không tự chế trong màn. D13 (nút "?"): Task 643 chưa vào `ui-2911`; dãy phím tắt và thẻ "Phím tắt" giữ nguyên tới khi 643 có nút "?" ở thanh trên.
- QĐ-648-h (cột tên cắt "…"): nguyên nhân bảng rộng 2.450px trong dữ liệu khó là mã đơn 120 ký tự và tên người phụ trách 120 ký tự (cột tên khách đã cắt từ trước); thêm `.o-code` (tối đa 220px, nút cắt "…") và `.o-care` (180px, `title` đủ tên). Bảng còn cuộn ngang trong khung ở 390 (944px) là do số cột của `DataTable`, ngoài phạm vi (ui/).
- QĐ-648-i (ô thiếu chữ gợi ý ở Lên đơn): bộ kiểm báo 5 ô; thêm placeholder ví dụ thật cho Người nhận, SĐT người nhận, Số nhà đường, Mã giảm giá, Ghi chú cho hãng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (1) Danh sách dùng nhóm máy chủ: tên 6 nhóm, tổng/attention/nhãn con từ `groups`; nhãn gửi `listOrders` = nhãn của nhóm máy chủ; không gọi danh sách trống | `labels.test.ts` "6 nhóm Nhanh…", `OrderList.test.tsx` "nhãn con của nhóm … lấy từ nhóm máy chủ trả" + 6 test nhóm có sẵn | `npx vitest run src/screens/don` | 14 tệp / 422 test qua (cả `len-don`) |
| (1) Chip hủy theo `cancelKind` của máy chủ (4 loại); chi tiết suy cùng bảng; đủ 4 loại khớp enum `OrderCancelKind` của openapi | `labels.test.ts` "chip theo loại hủy…", `OrderList.test.tsx` "đơn hủy hiện theo lý do", "HVC hủy" | như trên | qua |
| (3) D12 ba nút lưu trên thanh dính đáy + COD/số món | `OrderForm.test.tsx` "D12: ba nút lưu…" + mọi test lưu cũ | `npx vitest run src/screens/len-don` | qua |
| (3) D14 ô chọn địa chỉ: tự điền mặc định, 4 ô ẩn, lưu đơn ngay; "Nhập địa chỉ khác" mở ô trống; khách mới mở sẵn; đổi khách xóa địa chỉ tự điền; chữ nhân viên gõ không bị đè | `OrderForm.test.tsx` 5 test "D14" | như trên | qua |
| (4) `?khach=<id>`, `?khach=<mã>`, không có hồ sơ, không có tham số | `OrderPage.test.tsx` 4 test | như trên | qua |
| (5) Bộ kiểm 634: /don và /don/moi | `npm run check-ui -- --route /don --route /don/moi --widths 1512,1280,390 --profiles kho` | xem "Báo cáo check-ui" | /don/moi: 3/3 lượt sạch; /don: 1512, 1280 sạch; 390 chỉ còn mục "soát" |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/screens/len-don src/screens/don` | 0 lỗi |

### Báo cáo check-ui (hồ sơ `kho`: 200 dòng, tên 120 ký tự, số lớn)

Trước khi sửa (`/don`): 1512px "div.ui-dt-scroll: nội dung 2453px, khung 1190px"; 1280px "nội dung 2453px, khung 958px"; 390px "div.ui-tabs: 869px/358px" và "div.ui-dt-scroll: nội dung 2465px, khung 356px".
Sau khi sửa:
```
== /don/moi · 1512px · kho · tiêu đề "Lên đơn"   ✓ không thấy lỗi
== /don/moi · 1280px · kho · tiêu đề "Lên đơn"   ✓ không thấy lỗi
== /don/moi · 390px  · kho · tiêu đề "Lên đơn"   ✓ không thấy lỗi
== /don · 1512px · kho · tiêu đề "Đơn hàng"       ✓ không thấy lỗi
== /don · 1280px · kho · tiêu đề "Đơn hàng"       ✓ không thấy lỗi
== /don · 390px  · kho · tiêu đề "Đơn hàng"
  [Khung cuộn ngang bên trong (soát)] 2 chỗ
    - div.ui-tabs "Nhóm đơn": nội dung 869px, khung 358px      (thanh nhóm tự cuộn: thiết kế của ui/Tabs)
    - div.ui-dt-scroll: nội dung 944px, khung 356px            (bảng cuộn trong khung của DataTable, không còn do tên dài)
```
Trước đó ở /don/moi (mọi hồ sơ): "[Ô thiếu chữ gợi ý] 5 chỗ" → 0 sau QĐ-648-i. Hồ sơ `rong`, `loi`, `khong-quyen` của /don: sạch ở 1512 và 1280; ở 390 chỉ còn thanh nhóm cuộn (soát).

## Test bị xóa hoặc tắt

Hai test cũ của `labels.test.ts` được thay (không tắt): "6 nhóm … phủ đủ 17 nhãn" và "số đếm theo nhóm cộng đúng" kiểm bảng gộp ở màn nay đã xóa → thay bằng test nhóm lấy từ máy chủ (`findGroup`); phần "chip dòng đơn" tách thành hai test, giữ mọi ca (kể cả lý do rỗng nay là "Khách hủy" theo QĐ-635-2 thay vì "Đã hủy").

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- D5 (nhấn lâu chọn nhiều) chờ Task 646 vào `ui-2911`; D13 (nút "?") chờ Task 643; khi có thì bỏ thẻ "Phím tắt" và dãy phím đầu trang ở `OrderPage`/`OrderForm`.
- Máy chủ: `getOrder` chưa trả `cancelKind`; `countOrders.groups[].attention` chỉ theo nhóm, chưa theo từng nhãn (màn còn bảng 4 nhãn đỏ).
- `OrderList` đổi bộ lọc vẫn không `resetSelection` khi đổi nguồn/người phụ trách/kỳ (có từ Task 638, chưa sửa vì ngoài phạm vi).
- `DataTable` ở 390px không có dạng thẻ: bảng đơn rộng 944px cuộn trong khung (ui/).

E2E viết sẵn, chưa chạy: không có (chủ shop cấm Playwright/e2e).

## Reviewer

Kết luận: ĐẠT (2 lượt). Lượt 1 CẦN SỬA: địa chỉ tự điền của khách cũ còn lại khi đổi sang khách không có địa chỉ đã lưu (đã sửa: effect xóa, thêm test) và QĐ-648-d lệch hành vi khi sửa đơn (đã sửa `appliedByUs`). Lượt 2 ĐẠT, không phát hiện. Tệp reviewer đã đọc toàn tệp: don/labels.ts, OrderList.tsx, len-don/AddressFields.tsx, OrderForm.tsx, OrderPage.tsx (lượt 1); AddressFields.tsx, OrderForm.test.tsx (phần D14) (lượt 2); diff: don.css, donTestkit.tsx, orderRules.ts, CouponField.tsx, orderTestkit.tsx, OrderList.test.tsx, labels.test.ts, OrderPage.test.tsx.
Ghi chú reviewer (không bắt sửa): chưa có test riêng cho sửa đơn trùng địa chỉ đã lưu mở sẵn ô; hai địa chỉ đã lưu giống hệt thì ô chọn nhảy sang "Nhập địa chỉ khác"; địa chỉ đã lưu thiếu tỉnh/xã phải chọn "Nhập địa chỉ khác" mới bổ sung được.
