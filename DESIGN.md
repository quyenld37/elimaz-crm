# DESIGN.md: giao diện CRM ELIMAZ

Đích đến: **đẹp, hiện đại, nhanh, dễ dùng**. Tệp này chỉ giữ điều ảnh hưởng tới ba thứ đó. Chỗ nào không ghi thì người
làm tự chọn cách đơn giản và đẹp nhất. Mẫu nhìn được: màn Đơn hàng (`console/src/screens/don/`). Biến màu, cỡ chữ:
`console/src/shared/khung/theme.css`, chỗ duy nhất có mã màu.

## Xem và kiểm màn

- Chạy với dữ liệu giả: `cd console && npm run dev:gia` (cổng 5163).
- Thử tên dài, danh sách trống, lỗi. Chưa đẹp thì sửa tiếp, chưa gửi.
- Không cần test giao diện. Chỉ viết test cho phần tính toán và gửi dữ liệu (tiền, đơn, tồn).

## 1. Màu: bộ 2 "Xanh dương trong"

Đặt tên theo việc, không theo màu. Code chỉ dùng tên ở cột trái (lớp Tailwind `bg-<tên>`, `text-<tên>`, `border-<tên>`).

| Tên (biến CSS) | Mã | Dùng cho |
|---|---|---|
| `primary` | #2563EB | Nút đặc, số đếm cần chú ý, thẻ đang chọn, viền ô đang gõ |
| `primary-strong` | #1D4ED8 | Chữ bấm được (mã đơn, SĐT, liên kết), mục menu đang chọn |
| `primary-soft` | #EFF6FF | Nền dòng đã tích, nền mục menu đang chọn |
| `page` | #F8FAFC | Nền trang, sau các khối |
| `background`, `card` | #FFFFFF | Khối, bảng, form, menu |
| `muted` | #F1F5F9 | Nền phụ: tiêu đề bảng, chip lọc, ô chỉ đọc |
| `border` | #E2E8F0 | Đường kẻ bảng, viền khối |
| `input` | #CBD5E1 | Viền ô nhập, ô chọn, ô tích |
| `foreground` | #0F172A | Chữ chính, tiêu đề, số tiền |
| `foreground-mid` | #334155 | Chữ vừa: tiêu đề cột, nhãn ô, menu |
| `muted-foreground` | #64748B | Chữ phụ: giờ, nguồn, địa chỉ, gợi ý |
| `logo` | #0F172A | Ô chữ M. Thương hiệu ELIMAZ giữ đen trắng |
| `destructive` | #C01C1C | Lỗi, xóa |

**Tỉ lệ 60 – 30 – 10.** 60% trắng, 30% xám (nền, viền, chữ phụ), 10% xanh.

**Màu chính chỉ ở 6 chỗ:**
- nút đặc;
- mục đang chọn ở menu và tab;
- viền ô đang gõ;
- số đếm cần chú ý;
- cột biểu đồ của hôm nay;
- chữ bấm được.

**Màu chính không bao giờ ở:** nền trang, đầu khối, tiêu đề khối, tiêu đề cột, cả dòng bảng, biểu tượng trang trí, chữ thường.

**Màu mang nghĩa (nhãn trạng thái).**
- Mỗi sắc có 4 biến `st-<sắc>-bg | line | fg | dot`. Chữ trên nền đã đo, đạt từ 4,5:1 trở lên.
- Chỉ nhãn **Mới** màu xanh dương, nền đặc chữ trắng như Nhanh (chủ shop 25/12/2026). Nhãn khác không dùng xanh dương.
- **% tăng so kỳ trước:** `up` #16A34A, 13px đậm, luôn kèm mũi tên (chủ shop 25/12/2026: cần nổi bật). Tương phản 3,3:1, dưới mức
  4,5:1 của chữ nhãn, nên không dùng cho chữ khác. % giảm dùng `st-red-fg`.
- Nhãn chỉ vẽ bằng `StatusBadge` (`shared/khung/status.tsx`), không màn nào tự chọn sắc.

