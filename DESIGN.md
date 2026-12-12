---
name: ELIMAZ CRM console
description: Màn làm việc của nhân viên ELIMAZ: đơn, chat, kho, giao hàng, tiền. Sáng, gọn, một màu nhấn Chàm; màu trạng thái giữ nghĩa.
colors:
  paper: "#ffffff"
  accent: "#4f46e5"
  accent-deep: "#4338ca"
  accent-soft: "#eef0ff"
  surface: "#f5f6f8"
  surface-strong: "#eceef2"
  rule: "#e5e7eb"
  edge: "#858c99"
  ink: "#1f2937"
  title: "#111827"
  label: "#4b5563"
  muted: "#646b78"
  buy: "#c0392b"
  danger-text: "#a8321f"
  danger-soft: "#fbebe7"
  warn: "#b07800"
  warn-text: "#8a5a00"
  warn-soft: "#fbf1dc"
  success: "#3e6252"
  success-soft: "#eaf2ed"
typography:
  page-title:
    fontFamily: "Mulish, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 800
    lineHeight: 1.25
  section-title:
    fontFamily: "Mulish, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.4
  stat:
    fontFamily: "Mulish, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 800
    lineHeight: 1.15
rounded:
  r: "8px"
  box: "12px"
  card: "16px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  ms: "12px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.paper}"
    rounded: "{rounded.r}"
    height: "40px"
    padding: "0 16px"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    height: "40px"
    padding: "0 16px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    height: "40px"
    padding: "0 12px"
  chip-new:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
  chip-current:
    backgroundColor: "{colors.surface-strong}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
  chip-attention:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn-text}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
  chip-danger:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger-text}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
  chip-success:
    backgroundColor: "{colors.success-soft}"
    textColor: "{colors.success}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
  chip-off:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
  card:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.box}"
    padding: "20px"
---

# Design System: ELIMAZ CRM console

Bản 2, 12/12/2026 (Task 683): chủ shop chốt CRM **không cần giống web**, ưu tiên đẹp và dễ dùng; chọn Kiểu 1 "Sáng
gọn" + màu nhấn Chàm #4f46e5 (mockup `docs/mockups/ux-1212/`, `kieu-1.css` + `mau-cham.css`). Bản 1 (03/12) theo họ màu nâu be
của web; phần bố cục, khoảng cách, bảng, chip của bản 1 giữ nguyên.

Tệp này áp cho `console/` (màn nhân viên). Website có hệ thống riêng (`apps/storefront-giftstatus/DESIGN.md`); CRM chỉ
giữ chữ ELIMAZ (Playfair Display) làm dấu thương hiệu.

## Overview

**Creative North Star: "Bàn đóng gói gọn gàng"**

Nhân viên mở CRM cả ngày để xử lý việc: xác nhận đơn, trả lời khách, đóng hàng, đối soát tiền. Màn phải giống một
bàn làm việc ngăn nắp: mọi thứ có chỗ cố định, cái cần làm ngay nổi lên, cái đã xong lùi xuống. Nền trắng, chữ mực, đường kẻ nhạt; màu chỉ xuất hiện khi nó báo một trạng thái hoặc chỉ chỗ đang làm (Chàm). Không trang trí.

Mật độ vừa phải: bảng dày thông tin nhưng mỗi dòng đọc được trong một lần lướt. Mọi khoảng cách lấy từ một thang,
mọi khối thẳng mép với khối trên nó.

**Key Characteristics:**
- Một tiêu đề, tối đa một nút chính mỗi màn.
- Màu theo thứ bậc việc: đỏ = phải làm ngay, vàng = cần chú ý, xám = đang chạy bình thường, xanh = xong.
- Khoảng cách chỉ từ thang 4 / 8 / 12 / 16 / 24 / 40 px, đặt bằng `gap` của khung cha, không đặt lề từng phần tử.
- Bảng trên laptop, thẻ trên điện thoại; không ép bảng nhiều cột vào 390 px.
- Không cắt chữ ở nút, tab, chip trạng thái, số tiền.

## Colors

