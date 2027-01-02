# Plan phần Đối soát COD

Trạng thái: **bản 2, 30/12/2026, chờ chủ shop duyệt plan.** Chủ shop mở khóa 30/12 ("Chốt, viết plan"). Bản 1 (23/12,
duyệt 24/12) là bản khóa hết. Nội dung của Nhanh và phần chốt 30/12: `docs/luong-nhanh/doi-soat.md`. Giao diện:
`DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** hãng trả tiền thì biết trả đúng đơn nào, thiếu bao nhiêu, và đơn nào giao xong mà chưa trả.

## Chủ shop đã chốt (30/12)

| # | Điều | Chốt |
|---|---|---|
| 1 | Chỗ đặt | Đơn hàng → Đối soát COD, như Nhanh. Gỡ mục "Tiền COD" trên menu |
| 2 | Bốn màn Nhanh không có | Làm: xem và chốt, Lệch đối soát, Chưa chuyển tiền, Tiền phải hoàn khách |
| 3 | Quyền | Kế toán được nhập tệp và chốt; điều chỉnh vẫn chỉ chủ shop |
| 4 | Tệp nhập | Tệp mẫu của CRM (`elimaz_v1`), giống cách Nhanh dùng tệp mẫu riêng. Không cần tệp SPX |

Đã chốt từ 23/12, giữ nguyên: bỏ 5 tab dành cho đơn gửi qua Nhanh và sàn.

## Luồng

1. SPX trả tiền (thứ 2, 4, 6) → kế toán mở "Báo cáo dòng tiền" trên trang SPX, chép số vào tệp mẫu.
2. Đối soát → Thêm mới → chọn hãng, ngày, tệp → Import. Lúc này chưa ghi tiền gì.
3. Máy khớp từng dòng theo mã vận đơn, chia 5 nhóm. Kế toán xem các dòng lệch.
4. Chốt → tiền được ghi vào từng đơn. Chốt rồi không sửa; sai thì ghi điều chỉnh.
5. Dòng lệch nằm ở Lệch đối soát cho tới khi xử lý. Đơn giao xong quá hạn chưa có tiền nằm ở Chưa chuyển tiền.

## Tiến độ

Làn màn hình (dữ liệu giả):

- [ ] 1. Menu và khung màn bốn tab
- [ ] 2. Danh sách đối soát, nhập tệp
- [ ] 3. Xem, khớp và chốt một lần đối soát
- [ ] 4. Lệch đối soát
- [ ] 5. Chưa chuyển tiền
- [ ] 6. Tiền phải hoàn khách
- [ ] 7. Tự kiểm ở 1512 và 375 → gửi chủ shop chốt giao diện

Làn máy chủ (vùng tiền):

- [ ] 8. Bổ sung: lưu Ngày đối soát và Ghi chú; tải tệp mẫu; quyền cho kế toán
- [ ] 9. Nối API, chạy thử trọn luồng trên máy chủ thật

**Đang khóa:** Xuất dữ liệu; đổi số ngày quá hạn ở Cài đặt; nhắn hãng; đọc thẳng tệp hay API của SPX.

**Bỏ (chủ shop 23/12):** tab Đơn gửi qua Nhanh, Sàn TMĐT, Đã thanh toán, Đơn hàng đã thanh toán, Nợ cước.

---

## Việc 1. Menu và khung màn

**Mở từ đâu:** menu Đơn hàng → **Đối soát COD**, đứng cuối, trên Lịch sử sửa xóa. Cần `cash.cod.read`; không có thì ẩn.

**Hiện gì:** một màn, bốn tab: **Đối soát · Lệch đối soát · Chưa chuyển tiền · Tiền phải hoàn khách.** Tab Lệch đối soát
và Chưa chuyển tiền có số đếm khi lớn hơn 0. Mục "Tiền COD" và bốn dòng khóa của nó trên menu trái: gỡ.

**Bấm từng bước:** bấm tab đổi nội dung, đường dẫn đổi theo để gửi link được. Bốn đường dẫn cũ `/cod/statements`,
`/cod/statements/:id`, `/cod/discrepancies`, `/cod/overdue` mở đúng tab mới thay vì về Danh sách đơn.

**Khóa gì:** không có. **Khi lỗi:** thiếu quyền mà gõ thẳng đường dẫn → về Danh sách đơn.

**API và cách kiểm:** không cần API mới. Kiểm: tài khoản kế toán thấy mục; tài khoản CSKH không thấy; điện thoại thì bốn
tab thành thanh cuộn ngang.

## Việc 2. Danh sách đối soát, nhập tệp

**Mở từ đâu:** tab Đối soát.

**Hiện gì:**
- Bộ lọc như Nhanh: ID, ID đơn hàng, Mã vận đơn, Hãng vận chuyển, Ngày tạo.
- Nút **Thêm mới**; nút Xuất dữ liệu có ổ khóa.
- Cột như Nhanh: ID, Ngày thanh toán, Số đơn hàng, Phí vận chuyển, Hãng vận chuyển, Số tiền, Ghi chú, Người tạo. CRM
  thêm cột **Trạng thái**: Đang đọc tệp, Tệp lỗi, Chờ chốt, Đã chốt.
- Dòng **Tổng** ghim ở đáy bảng: tổng Phí vận chuyển, tổng Số tiền của các dòng đang lọc.
- Điện thoại: mỗi lần đối soát một thẻ.

**Bấm từng bước:**
1. Thêm mới → popup: dòng "Tải tệp mẫu"; Ngày đối soát; Hãng vận chuyển (chỉ hãng shop đang nối, một hãng thì chọn sẵn);
   File Excel (`.xlsx`, `.csv`, tối đa 10 MB); Ghi chú; nút **Import**.
2. Import → popup đóng, dòng mới hiện ở đầu bảng với trạng thái Đang đọc tệp → đọc xong tự đổi sang Chờ chốt.
3. Bấm một dòng → mở việc 3.

**Khóa gì:** Xuất dữ liệu.

**Khi lỗi:** tệp đã nhập rồi → "Tệp này đã nhập ngày …", kèm link tới lần đó. Tệp sai → trạng thái Tệp lỗi, bấm vào thấy
dòng nào, cột nào sai và cần sửa gì. Sai đuôi tệp, quá 10 MB → đỏ dưới ô, chưa gửi đi. Mất mạng lúc tải tệp → giữ nguyên
form, nút Thử lại.

**API và cách kiểm:** `createUpload`, `completeUpload` (mục đích `cod_statement`), `importCodStatement`,
`listCodStatements`, `countCodStatements`. Thiếu ở máy chủ: Ngày đối soát, Ghi chú, tệp mẫu (việc 8). Kiểm: tệp 500
dòng; tệp trùng; tệp thiếu cột `ma_van_don`; ngày viết `30/12/2026` và `2026-12-30`; 0 dòng; hơn một trang.

## Việc 3. Xem, khớp và chốt

**Mở từ đâu:** bấm một dòng ở việc 2. Mở bằng khung to trên danh sách.

**Hiện gì:**
- Đầu khung: hãng, ngày đối soát, người nhập, ghi chú, trạng thái.
- Năm ô nhóm, bấm để lọc bảng: **Khớp · Lệch tiền · Ngoài hệ thống · Trùng · Chỉ có phí**, mỗi ô có số dòng và tổng tiền.
- Bảng: Mã vận đơn, Đơn hàng, Tiền phải thu, Tiền hãng trả, Lệch, Phí, Thực nhận. Dòng lệch chữ đỏ ở cột Lệch.
- Dòng tổng ở đáy: tổng Thực nhận sẽ ghi sổ.
- Nút **Chốt** (cần `cash.statements.confirm`; không có quyền thì ẩn nút).

**Bấm từng bước:**
1. Bấm ô Lệch tiền → xem từng dòng; bấm mã đơn → mở chi tiết đơn tại chỗ.
2. Chốt → hỏi lại: "Ghi 12.450.000đ vào 86 đơn. 3 dòng lệch sẽ chuyển sang Lệch đối soát. Chốt rồi không sửa được."
   → Chốt → trạng thái Đã chốt, toast có link tới Lệch đối soát nếu có dòng lệch.

**Khóa gì:** sửa tay từng dòng (sai thì sửa tệp và nhập lại, hoặc điều chỉnh ở việc 4); bỏ chốt.

**Khi lỗi:** số liệu đổi từ lúc mở tới lúc chốt → "Số liệu vừa đổi, xem lại trước khi chốt", bảng tải lại. Bấm Chốt hai
lần → chỉ ghi một. Lần đối soát đã chốt → không còn nút Chốt.

**API và cách kiểm:** `getCodStatement`, `confirmCodStatement`. Kiểm: đủ 5 nhóm; chốt hai lần; đơn giao một phần; tệp
chỉ toàn dòng khớp; tệp chỉ toàn dòng ngoài hệ thống (không cho chốt, ghi rõ vì sao).

## Việc 4. Lệch đối soát

**Mở từ đâu:** tab Lệch đối soát. Nhanh không có màn này; máy chủ CRM có sẵn.

**Hiện gì:** ba loại, chọn bằng nút lọc: **Lệch tiền · Còn thiếu chưa về · Tiền về rồi đơn mới hoàn.** Cột Đơn, Mã vận
đơn, Hãng, Phải thu, Đã trả, Lệch, Từ lần đối soát. Trên bảng có một dòng kết quả máy tự đối chiếu đêm qua: "Đêm 29/12:
khớp" hoặc "phát hiện 2 chỗ lệch", bấm để xem.

Dòng Lệch tiền chỉ có sau khi lần đối soát đã chốt.

**Bấm từng bước:** mở dòng → chọn cách điều chỉnh (máy chủ có hai cách: đảo lại, chuyển) → **Xem trước** số sẽ đổi → gõ lý do → **Ghi điều chỉnh**. Dòng cũ còn
nguyên, thêm dòng điều chỉnh. Nút Ghi điều chỉnh cần `cash.adjust`; kế toán chỉ xem.

**Khóa gì:** điều chỉnh nhiều dòng một lượt.

**Khi lỗi:** số đổi sau khi xem trước → bắt xem trước lại. Thiếu lý do → đỏ dưới ô. Không có dòng nào → "Không có khoản
lệch nào", không vẽ bảng rỗng.

**API và cách kiểm:** `listCodDiscrepancies`, `previewCodAdjustment`, `createCodAdjustment`, `listReconcileFindings`.
Kiểm: thiếu 1.000đ; thừa tiền; hoàn sau khi đã trả tiền; tài khoản kế toán không thấy nút Ghi điều chỉnh.

## Việc 5. Chưa chuyển tiền

**Mở từ đâu:** tab Chưa chuyển tiền.

**Hiện gì:** một dòng tổng trên bảng: "Hãng đang giữ 8.240.000đ của 31 đơn quá hạn". Cột Đơn, Mã vận đơn, Hãng, Ngày
giao, Tiền, Quá mấy ngày. Xếp quá hạn lâu nhất lên trên.

**Bấm từng bước:** chỉ xem; bấm đơn mở chi tiết tại chỗ.

**Khóa gì:** đổi số ngày quá hạn ở Cài đặt (dùng số mặc định của máy chủ); nhắn hãng.

**Khi lỗi:** không có đơn nào → "Không có đơn nào quá hạn chuyển tiền".

**API và cách kiểm:** `listCodOverdue`. Kiểm: đúng ngày hạn; quá 30 ngày; đơn vừa được chốt tiền biến khỏi danh sách.

## Việc 6. Tiền phải hoàn khách

**Mở từ đâu:** tab Tiền phải hoàn khách. Hoàn ở từng phiếu trả đã có trong Đơn hàng; đây là danh sách gom chung.

**Hiện gì:** lọc Trạng thái (Chưa hoàn, Đã hoàn, Đã bỏ). Cột Đơn, Khách, Lý do (hủy đơn, khách trả hàng, đổi hàng,
giao một phần, thu thừa), Phải hoàn, Đã hoàn, Trạng thái.

**Bấm từng bước:** mở dòng → **Ghi đã hoàn** (gõ số tiền và mã tham chiếu, ví dụ mã chuyển khoản) hoặc **Bỏ** kèm lý do.
Ghi đã hoàn: chủ shop, kế toán. Bỏ: chỉ chủ shop. CRM chỉ ghi sổ, **không tự chuyển tiền.**

**Khóa gì:** không có.

**Khi lỗi:** hoàn quá số còn phải trả → chặn, ghi số còn lại. Bấm hai lần → chỉ ghi một. Người khác vừa ghi → tải lại.

**API và cách kiểm:** `listRefundObligations`, `countRefundObligations`, `payRefundObligation`, `waiveRefundObligation`.
Kiểm: hoàn hai lần; hoàn một phần rồi hoàn nốt; bỏ thiếu lý do.

## Việc 7. Tự kiểm, gửi chủ shop chốt

Xem cả 6 việc ở 1512 và 375 với: 0 dòng, hơn một trang, mã vận đơn dài, tệp lỗi, lần đối soát đã chốt, tài khoản kế toán,
tài khoản chủ shop. Gói ảnh vào `bang-chung/doi-soat/`.

## Việc 8. Máy chủ bổ sung (vùng tiền)

Plan kỹ thuật: `ky-thuat/doi-soat-may-chu.md` (4 pull request, DS-1 đến DS-4); có test, qua `reviewer`.

- Thêm Ngày đối soát và Ghi chú vào một lần nhập (`importCodStatement`, `listCodStatements`, `getCodStatement`).
- Tải tệp mẫu `elimaz_v1` (`.xlsx`, có sẵn dòng tiêu đề và một dòng ví dụ).
- Nhóm quyền mặc định của Kế toán thêm `cash.statements.import`, `cash.statements.confirm`. `cash.adjust` giữ cho chủ
  shop. Cập nhật `docs/quyen.md` và `phan-quyen-bang-khop.md`.
- Lọc danh sách theo ID đơn hàng và Mã vận đơn nếu `listCodStatements` chưa có.

## Việc 9. Nối API, chạy thử trọn luồng

Trên máy chủ thật, bằng đơn thử qua SPX thử:
1. Tải tệp mẫu → điền 5 dòng: 3 khớp, 1 thiếu 1.000đ, 1 mã vận đơn lạ → Import → đủ nhóm Khớp, Lệch tiền, Ngoài hệ thống.
2. Chốt bằng tài khoản kế toán → 3 đơn ghi nhận đã có tiền; dòng lệch sang tab Lệch đối soát.
3. Chủ shop ghi điều chỉnh dòng thiếu 1.000đ → dòng biến khỏi Lệch đối soát.
4. Nhập lại đúng tệp đó → báo đã nhập.
5. Một đơn giao xong chưa có trong tệp nào, quá hạn → hiện ở Chưa chuyển tiền.
6. Một phiếu trả hàng có tiền phải hoàn → Ghi đã hoàn → trạng thái Đã hoàn.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Trang "Báo cáo dòng tiền" của SPX có nút xuất Excel không | Dùng tệp mẫu. Có tệp xuất thì chủ shop gửi một tệp (xóa tên, SĐT khách), mở việc riêng để CRM đọc thẳng |
| Tệp mẫu của Nhanh có những cột nào | Chưa tải. Không cần để làm, vì CRM dùng tệp mẫu riêng |
| Bốn tab trong một màn hay bốn mục menu | Tạm: một mục menu "Đối soát COD", bốn tab bên trong, để menu Đơn hàng gọn như Nhanh |