| Sắc | Nghĩa | Trạng thái đơn |
|---|---|---|
| blue | Đơn vừa vào, chưa ai xử lý | Mới |
| violet | Đang nhặt hàng ở kho | (không dùng cho đơn) |
| amber | Chờ người trong shop duyệt, cần chú ý | Chờ duyệt giảm giá; "Lưu ý" |
| fuchsia | Chờ khách trả lời | Chờ khách |
| orange | Kẹt, cần xử lý | Hết hàng, Xin hủy; số giảm giá |
| sky | Đang ở kho | Đã xác nhận, Đang đóng gói, Đã đóng gói |
| teal | Đang ở hãng | Đang gửi, Chờ lấy hàng, Đang giao |
| green | Xong, tốt | Thành công; số tiền thu; "Thành công" |
| red | Mất tiền, xử lý ngay | Giao lỗi, Đang hoàn, Đã hoàn; số âm; "Lỗi" |
| gray | Đã đóng hoặc chưa bắt đầu | Nháp, Đã hủy |

**Thanh toán** là nhãn riêng, đặt ở cột riêng, không gộp với trạng thái đơn:
- COD: gray;
- Đã cọc: sky;
- Đã trả đủ: green.

## 2. Chữ

Font **Be Vietnam Pro** 400–700 (`@fontsource/be-vietnam-pro`). Mọi chữ thuộc một trong 9 vai dưới đây. Không đặt cỡ hay
độ đậm khác.

| Vai | Lớp | Cỡ / dòng | Đậm | Dùng cho |
|---|---|---|---|---|
| Số lớn | `text-big` | 28 / 36 | 700 | Tổng tiền đơn, số trên thẻ số liệu |
| Tiêu đề trang | `text-2xl` | 24 / 32 | 700 | Mỗi màn một cái, trên cùng bên trái |
| Tiêu đề khối | `text-base` | 16 / 24 | 600 | Đầu mỗi thẻ: Khách hàng, Sản phẩm, Thanh toán |
| Tiêu đề cột, nhãn ô | `text-small` | 13 / 20 | 600, màu `foreground-mid` | Hàng tiêu đề bảng, nhãn trên ô nhập |
| Chữ nhấn | `text-sm` | 14 / 20 | 600 | Mã đơn, tên khách, số tiền trong bảng |
| Chữ thường | `text-sm` | 14 / 20 | 400 | Nội dung bảng, form, mô tả |
| Nút, menu | `text-sm` | 14 / 20 | 500 | Chữ trên nút, mục menu, tab |
| Chữ phụ | `text-xs` | 12 / 16 | 400, màu `muted-foreground` | Giờ, nguồn, địa chỉ, mã sản phẩm |
| Nhãn trạng thái | `text-xs` | 12 / 16 | 600 | Trong viên nhãn |

- **Bốn độ đậm, mỗi độ một việc:** 400 để đọc, 500 cho nút, 600 để nhấn, 700 chỉ cho tiêu đề trang và số lớn.
- **Chữ nhỏ nhất 12px.**
- **Khoảng cách dòng ít nhất 1,4 lần cỡ chữ**, vì dấu tiếng Việt cao.
- **Mọi con số dùng `tabular-nums`**: tiền, SĐT, mã, số lượng. Tiền canh phải, chữ "đ" nhạt hơn số.
- **Không viết hoa cả chữ, không in nghiêng.**
- **Mỗi khối chỉ một thứ to nhất.** Chữ từ 24px trở lên dùng `tracking-tight`.
- Tên sản phẩm tối đa 2 dòng (cột hẹp trong bảng: 3 dòng, để không mất màu và size ở cuối tên), tên khách 1 dòng, dài thì cắt "…" (`truncate`).

## 3. Bố cục và cảm giác