Nền xám trung tính lạnh, một màu nhấn Chàm. Ngoài Chàm, chỉ màu trạng thái được đậm.

### Primary
- **Chàm** (#4f46e5, `--accent`; đậm `--accent-deep` #4338ca, nhạt `--accent-soft` #eef0ff): nút chính, mục menu và tab
  đang chọn, bước đang làm, dòng đang mở, ô tích. Chữ trắng trên Chàm 6,3 : 1. Chỉ dùng cho bốn vai đó, không tô mảng lớn.
- **Thang Chàm cho số liệu** (`--kpi-1..4`: #4f46e5, #8b85f0, #b9b5f6, #dcdafb): đường biểu đồ, thanh tỷ lệ theo kênh (đậm → nhạt,
  cách nhau 2px). Ô số Tổng quan không có vạch màu riêng.
- **Mực** (#1f2937, `--ink`): chữ chính.
- **Đỏ thương hiệu** (#c0392b, `--buy`): nút xóa, hủy, và số đếm việc **gấp** ở menu. Không dùng làm màu chữ trên
  nền hồng (dùng `--danger-text`).

### Neutral
- **Giấy** (#ffffff, `--paper`): nền trang, nền thẻ, nền ô nhập.
- **Xám nhạt** (#f5f6f8, `--surface`): nền menu trái, nền tiêu đề bảng, chip "đã tắt".
- **Xám đậm** (#eceef2, `--surface-strong`): chip trạng thái bình thường, nền khi rê chuột trên menu.
- **Kẻ nhạt** (#e5e7eb, `--rule`): đường chia giữa các dòng, giữa các khối. Chỉ để chia, không làm viền ô nhập.
- **Viền ô** (#858c99, `--edge`): viền ô nhập, ô chọn, nút phụ (3,4 : 1 trên trắng, đạt 3 : 1 cho viền điều khiển).
  **Không dùng làm màu chữ.**
- **Chữ tiêu đề** (#111827, `--title`), **chữ nhãn** (#4b5563, `--label`, 7,6 : 1), **chữ phụ** (#646b78, `--muted`,
  5,0 : 1 trên xám nhạt, 4,6 : 1 trên xám đậm).

### Trạng thái
- **Gấp** `--danger-text` #a8321f trên `--danger-soft` #fbebe7 (5,8 : 1).
- **Cần chú ý** `--warn-text` #8a5a00 trên `--warn-soft` #fbf1dc (5,3 : 1); chấm và viền dùng `--warn` #b07800.
- **Xong tốt** `--success` #3e6252 trên `--success-soft` #eaf2ed (6,0 : 1).

### Named Rules
**Luật Một Màu Một Nghĩa.** Đỏ chỉ có nghĩa "phải làm ngay hoặc đã hỏng". Nhãn tính cách khách ("Hay hoàn"), số
đếm thường, khung giải thích không dùng đỏ. Nếu một màn có hơn hai chỗ đỏ cùng lúc, có chỗ đang dùng sai.

**Luật Bình Thường Thì Nhạt.** Trạng thái chiếm đa số (đang xác nhận, đang chuyển, đang đóng gói) dùng chip xám đậm,
không bao giờ nền đen đặc. Thứ đậm nhất trên màn là nút chính, không phải dữ liệu.

## Typography

**Display Font:** Mulish (với Arial)
**Body Font:** font hệ thống (-apple-system, Segoe UI, Roboto…)

**Character:** Mulish cho tiêu đề và con số lớn, giữ giọng thương hiệu; font hệ thống cho mọi chữ làm việc để đọc
nhanh và hiện ngay, không chờ tải font.

### Hierarchy
- **Tiêu đề trang** (Mulish 800, 24px / 1.25; điện thoại 20px): một lần mỗi màn, trong khung đầu trang.
- **Tiêu đề khối** (Mulish 700, 16px / 1.4): tên thẻ, tên nhóm trong form.
- **Chữ thường** (400, 14px / 1.5): ô bảng, nội dung, ô nhập.
- **Chữ nhỏ** (400, 13px / 1.45): dòng phụ dưới tên (SĐT, mã), mô tả dưới ô nhập.
- **Nhãn** (600, 12px / 1.4): tiêu đề cột bảng, nhãn ô nhập, chip. Không viết hoa toàn bộ.
- **Số lớn** (Mulish 800, 24px): chỉ trong ô tóm tắt số liệu.

Mọi cột số và tiền dùng `font-variant-numeric: tabular-nums`, căn phải, không xuống dòng (`white-space: nowrap`).

## Layout

### Khung màn
- Laptop (từ 1000px): menu trái 240px, thanh trên 56px, vùng nội dung lề trái phải 40px, lề trên 24px.
- Điện thoại (dưới 760px): thanh trên 56px (nút menu, tên mục, tìm), thanh dưới 5 mục, lề trái phải 16px.
- **Thanh trên không lặp tiêu đề trang.** Trên laptop nó chứa đường dẫn (Đơn hàng / DAM0001), ô tìm và chuông.
  Nút "Lên đơn" chỉ ở màn Đơn hàng và Hộp chat, là nút chính của màn đó (chủ shop duyệt 03/12).

### Khung đầu trang (`PageLayout`)
Thứ tự cố định, khoảng cách cố định:
1. Hàng tiêu đề: tiêu đề trang bên trái, nút của màn bên phải (tối đa một nút chính, các nút khác là nút phụ hoặc
   gom vào "…"). Hai bên căn giữa theo chiều dọc.
2. Dòng mô tả hoặc chip trạng thái của bản ghi: cách hàng tiêu đề 8px.
3. Tab hoặc các bước: cách khối trên 16px.
4. Nội dung: cách khối trên 24px.

### Thang khoảng cách
4 (trong một cụm: chữ và biểu tượng), 8 (giữa các dòng trong một nhóm), 12 (giữa ô nhập cùng hàng, giữa nút),
16 (giữa các nhóm trong thẻ, lề trong ô tóm tắt), 24 (giữa các thẻ, giữa các khối lớn), 40 (lề trang laptop).
Khoảng cách đặt bằng `gap` của khung cha (`Stack`, `CardGrid`, `PageLayout`), **không** dùng `margin-top` trên
từng phần tử và không viết số px trong mã màn.

### Lưới
- Chi tiết bản ghi: cột chính `minmax(0, 1fr)` + cột phụ 360px, cách nhau 24px; dưới 1200px cột phụ xuống dưới.
- Ô tóm tắt số liệu: một hàng, số ô chia hết (2, 3 hoặc 4), cao bằng nhau. Không để một ô nằm lẻ trên hàng; điện
  thoại 2 cột.
- Form: lưới 12 cột, ô nhập cùng hàng thẳng mép dưới (nhãn dài thì xuống dòng phía trên, ô nhập không bị đẩy lệch).

### Bảng
- Laptop: dòng cao tối thiểu 56px, mọi ô căn giữa theo chiều dọc. Cột định danh (mã, tên) căn trái, cột số căn phải,
  chip căn trái. Cột tên chiếm phần còn lại; cột số vừa đủ nội dung.
- Tên dài: một dòng, cắt "…" ở cột tên, có `title` chứa tên đầy đủ. Chip, mã đơn, số tiền không bao giờ cắt.
- Điện thoại: bảng đổi thành danh sách thẻ. Mỗi thẻ: hàng 1 mã + chip trạng thái (phải); hàng 2 tên khách + SĐT;
  hàng 3 thời gian (trái) + số tiền (phải). Cột ít quan trọng bỏ trên điện thoại.

## Elevation & Depth

Phẳng. Phân lớp bằng nền (trắng trên be) và đường kẻ nhạt, không đổ bóng. Bóng `--shadow` chỉ dùng cho thứ nổi trên
trang: menu thả xuống, hộp thoại, thanh lưu dính đáy. Thẻ dùng viền `--rule` hoặc nền, không dùng cả viền lẫn bóng.

## Shapes

- `--r` 8px: nút, ô nhập, ô chọn.
- `--r-box` 12px: thẻ, khung báo, bảng.
- Tròn hẳn: chip trạng thái, số đếm, ảnh đại diện.
- `--r-card` 16px: chỉ hộp thoại và ngăn kéo trên điện thoại.

## Components

- **Nút:** cao 40px (điện thoại 44px). Chính: nền Chàm. Phụ: nền trắng, viền `--edge`. Chữ: không viền. Nguy hiểm:
  nền đỏ. Các nút cạnh nhau cách 8px, không dính liền thành một khối. Nhãn nút không cắt chữ; thiếu chỗ thì nút phụ
  vào menu "…".
- **Chip trạng thái:** cao 24px, chữ 12px đậm 600, nền nhạt theo tông, không viền (trừ tông "mới" có viền `--edge`).
  Sáu tông: mới, đang chạy, cần chú ý, gấp, xong, đã tắt. Bảng trạng thái → tông ở `ui/statusTone.ts`.
- **Số đếm ở menu:** chữ nhãn, không nền cho số thường; đỏ chỉ khi việc đó gấp (đơn chờ duyệt giảm giá, giao thất bại,
  tiến trình ngừng).
- **Khung báo (`Notice`):** viền đủ bốn cạnh + nền nhạt theo tông + biểu tượng đầu dòng. Không viền một bên. Nhiều
  cảnh báo cùng loại thì gộp làm một khung có danh sách, không xếp chồng ba khung giống nhau.
- **Ô nhập:** cao 40px, viền `--edge`, nhãn phía trên cách 4px, gợi ý phía dưới cách 4px. Báo lỗi chỉ sau khi người
  dùng rời ô hoặc bấm lưu, không báo khi vừa mở.
- **Ô tóm tắt số liệu (`StatTile`):** nhãn 12px trên, số lớn dưới, một dòng phụ; `attention` (vàng) cho việc nên xem,
  `alert` (đỏ) chỉ khi con số là việc phải làm ngay. Điện thoại luôn 2 cột.
- **Đầu trang (`PageHeader`):** `title`, `status` (chip cạnh tiêu đề), `meta` (dòng mô tả ngay dưới tiêu đề, kể cả trên
  điện thoại), `actions`; `crumbs` hiện trên thanh trên (điện thoại: "‹ mục cha").
- **Xếp dọc (`Stack`):** `gap` xs/sm/ms/md/lg; nút, chip, nhóm nút đứng một mình không bị giãn ngang. Lint chặn
  `style={{ margin… / padding… / gap… }}` trong mã màn.
- **Bảng (`DataTable`) trên điện thoại:** cột khai `phone` = `title` | `badge` | `meta` | `value` | `hide`; nút ⋯ ở góc
  phải hàng đầu; thẻ cuộn theo trang.
- **Mục lục Cài đặt trên điện thoại:** một hàng chip cuộn ngang.
- **Thanh lọc:** một hàng: ô chọn kỳ, ô tìm (chiếm phần còn lại, tìm khi gõ), nút "Bộ lọc" (H2); cao 40px, cách 8px.
  Ô chọn trên thanh lọc dùng `hideLabel` (nhãn chỉ cho trình đọc màn hình). Điện thoại: ô tìm một hàng, bộ lọc nhanh
  là hàng chip cuộn ngang.

## Do's and Don'ts

**Nên**
- Dựng màn bằng `ui/` (`PageLayout`, `Stack`, `CardGrid`, `DataTable`, `StatusChip`, `Money`).
- Chụp màn ở 1512 và 390 (thêm 360 khi chữ dài) với dữ liệu khó trước khi báo xong.
- Gom nút phụ vào "…" khi hàng nút dài hơn chỗ.

**Không**
- Không đặt `style={{ marginTop: … }}` hay số px khoảng cách trong mã màn.
- Không lặp tiêu đề trang ở thanh trên, không đặt hai nút chính.
- Không dùng chip nền đen đặc cho trạng thái.
- Không dùng `--edge` hay `--muted` trên nền be đậm làm chữ nhỏ.
- Không viền một bên cho khung báo hay thẻ.
- Không cắt chữ ở nút, tab, chip, số tiền.
- Không ép bảng nhiều cột vào điện thoại.
