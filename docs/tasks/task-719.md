# Task 719 — Giao diện bước 4: module Đơn hàng (kèm tab Đóng gói)

Yêu cầu: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` (bước 4, mục Đóng gói, "Module đã có màn mẫu"). Loại việc
(quy trình mục 3): A. Chỉ màn hình (console); không chạm Go, OpenAPI, SQL.

## Bước 1: màn thật có mà mẫu không có (18/12, chờ chủ shop chốt)

Nguồn: màn thật `screens/don/OrderList.tsx`, `OrderQuickView.tsx`, `OrderWorkSteps.tsx`, `OrderDetail.tsx`,
`labels.ts`; `screens/warehouse/ShipmentsToPackPage.tsx`, `warehouseRules.ts`, `bulkPack.tsx`; mẫu
`mau1812/OrdersScreen.tsx` (hướng C).

**Chủ shop 18/12: "OK theo đề xuất"** cho cả danh sách: P1 một khung phải đủ khối + phóng to, `/don/<id>` →
`/don?mo=<id>`; P2 chuyển cả Vận chuyển, Thu tiền, Hoàn tiền, phiếu trả trong task này; P3 Đơn trùng làm cùng, Lên đơn
task riêng; D1–D7, C1–C2 theo màn thật với kiểu mẫu (bỏ lọc thanh toán, Xuất Excel, In phiếu giao, Gán vận chuyển,
nút In của chi tiết, ⋯ của dòng); G2 ba nút ở Chờ đóng gói và bước 3, Chưa gửi hãng giữ Gửi SPX; G3 việc phụ vào ⋯;
G4 mặc định "Mọi kho", nhớ kho trên máy; G5 trần 200; G6 chỗ trỏ cũ về Đơn → Đóng gói. G1 (chữ bước 3) và tiêu đề trang
in (G6) chưa có đề xuất: tạm dùng "Chờ hãng lấy" (chữ tệp yêu cầu) và giữ "Phiếu nhặt hàng" (tờ in giữ nguyên), hỏi lại.

**Chủ shop 19/12:** vỏ app đổi cả app sang bản mới (cách A), commit riêng đầu nhánh; màn con mở bằng hàng tab con
(cách 1). Ghi ở tệp yêu cầu.

### Phạm vi
- P1. Hai chỗ xem một đơn: khung xem nhanh (`OrderQuickView`, việc của bước đang tới) và trang `/don/:id` (đủ khối).
  26 tệp màn khác link tới `/don/<id>` (COD, CTV, Khách, Chat, Báo cáo, Yêu cầu về đơn, ops-lists, ô tìm…). Luật một
  trang: chi tiết chỉ ở khung phải. Đề xuất: một khung phải đủ khối (việc đang tới ở đầu), nút phóng to; `/don/<id>`
  chuyển sang `/don?mo=<id>`. Được: một chỗ. Mất: khung dài, cuộn. Tốn: ước 1 ngày. Cách khác: giữ hai chỗ (trái luật).
- P2. Khối trong chi tiết thuộc thư mục khác, viết bằng `src/ui`: Vận chuyển (`shipping/`, ~4.700 dòng: gửi hãng, báo
  giá, vận đơn, đổi địa chỉ, hủy, hoàn), Thu tiền (`PaymentsBox`), Hoàn tiền (`OrderRefundsCard`), Tạo phiếu trả/đổi,
  Nhận hàng trả, Gửi SPX nhiều đơn, kết quả in nhãn. Chỉ dùng trong Đơn. Đề xuất: chuyển cùng task (ước thêm 2–3 ngày).
  Cách khác: tạm để kiểu cũ trong khung mới (lệch hai kiểu trên cùng màn tới khi làm module đó).
- P3. Cùng menu: Đơn trùng (`/don/trung`, 320 dòng), Lên đơn (`/don/moi`, thư mục `len-don`). Đề xuất: Đơn trùng làm
  cùng; Lên đơn task riêng.

### Danh sách
- D1. Tab: mẫu "Tất cả" + trạng thái; thật 6 nhóm Xác nhận · Đóng gói · Đang chuyển · Thành công · Chuyển hoàn · Hủy ·
  Tất cả (mở đầu ở Xác nhận, `?nhom=`), dưới nhóm có hàng nhãn con có số (đỏ khi cần xử lý). Đề xuất: giữ thật.
- D2. Cột: mẫu Mã đơn · Khách · Sản phẩm · Kênh · Tổng tiền · Trạng thái · Thời gian. Thật: Đơn (mã, "Nghi trùng", dòng
  nguồn · kênh) · Khách (tên, "Hay hoàn", SĐT · "Nhận d/n") · Món (ảnh +n) · Trạng thái · Thu khách (COD / "Đã cọc") ·
  Phụ trách · Lúc. Đề xuất: cột và chữ thật, kiểu mẫu.
- D3. Lọc: mẫu Mọi kênh, Mọi cách thanh toán, khoảng ngày, Thêm lọc, Xuất Excel. Thật: tìm, Kỳ (5 mốc), thêm: Nguồn
  đơn, Người phụ trách, Nghi trùng. Lọc thanh toán, Xuất Excel máy chủ chưa có. Đề xuất: theo thật.
- D4. Đầu màn: mẫu "Tạo đơn", thật "Lên đơn" (giữ chữ thật); thật có "Cập nhật hh:mm · tự làm mới mỗi 20 giây" và nút
  Hướng dẫn (`guide.ts`, viết bằng `src/ui`).
- D5. Thanh chọn nhiều theo tab: Xác nhận k/n, Giao cho…; tab chỉ xem (Đang chuyển trở đi, Tất cả) không có ô tích.
  Mẫu có In phiếu giao, Gán vận chuyển (thật không có).
- D6. Dòng tự đọc lại khi đơn đổi ở chỗ khác, tô nền 5 giây; menu ⋯ của dòng (Xem nhanh, Mở trang đầy đủ) thừa khi bấm
  dòng là mở.
- D7. Phân trang: thật "Xem thêm"; làm theo luật đã chốt (thanh ‹ › 25/50/100, "còn trang sau").

### Chi tiết
- C1. Thanh bước (Tạo đơn → (Duyệt giảm giá) → Xác nhận → Gửi hãng → Giao xong); nút chính theo bước (Xác nhận đơn /
  Duyệt giảm giá / Tạo phiếu trả/đổi); ⋯ Sửa đơn, Chờ khách/Bỏ chờ, Hủy đơn, mục khóa có lý do; mẫu có "In" (thật không
  có in đơn). Khối thật: Kiểm trước khi gửi + Gửi SPX, In nhãn và đóng gói, Sản phẩm, Thanh toán, Khách (số nhận, hoàn,
  tỷ lệ hoàn), Giao tới, Phụ trách và nguồn (đổi được), Thu tiền, Hoàn tiền, Phiếu trả, Hoạt động (lọc, thêm ghi chú).
- C2. Làm xong một bước khung tự sang đơn kế của tab (`useWorkQueue`), tải sẵn đơn kế.

### Đóng gói
- G1. Chữ bước 3: tệp yêu cầu "Chờ hãng lấy", code `labels.ts` "Chờ SPX lấy".
- G2. "Luôn 3 nút" áp bước nào: Chưa gửi hãng chưa có vận đơn (nút thật: Gửi SPX, Giao cho…).
- G3. Việc phụ đang có: In lại nhãn, Giao cho…, Hủy vận đơn (hỏi lý do).
- G4. Ô kho: màn Kho cũ chọn sẵn kho đầu, không có "Mọi kho"; phiếu lấy hàng in tên kho theo `warehouseId`;
  `countOrders` có `warehouseId` nên số trên tab theo kho được. Thiếu `inventory.read` thì không đọc được danh sách kho.
- G5. Trần 200 đơn mỗi lần (maxItems của in nhãn, phiếu lấy hàng, đóng gói): màn Kho chặn và báo, màn Đơn chưa chặn.
- G6. Chỗ trỏ về màn Kho → Đóng gói: "In nhãn" trong ⋯ của vận đơn (`ShipmentCard.tsx:190`), trang Phiếu nhặt hàng
  (đường dẫn "Đóng gói", nút "Về Đóng gói"). Hướng dẫn `packGuide.ts` nhắc "Đang đóng gói", "In phiếu nhặt".
- G7. Quyền: màn Kho cần `fulfillment.pack` + `inventory.read`; tab ở Đơn cần `order.read`, nút theo quyền riêng
  (`fulfillment.ship`, `.print`, `.pack`, `.cancel`).

## Phần 1: đổi vỏ và theme cả app (commit riêng đầu nhánh, chủ shop 19/12 cách A, cách 1)

Làm: app thật dùng `AppShell` của khung (thanh biểu tượng navy, ô tìm ⌘K, thanh dưới điện thoại + "Thêm" mở menu đầy
đủ); mục có từ hai màn con có hàng tab con; Cài đặt giữ mục lục riêng. Theme: theme khung là nguồn (`src/app.css` nhập
`shared/khung/theme.css` rồi `theme-cu.css`); theme cũ chỉ còn tên màu, cỡ mà theme mới không có (màn cũ còn dùng, xóa ở
bước 5). Hai tên trùng mà khác nghĩa (`--accent`: chàm ở theme cũ, xám hover ở theme mới; `--muted`: chữ phụ ở theme cũ,
nền xám ở theme mới): CSS cũ đổi sang `--primary`, `--muted-foreground` (cùng màu cũ). Phông IBM Plex Sans cho cả app (bỏ
Mulish, Playfair). CSS vỏ cũ trong `styles.css` (`.top`, `.tabbar`, `.wordmark`, `.page`, `button.nav-a`) bỏ; `.main`
(lề màn cũ) giữ, nhận phần chừa chỗ khung Hướng dẫn và thanh chọn nhiều của `<main>` cũ, và chữ 14px của màn cũ.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng: không đổi Go.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình (phần 1): `shell/Layout.tsx` (vỏ của mọi màn); `shell/App.tsx` (băng mất mạng vào băng của
  vỏ); `shared/khung/app-shell.tsx` (cũng dùng ở `khung1812/KhungApp.tsx`: Link thay `<a>`, chạy trong BrowserRouter sẵn
  có); `app/nav.ts` (`Screen.khung`); `shell/icons.tsx` (`MENU_ICON`; `Icon` cũ còn ở `screens/reports/TodoBlock.tsx`);
  `main.tsx`, `app.css`, `theme-cu.css` (đổi tên từ `theme.css`); `styles.css` và CSS của các màn cũ, cùng
  `reports/HourChart.tsx`, `OrdersSummary.tsx` (đổi tên biến màu, không đổi màu). `ui/PageHeader`: bỏ ô
  `#top-crumb` và portal; đường dẫn vẽ ngay trên tiêu đề, điện thoại chỉ còn "‹ mục cha" (luật CSS chuyển từ thanh trên
  cũ sang `.ui-ph .ui-crumb` trong `styles.css`). Hộp chat: chip "Khách chưa trả lời", chuông dựng vào `#top-slot`
  (máy tính) hoặc `#top-slot-phone` (thanh trên điện thoại, mới) theo mốc 768px (`InboxTopBar.tsx`); `inbox.css` đổi
  chiều cao theo vỏ mới (máy tính lấp vùng nội dung, điện thoại trừ 48px + 64px, thêm 40px khi có hàng tab con), mở
  hội thoại trên điện thoại thì ẩn thanh trên, hàng tab con, thanh dưới (bám `data-shell` của vỏ); `.chip.chip-soft`,
  `.chip.chip-on` tăng độ ưu tiên để thắng `.chip` của `styles.css` bất kể thứ tự nạp.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npx vitest run` (cả bộ), `npx tsc --noEmit`, `npx eslint .`; cổng kiểm của task trên
  GitHub (gồm so ảnh, máy dò vỡ).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `shared/khung` (AppShell, `formatCount`); shadcn Tabs,
  Sheet, Tooltip đã cài; `shell/SearchPalette`, `SettingsToc`, `NavCountSink`, `useAccount`, `useSystemAttention`,
  `app/menu.buildMenu` của vỏ cũ.
- Dùng lại / viết mới vì: dùng lại hết; vỏ chỉ thêm hàng tab con (Tabs `variant="line"` của shadcn) và tấm "Thêm"
  (Sheet). Không thêm thư viện (bỏ hai gói phông).

## Soát thiết kế

5.1–5.10: không áp dụng: không chạm module, dữ liệu, transaction, API, quyền máy chủ.
5.11: không thêm thư viện; bỏ `@fontsource/mulish`, `@fontsource/playfair-display`, sửa dòng `docs/phu-thuoc.md`.
5.12: vỏ ở `shared/khung/app-shell.tsx` như mẫu bước 3; Layout chỉ ráp menu theo quyền vào vỏ.
6.1–6.12: không áp dụng: không ghi dữ liệu.
6.13: menu trái, thanh dưới, tấm "Thêm", hàng tab con chỉ có màn có quyền (cùng `buildMenu` như cũ; test "chỉ mục có
quyền…", "mục không có quyền thì ẩn khỏi thanh dưới…"); máy chủ vẫn kiểm quyền ở API.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Phần 1: menu trái theo quyền, mục đang đứng sáng | `Layout.test.tsx` "thanh biểu tượng trái" (7 ca) | `cd console && npx vitest run` | 288 tệp, 3364 test qua |
| Phần 1: hàng tab con, khớp đúng `path` hơn `also` | `Layout.test.tsx` "hàng tab con" (3 ca) | như trên | qua |
| Phần 1: Cài đặt mục lục riêng, không hàng tab con | `Layout.test.tsx` "Cài đặt gom một chỗ", `settings.test.tsx` | như trên | qua |
| Phần 1: điện thoại 4 mục + Thêm (mở, đi tới màn, Esc trả focus) | `Layout.test.tsx` "thanh dưới điện thoại" (4 ca) | như trên | qua |
| Phần 1: ⌘K, ô tìm, băng mất mạng, số đếm (tổng, quá hạn, 99+) | `Layout.test.tsx` "ô tìm", "băng mất mạng", "thứ tự mục và số đếm" | như trên | qua |
| Phần 1: Hộp chat trên điện thoại: chip, chuông ở thanh trên điện thoại | `InboxPage.test.tsx` "điện thoại (dưới 768px, vỏ Task 719)…"; `Layout.test.tsx` "có ô cắm cho chip của Hộp chat…" | như trên | qua |
| Phần 1: đường dẫn trong trang | `ui/Layout.test.tsx` "đường dẫn nằm trong trang, trên tiêu đề…" | như trên | qua |
| Phần 1: Hộp chat cao vừa khung; mở hội thoại trên điện thoại không còn thanh vỏ; "‹ mục cha" | xem tận mắt (Vite dev 4292 + API giả từ `qa/fakeApi.ts`, 1280×800 và 375×812) | đo `scrollHeight` | máy tính: vùng nội dung 712 = 712 (không cuộn); điện thoại mở hội thoại: trang 812 = cửa sổ 812, thanh trên, dưới ẩn; Kết nối vận chuyển hiện "‹ Cài đặt" |
| Phần 1: kiểu, lint | — | `npx tsc --noEmit`; `npx eslint .`; `npx prettier --check src` | 0 lỗi; eslint 0 lỗi (1 cảnh báo cũ ConversationList); prettier sạch |

## Test bị xóa hoặc tắt

- `shell/Layout.test.tsx` viết lại cho vỏ mới: bỏ các ca của vỏ cũ không còn (mục mở xuống của menu trái, ☰ và menu
  trượt, nút tài khoản trên điện thoại, đường dẫn `.top-trail` ở thanh trên); thay bằng ca hàng tab con, tấm "Thêm" (mở,
  đi tới màn, Esc trả focus), ảnh tài khoản, màn `khung: true`. `settings.test.tsx`: số trên mục Cài đặt và góc tài
  khoản đọc theo vỏ mới (aria-label thay lớp `.nav-n`, `.side-user`). `ui/Layout.test.tsx`: ca "ô #top-crumb đưa đường
  dẫn lên thanh trên" thay bằng ca đường dẫn trong trang (vỏ mới không có ô đó).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Phần 1 (đổi vỏ), agent `reviewer` (Sonnet), hai lượt.
- Lượt 1: CẦN SỬA, 3 phát hiện. (1) `inbox.css` ẩn thanh vỏ theo lớp cũ `.tabbar`, `.top` đã bỏ, và chiều cao tính theo
  56px cũ. (2) Chip, chuông của Hộp chat dựng vào `#top-slot` đang ẩn trên điện thoại. (3) Đường dẫn `PageHeader` còn
  portal thừa, điện thoại mất "‹ mục cha". Cả ba đã sửa (mục Ảnh hưởng, bảng bằng chứng).
- Lượt 2: ĐẠT, không còn phát hiện phải sửa. Ghi chú không bắt buộc: trên điện thoại, băng mất mạng trên Hộp chat làm
  trang cuộn thêm bằng chiều cao băng (hiếm, không sai dữ liệu); luật "‹ mục cha" áp cho mọi `PageHeader` có đường dẫn,
  cần xem lại bằng mắt khi làm các commit Đơn hàng.

Kết luận: ĐẠT