- **Khoảng cách:** 4, 8, 12, 16, 24, 32px. Thứ liên quan đặt gần nhau, các khối cách nhau 24px.
- **Bo góc:** nút và ô nhập 8px, thẻ 12px, ngăn kéo 16px, nhãn tròn hẳn.
- **Độ nổi:** thẻ chỉ có viền. Chỉ menu, hộp thoại, thông báo mới có bóng.
- **Mỗi màn một việc chính:** một nút đặc, nằm góc phải trên (điện thoại: ghim đáy, cao 44px). Việc ít dùng gom vào "Thêm".
- **Chuyển động:** 150–200ms khi mở, đóng. Không nảy.
- **Biểu tượng:** Lucide, đi kèm chữ. Không có gì chỉ hiện khi trỏ chuột. Không phím tắt.
- **Điện thoại (dưới 768):** thẻ thay bảng, chi tiết mở ngăn kéo từ dưới. Không cuộn ngang cả trang.
- **Kho hàng, dưới 1000px:** danh sách phiếu, kiểm kho đã đổi sang thẻ, vì menu trái còn mở thì bảng bị che cột tiền (chủ shop chốt 25/12/2026).
- **Máy tính:** hẹp lại thì bỏ cột ít dùng trước, không bóp chữ.
- **Danh sách cao vừa màn (máy tính):** khối ngoài cùng dùng `md:h-0 md:grow`, không `md:h-svh`; băng "Mất kết nối" hiện
  thì bảng co lại, chân bảng vẫn thấy.

## 4. Nhanh và rõ

- Đang tải: `Skeleton`, không vẽ như "0 đơn". Bấm nút thì phản hồi ngay (vòng quay, khóa nút).
- Trống: một câu và nút sang việc tiếp theo. Lỗi: một câu dễ hiểu và nút Thử lại.
- Danh sách dài thì phân trang. Bộ lọc và đơn đang mở nằm trong đường link; chữ tìm thì không (có thể là SĐT).
- **Mỗi thao tác xong đều có toast**, cả khi lỗi, màu theo trạng thái: xanh lá thành công, đỏ thất bại (kèm lý do, 10 giây), vàng cảnh báo
  hoặc mới xong một phần, xanh trời đang chờ bên khác trả lời. Màu đặt một chỗ ở `Layout.tsx`; lỗi gọi `failToast`. Lỗi vẫn ghi cạnh ô.
- Hộp hỏi lại chỉ dùng cho hủy đơn, gửi hãng, xóa, và "Đã in xong phiếu chưa?" sau khi in đơn (chủ shop 01/01/2027).
- Form: nhãn trên ô, lỗi đỏ dưới ô nói cách sửa, nút Lưu bên phải. **Mọi ô nhập, ô chọn đều có placeholder** nói cần nhập
  gì (VD: 300). Ô chọn luôn có mũi tên xuống, kể cả ô gõ để tìm trong danh sách.
- **Popup, toast, hộp xác nhận, menu không được sơ sài:** có biểu tượng, màu theo loại việc, phân cấp chữ rõ, nút chính nổi nhất.
- **Popup** ghép từ `Popup`, `PopupBody`, `PopupFooter` của `shared/khung`: biểu tượng màu theo loại việc (xanh: làm tiếp, vàng: cảnh
  báo, đỏ: hủy, xóa), tóm tắt đơn đang thao tác, chuyện xảy ra sau khi bấm. Chọn 1 trong vài mục thì mỗi mục một ô bấm được cả ô.
- Nút bỏ qua trong hộp thoại là "Hủy"; hộp hủy đơn dùng "Quay lại" để khỏi nhầm với nút "Hủy đơn".
- Thông báo (toast) có nút đóng; nhắc tới đơn nào thì bấm mã đơn mở đúng màn sửa đơn đó.
- Dòng danh sách: mọi ô căn giữa theo chiều dọc. Cột Sản phẩm rộng nhất, tên thường nằm trọn 1 dòng. Sản phẩm
  trong một đơn ngăn bằng kẻ `border`, hai đơn ngăn bằng kẻ `input` đậm hơn.
- **Chọn cột, ghim cột:** bảng nào cũng dùng `useColumns` + `ColumnMenu` của `shared/khung`, không tự viết. Màn chỉ khai báo cột.
  Bật cột riêng thì phần đó thôi hiện ở cột gộp. Dòng có cột ghim phải nền đặc, kẻ vẽ ở từng ô.
- Nổi bật trong dòng đúng 4 thứ: tên khách (600), tiền thu (16px, 600), số lượng từ 2
  (nền xanh nhạt), ghi chú của khách (nền vàng).
- Chữ phụ trong bảng dùng `foreground-mid`, không dùng `muted-foreground`: nền dòng đang chọn làm chữ nhạt dưới 4.5:1.

## 5. Riêng cho bán hàng

- Khối, thông tin, tên gọi như CRM Nhanh; chỉ cách bày làm gọn và đẹp hơn. Đổi tên thì hỏi chủ shop.
- Chi tiết đơn: hộp thoại toàn màn trên máy tính (`?don=`), ngăn kéo trên điện thoại.
- Một ô tìm cho mã đơn, SĐT, tên, mã sản phẩm. Gõ không dấu vẫn ra.
- Gửi hãng chưa rõ kết quả: ghi "Chưa rõ hãng đã nhận", nút "Kiểm tra với hãng", không tự gửi lại. Chỉ tích hợp SPX.
- Thiếu quyền thì ẩn hẳn, cả mục lẫn nút; ổ khóa chỉ dùng cho chức năng chưa làm.
- Cách viết: nút là động từ ("Xác nhận đơn"), tiền 1.137.000đ, SĐT 0987 112 233, ngày dd/mm, giờ 24h.
- Từ dùng: Đơn, Khách, Hãng vận chuyển, Vận đơn, Thu hộ (COD), Hoàn, CTV.
- Ảnh chụp, mẫu dùng khách giả (repo công khai).

- **Hộp chat:** nền khung tin `muted`; tin khách nền trắng có viền, tin shop xanh nhạt; chữ giờ trên nền này dùng `foreground-mid`.
  Logo nền tảng lấy từ `shared/PlatformIcon` (hình Simple Icons, màu `channel-*`), không tự vẽ, không dùng chữ viết tắt.

## 6. Mảnh dùng chung

- Nút, ô, menu, tab, hộp thoại, bảng: `@/components/ui`, lấy bằng `npx shadcn add`, không sửa tay.
- Cần mảnh chưa có trong `components/ui`: tìm bằng `npx shadcn search @shadcn -q <tên>`, có thì `npx shadcn add <tên>`,
  không tự ghép từ `div`. Không cài `native-select`, `form` (đã có `select`, `field`).
- Ngoại lệ đã sửa tay, cập nhật shadcn phải giữ lại: nền ô nhập `bg-background` thay `bg-transparent` ở `input.tsx`,
  `textarea.tsx`, `select.tsx`, `combobox.tsx`, `input-group.tsx`; riêng `select.tsx` thêm cắt chữ (`data-cat-chu`,
  `truncate`); `label.tsx` tô đỏ dấu `*` của ô bắt buộc. Xem trước khi ghi đè: `npx shadcn add <tên> --diff`.
- Ô bắt buộc: viết nhãn `Tên *` (có dấu cách), `Label`, `FieldLabel` tự tô đỏ dấu `*`. Nhãn không nằm trong hai mảnh này
  (`FieldLegend`, `legend`, `span`) thì bọc `StarText`.
- Đầu màn, thẻ khối, tiền, ảnh món, nhãn trạng thái, khối tải/trống/lỗi: `src/shared/khung` (`PageHeader`, `Section`,
  `Money`, `Thumb`, `StatusBadge`, `LoadingLines`, `EmptyBlock`, `ErrorBlock`). Vỏ và menu: `src/shell/Layout.tsx`.
  Màn mẫu để làm theo: Đơn hàng (`src/screens/don/OrderList.tsx`, `OrderDetail.tsx`). Chưa đẹp hoặc chưa hợp thì sửa khung, không vá ở màn.
- Danh sách, popup, mục khóa, tiền, quyền: cũng lấy từ `src/shared/khung`, bảng "Cần gì, dùng gì" ở `docs/plan/tong.md`.
- Ngày, giờ: `DateField`, `DateTimeField` của `shared/khung` (lịch shadcn). Không dùng `<Input type="date">`, `datetime-local`, `time`: vỏ
  là shadcn nhưng lịch là của trình duyệt, mỗi máy một kiểu (chủ shop 27/12/2026).
- Lint chặn bốn thứ: thẻ viết tay đã có trong shadcn, `type` mượn ô của trình duyệt (ngày, giờ, ô tích, ô tròn, màu, thanh kéo), mã màu viết
  ngoài theme, và nhập từ thư mục màn khác.
