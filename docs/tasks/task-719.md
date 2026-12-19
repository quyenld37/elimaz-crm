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

**Chủ shop 19/12 (sau 719b, 719 vỏ):** giữ nguyên 16 điểm D1–D7, C1–C2, G1–G7 như đã OK; Đóng gói là trang riêng trong
menu Đơn hàng (bỏ hàng tab con). G1: "Chờ hãng lấy". G6: giữ "Phiếu nhặt hàng".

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

## Phần 2: mọi ô nhập cùng một kiểu, đổi tab không giật (chủ shop 19/12)

Chủ shop: ô nhập, ô chọn cái nền xám cái nền trắng; chuyển tab thì giật. Nguyên nhân đo được: ô shadcn `bg-transparent`
nên ăn nền xám của trang (`--page`) trong hàng lọc khung, còn ô chọn đã vá nền trắng; ô của `src/ui` cũ viền đậm
`--edge` còn ô mới viền nhạt `--input`; lớp `rounded-r` (góc cũ) trùng tên tiện ích "bo góc phải" của Tailwind nên góc
lệch 8px/4px; ba màn để ô ngày trần không viền. Đổi tab nhóm ở Đơn hàng (và màn có tab dùng bảng `src/ui`): danh sách mới
chưa về thì bảng biến mất thành khung xương rồi hiện lại, trang co 155px rồi giãn (đo `layout-shift` 0,024 mỗi lần).
Làm: ô shadcn `bg-background`, bỏ hai vá nền ở `page-header`, `pager`, `Fields`; ô cũ viền `border-input`, vòng focus như
shadcn; ô ngày trần bọc `inpBox`; `rounded-r` → `rounded-lg`, bỏ tên góc `r`. Bảng `src/ui`: danh sách mới chưa về thì
giữ dòng cũ mờ và khóa (như tải lại), chỉ khi cùng bộ cột, quên khi lỗi. Đơn hàng thêm `keepPreviousData` cho danh sách,
dòng mô tả đầu trang có sẵn từ lúc đang tải.

## 719a: duyệt vỏ app (19/12)

- Luật (chủ shop 19/12): duyệt ảnh trước, code sau; không commit thay đổi nhìn thấy khi chủ shop chưa OK ảnh.
- Ảnh: GitHub run do-vo 50459226130 (commit 521fc221, code y hệt 41cddb47), ca `MODULES.vo` của `console/qa/manThat.ts`:
  vo-may-tinh 1512/1280, vo-tim 1512/1280, vo-dien-thoai 390, vo-dien-thoai-them 390. Máy dò vỡ: 0 lỗi đỏ, 0 lỗi JS.
- Soát ảnh: phiên chưa nạp được agent `soat-anh` (điều phối chọn cách 1: agent general-purpose, model sonnet, nguyên
  hướng dẫn của soat-anh). Kết luận **ĐẠT**, 0 lỗi chặn, 3 điều nên hỏi/sửa:
  1. Mở hộp "Tìm mọi thứ": lớp phủ tối không phủ thanh trái navy (thanh trái nằm trên lớp phủ).
  2. Mẫu bước 1 có "Đồng bộ lúc 14:02" ở thanh trên, vỏ thật không có.
  3. Điện thoại: thanh trên ghi tên màn con ("Danh sách đơn"), mẫu ghi "Đơn hàng".
- Chủ shop OK ảnh: chờ.

## 719b: xóa toàn bộ bộ cũ (19/12, commit riêng, revert được)

- Chủ shop 19/12: "giờ đã ko chạy test bộ cũ nữa rồi, giờ cứ xóa bộ cũ đi nhỉ" · "thì ok mà, trắng kệ nó, giờ làm lại
  từng module thì t sẽ xem lại từng module thôiii". Điều phối OK; kéo phần xóa của Task 736 lên đây.
- Đã xóa: `src/ui` (87 tệp), `src/theme-cu.css`, `src/styles.css`, mọi CSS của `src/screens`, mọi tệp màn nhập bộ cũ
  (bắc cầu), `shell/SettingsHub.tsx`, `app/softDelete.tsx`, testkit và component không còn ai dùng, e2e của màn cũ,
  `qa/testCu.ts` và `testCu.test.ts` (danh sách test bộ cũ của Task 720 rỗng sau khi xóa). Tổng 679 tệp. Giữ `ops-lists/opsRules.ts` và test của nó (test Go `TestReviewKindsCoveredByConsole` đọc
  `REVIEW_KIND` trong đó); chữ "Hay hoàn" chép vào tệp vì `khach/customerRules.ts` đã xóa.
- Giữ: mọi `route.tsx` (mọi đường, nhãn, quyền, thứ tự menu y như cũ, `qa/manThat.test.ts` xanh); phần tử của đường trỏ
  về `shell/DangLamLai.tsx` ("Màn này đang làm lại"); `/cai-dat` cũng vậy (làm lại ở 735). Tệp luật, dữ liệu, hook
  không dính bộ cũ vẫn giữ cùng test của chúng (vd. `don/labels`, `orderStep`, `len-don/pricing`, `inventory/*Rules`).
- Vỏ dựng lại bằng bộ mới trong cùng commit (không thì không build được): băng báo bằng Alert, Button của shadcn (gộp
  băng mất mạng); hộp "Tìm mọi thứ" bằng Command (cmdk) của shadcn, chưa gõ thì gợi ý "Đi tới màn"; trang không tìm
  thấy, không có quyền, trang đầu trống bằng `EmptyBlock` của khung; bỏ `DialogHost`, `ToastHost` cũ; bỏ lề `.main` và
  mục lục Cài đặt cũ trong `Layout`. `don/labels.rowChip` bỏ `tone` (kiểu `Tone` của bộ cũ; màu theo `ORDER_HUE`).
- Mất theo màn cũ: số đếm trên menu của Duyệt gửi, Yêu cầu về đơn, ba danh sách vận hành (task làm lại module dựng lại
  `badge`). Còn số của Hộp chat, Báo cáo xuất, Cài đặt.

## 719 vỏ, mục 2, 3: thanh trái thu gọn, màn con trong menu (19/12, chủ shop chốt)

- Chủ shop 19/12: "mặc định là thu gọn, còn vẫn phải có nút để mở ra nhé" · "hiện trong menu con + trang mới nhé".
- Thanh trái dựng lại bằng `Sidebar` của shadcn (`collapsible="icon"`, mặc định thu gọn, rộng 72px để ô số nằm bên phải
  biểu tượng, không đè); nút "Mở rộng menu" / "Thu gọn menu" ở đầu thanh trên (⌘B cũng bật tắt).
- Bỏ hàng tab con. Mục có từ hai màn con: thu gọn thì bấm biểu tượng mở danh sách màn con bên phải (DropdownMenu); mở
  rộng thì màn con xếp dưới mục (Collapsible, mục đang đứng mở sẵn, mũi tên mở mục khác). Mục một màn: link thẳng.
- Điện thoại: thanh trên ghi tên mục ("Đơn hàng", mục D); không có "Đồng bộ lúc…" (mục C, vỏ thật không truyền).
- Ca chụp mới `vo-man-con`, `vo-mo-rong` (`qa/manThat.ts`); ảnh các ca vỏ có luôn màn "Màn này đang làm lại".
- So mẫu (`qa/soMau.ts`, do-vo 50476755602 đỏ 2 chỗ "Thanh trái", "Mục đang chọn ở thanh trái" không có mặt): không do
  thu gọn mà do bộ chọn `aside`; Sidebar của shadcn dựng bằng div, nền ở `[data-slot="sidebar-inner"]`. Chọn (a) so ở
  trạng thái thu gọn (mặc định, cùng dạng thanh biểu tượng của mẫu; mẫu không có trạng thái mở rộng): bộ chọn nhận cả
  `aside` của mẫu lẫn `sidebar-inner` của vỏ, không bớt thuộc tính nào. Sau đó còn lệch chữ của mục đang chọn (16→14px,
  400→500, cao dòng 24→20px) trong khi chữ đó không hiện ở cả hai trang (mẫu chỉ có biểu tượng, vỏ thu gọn ẩn chữ).
  Điều phối 19/12: không thêm mã vào app để máy so qua; `soMau.collect` ghi "chữ hiện" (chữ trong display:none,
  visibility:hidden, sr-only, khung 0×0 coi là ẩn), `diff` bỏ cỡ chữ, độ đậm, cao dòng, phông khi chữ ẩn ở cả hai trang,
  báo cáo ghi "Bỏ thuộc tính chữ (chữ ẩn ở cả mẫu lẫn khung)"; chữ hiện một bên thì lệch "chữ hiện" và vẫn so chữ (2 ca
  test mới trong `qa/soMau.test.ts`). Nền, cao ô, màu vẫn so: đo trên máy (Vite, 1512): 0 lệch.
  Lần 4 (do-vo 50478195543) vẫn đỏ 3 lệch chữ của mục đang chọn, và bỏ nhầm "Ô tìm", "Chữ trong ô tìm": bộ dò đếm ô số
  "37" (kiểu chữ riêng, cỡ 2xs) là chữ của mục, và không thấy chữ gợi ý của ô nhập. Soi trang mẫu: mục đang chọn của mẫu
  không có chữ tên mục (chỉ biểu tượng và ô số), nên 16/400/24 là cỡ chữ kế thừa của trang, không phải kiểu chữ menu đã
  duyệt; không đổi menu. Sửa bộ dò: chữ chỉ tính là chữ của phần khi cùng kiểu chữ với phần; ô nhập có chữ gợi ý hay giá
  trị là chữ hiện (ca test mới). Chạy `collect` thật trên mau-1812 và khung-1812 (1512): 0 lệch; "Chữ trong ô tìm" được
  so; bỏ chữ ở Ô tìm, Nền đầu bảng, Ô khách, Thanh trái, Mục đang chọn, Thanh trên (chữ bên trong đều có kiểu chữ riêng,
  phần chữ đó có mục so riêng: Chữ trong ô tìm, Đầu cột; Ô khách chưa có mục so chữ riêng, như trước).
- Soát ảnh (agent `soat-anh`, ảnh 19c79ef7): CHƯA ĐẠT. Phải sửa: mở rộng ở cao 767px mất mục Cài đặt (menu cao hơn
  khung, không thấy thanh cuộn). Đã sửa: dòng menu khi mở rộng cao 32px như shadcn (thu gọn giữ ô 40px); đo trên máy
  1512×767: menu vừa khung cả hai trạng thái, Cài đặt hiện. Kèm theo: mũi tên màn con thẳng hàng chữ. Còn lại để chủ
  shop xem: số đếm Đơn (7), Giao hàng (99+) không còn vì màn cũ của chúng đã xóa (719b, task làm lại dựng lại); hộp tìm
  là hộp mới của 719b (Command), nhãn nhóm bên phải theo nhóm màn, căn phải; "Màn này đang làm lại" đặt phía trên vùng
  nội dung (py-24), không giữa chiều dọc; ô "21" trên thanh dưới điện thoại sát biểu tượng như 719a.
- Soát ảnh lần 2 (ảnh 50478195543, ca vo-mo-rong): ĐẠT. Chủ shop OK ảnh 19/12: "OK, commit đi".

## Module Đơn hàng, phần 1: danh sách, chi tiết, Đóng gói, Phiếu nhặt (19/12, đang làm)

- **Mẫu phần 1 (khung1812 `man=don719`) ĐÃ CHỐT.** Chủ shop qua phiên điều phối 19/12: "t nhìn qua các giao diện module
  đơn hàng oke hết rồi đấy, chạy xong thì chốt luôn giao diện và thực hiện code và đóng gói xong module đơn hàng giúp t
  nhé". Lượt chạy b8fd0b12: do-vo 50484276556 xanh (57 ca khung, 6 ca vỏ, 0 lỗi), mau-giao-dien 50484276569 xanh.
- Code theo mẫu: `/don` (OrderList), khung chi tiết `?mo=` (OrderPanel), `/don/:id` cũ chuyển sang `?mo=`
  (OrderRedirect), Đóng gói `/warehouse/pack` chuyển sang menu Đơn hàng (giữ đường cũ cho liên kết đã có), Phiếu nhặt
  hàng `/warehouse/picking-list`. G1 "Chờ hãng lấy" đã đổi ở `PACK_STEP_TEXT`.
- Phần 2 (19/12, mẫu không vẽ nên theo kiểu Section của mẫu): khối Vận chuyển (`OrderShipping.tsx`: xem vận đơn,
  Đồng bộ lại, In nhãn, Hủy vận đơn có lý do, Gửi hãng cho đơn đã xác nhận qua hộp gửi SPX của danh sách), Tiền đã thu
  và Nghĩa vụ hoàn (`OrderMoney.tsx`), Phiếu trả và hộp Trả/đổi (`OrderReturns.tsx`: nhận hàng Tốt/Hỏng/Thiếu, hủy,
  đóng phiếu, tạo phiếu trả hoặc đổi), Đơn trùng `/don/trung` (`OrderDuplicates.tsx`). Ca màn thật thêm `trung`,
  `trung-rong`, `trung-dai`, `trung-loi`, `trung-khong-quyen`.
- Sửa sau máy dò vỡ (do-vo 50488780169, 19/12):
  - Chữ cố ý cắt (`Code cut`, `OneLine`, `Clamp`, nhãn trong `TagLine`) và nhãn "+N" (`MoreTag`, `FirstAndMore`) giữ `data-cat-chu`; xem đủ khi rê chuột, hoặc khi bấm, chạm (ô nổi Popover). Ô nổi chỉ mở khi chữ thật sự bị cắt; nhãn "+N" thì luôn mở. Chữ nằm trong nút, liên kết, mục menu, tab thì cú bấm vẫn thuộc về nút đó. Lý do: chủ shop không cho thứ gì chỉ hiện khi rê chuột.
  - Số trên tab đang xem và tổng ở chân bảng không nhỏ hơn số dòng đã hiện. Lý do: số đếm (`countOrders`) và danh sách (`listOrders`) đọc riêng, mỗi cái 20 giây một lần, nên lệch nhịp; đơn mới vào giữa hai lần đọc sẽ ra "1–10 / 8 đơn".
  - API giả (`qa/fakeApi.ts`): trường `total`/`count` bằng số dòng, và chỉ lớn hơn khi còn trang sau.
- Nút "Sửa đơn", "Sửa" địa chỉ (trang sửa thuộc Task 722) và "Hướng dẫn" (chưa có trang hướng dẫn) của mẫu chưa vẽ:
  chưa có trang đích thì không vẽ nút dẫn tới chỗ hỏng. Có trang thì thêm lại.
  Đây là đổi hành vi so với bản cũ: ghi vào mục "khác bản cũ" của bộ ảnh cuối gửi chủ shop để chủ shop OK riêng (điều phối 19/12).

## 719d: ảnh gửi chủ shop chụp nét (19/12, commit riêng)

- Chủ shop 19/12: "chụp ảnh chỗ các màn đơn hàng thì cũng phải nét giúp t nhé, t xem ảnh chụp sao ko thấy nét gì hết
  cả". Ảnh do-vo (`anh/`, `vo-*`), ảnh cả trang của `khung1812-shot.ts`, `mau1812-shot.ts` và `qaPage.ts` (shot,
  mockup-shot) chụp ở mức 1 nên mờ trên màn Retina.
- Nay mọi ảnh gửi chủ shop chụp ở `deviceScaleFactor: 2`, PNG không nén. Ảnh cả trang (`fullShots` trong `qaPage.ts`)
  cắt thành đoạn cao 1600 px (`-full-1.png`, `-full-2.png`…), không hạ mức nét. Video luồng thao tác giữ như cũ.

## 719c: chỉ chạy ca bị ảnh hưởng (19/12, commit riêng)

- Chủ shop 19/12: "ok chỉ test lại case bị ảnh hưởng thôi nhé, chứ test toàn bộ mất thời gian lắm" · "sửa case nào cũng
  thế chứ, chỉ test những case ảnh hưởng thôi" (mọi lượt, không còn lượt chạy đủ trước khi gộp).
- `console/qa/chonCa.ts` đọc `git diff --name-only HEAD^ HEAD` (checkout `fetch-depth: 2`) và chọn: màn của module →
  ca màn thật của module đó; vỏ (`src/shell`, `app`, `api`, `realtime`, `main.tsx`, `index.html`) → mọi ca màn thật;
  trang khung → ca khung, so mẫu, so ảnh, impeccable, ảnh khung; trang mẫu → so mẫu, ảnh mẫu; một tệp `qa/` → bước của
  tệp đó; test đơn vị, docs, Go → không chạy; tệp console khác (khung dùng chung, `components/ui`, theme, gói) và chính
  `chonCa.ts`, hai workflow → chạy đủ. Bấm tay hay không đọc được commit cha → chạy đủ.
- `do-vo.yml`, `mau-giao-dien.yml`: bước không bị ảnh hưởng bỏ qua; `qa/do-vo.ts` lọc ca theo `QA_CHON`, dòng đầu báo
  cáo ghi "Chỉ chạy ca bị ảnh hưởng: x/35 ca khung, y/z ca màn thật (module); bỏ n ca …" hoặc "Chạy đủ mọi ca.". Tóm
  tắt lượt chạy (GITHUB_STEP_SUMMARY) ghi từng tệp đổi và lý do.
- Không dùng dòng `Ca:` trong thông điệp commit: máy tự suy đủ, điều phối vẫn chỉ đẩy SHA.
- Đo trên GitHub (điều phối kiểm 19/12): lượt A 5a86401e (đổi workflow nên chạy đủ): do-vo 50480822024 xanh "Chạy đủ
  mọi ca", 8 phút 42 giây; mau-giao-dien 50480821961 xanh, 7 phút 18 giây. Lượt B adcfeccf (chỉ thêm chú thích vào
  `src/shell/DangLamLai.tsx`, không vào commit này): do-vo 50481678412 xanh "0/35 ca khung, 6/6 ca màn thật; bỏ 35 ca",
  so-mau, so-anh, impeccable bỏ qua, cả lượt 1 phút 20 giây (dò vỡ 33 giây); mau-giao-dien 50481678507 xanh, 47 giây.
  Một vòng lọc 1 phút 20 giây so với khoảng 10,5 phút khi chạy đủ.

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
- Phần 2: `components/ui/input, textarea, select, combobox, input-group` (nền); `ui/fieldStyles.inpBox`, `ui/Input`,
  `ui/Choice` (ô chọn một trong nhiều), `ui/Fields` (bỏ vá); `shared/khung/page-header`, `pager` (bỏ vá);
  `ui/DataTable` (`useKeepRows`, dùng ở mọi màn có bảng `src/ui`); `screens/don/OrderList` (giữ danh sách cũ khi đổi
  nhóm, không bấm dòng khi dòng là bản cũ); ô ngày `audit/AuditLog`, `reports/PeriodPicker`, `order-requests/StatusPanel`
  và CSS của chúng (`.input` → `.ui-inp`); ~30 tệp đổi `rounded-r` → `rounded-lg`; `theme-cu.css` bỏ `--radius-r`;
  `ui/cn.ts`, `shared/khung/cn.ts` bỏ tên góc `r`.
- 719b: `console/src/shell/{App,Banner,Layout,SearchPalette,DangLamLai}.tsx`, `app/router.tsx`, `main.tsx`, `app.css`,
  `shared/index.ts` (bỏ export của bộ cũ, `OrderForm`), 38 `screens/*/route.tsx`, `screens/don/labels.ts`,
  `vite.config.ts`; `docs/danh-muc-dung-chung.md` sinh lại (`make catalog`). Không đổi Go, OpenAPI, SQL.
- Test sẽ chạy: `cd console && npx vitest run` (cả bộ), `npx tsc --noEmit`, `npx eslint .`; cổng kiểm của task trên
  GitHub (gồm so ảnh, máy dò vỡ).
- Module Đơn (19/12): màn mới `screens/don/{OrderList,OrderPanel,OrderMoney,OrderReturns,OrderShipping,OrderDuplicates,
  OrderRedirect,PackBulk,BulkShipDialog,StepBar}.tsx`; chuyển lại từ 41cddb47 (chỉ phần thuần): `don/{listRules,orderData,
  donTestkit}`, `payments/{paymentRules,exchangeData}`, `shipping/{useShipment,quoteRules,parcelRules}`,
  `warehouse/{warehouseRules,LabelBatchDialog,PickingListPrint}`. Đường màn: `/don`, `/don/:id` (chuyển về `/don?mo=`),
  `/don/trung`, `/warehouse/pack`, `/warehouse/picking-list` (`route.tsx` của don, warehouse). Dùng chung: `shared/khung`
  `useDevicePref` (pager), `DataTable.flash`, `print:hidden` trong `app-shell`, `Code cut` + `CutText` trong `cells`
  (OneLine, Clamp, TagLine, MoreTag, FirstAndMore mở ô nổi khi bấm). QA: `qa/manThat.ts` (ca don-*), `qa/fakeApi.ts`
  (`total`/`count` khớp số dòng). API ghi gọi qua client sinh, mỗi lần ghi một Idempotency-Key: confirm, pending, cancel,
  update đơn, assign, ghi chú, gửi hãng, in nhãn, đóng gói, hủy vận đơn, đồng bộ, ghi phiếu thu, chi/miễn hoàn, tạo, nhận,
  hủy, đóng phiếu trả, xử lý đơn trùng. Không đổi Go, OpenAPI, SQL.
- 719e (19/12): chế độ dev dữ liệu giả để chủ shop duyệt trên Mac. `console/qa/devGia.ts` (middleware), `vite.config.ts`
  (plugin chỉ ở mode "gia", cổng 5163, bỏ proxy api), `package.json` (`dev:gia`). Không đổi màn, Go, OpenAPI, SQL; bản
  dựng không đổi (plugin `apply: "serve"`, chỉ nạp khi mode "gia").
- 719f (20/12, chủ shop duyệt trên 5163): `shared/khung/dialogs.tsx` (tiêu đề, mô tả của mọi hộp `wrap-anywhere`);
  `shared/khung/theme.css` (ô tìm của Command, Combobox nền trắng viền `--input`; tab bấm chuột không viền, trừ khi
  `html[data-ban-phim]`); `shared/khung/app-shell.tsx` (`useKeyboardMark` gắn `data-ban-phim` khi dùng phím di chuyển
  focus); `screens/don/OrderList.tsx` (hàng nhóm, bước đóng gói, nhãn: Tabs mặc định của shadcn thay `line` và
  ToggleGroup); `OrderDuplicates.tsx` (nút trong hộp không ghép mã); `qa/manThat.ts` (ca `don-hop-*` mở hộp ở tron, 1512
  và 390). Mọi màn dùng hộp, Tabs, ô tìm ⌘K của khung đều đổi theo.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `shared/khung` (AppShell, `formatCount`); shadcn Tabs,
  Sheet, Tooltip đã cài; `shell/SearchPalette`, `SettingsToc`, `NavCountSink`, `useAccount`, `useSystemAttention`,
  `app/menu.buildMenu` của vỏ cũ.
- Dùng lại / viết mới vì: dùng lại hết; vỏ chỉ thêm hàng tab con (Tabs `variant="line"` của shadcn) và tấm "Thêm"
  (Sheet). Không thêm thư viện (bỏ hai gói phông).
- Phần 2, cổng kiểm `ci-task.sh` (run 50355559948) báo 3 đoạn trùng mới (jscpd); cả ba đã gộp ở commit đổi cấu trúc
  riêng: hàm `subscribeMedia` (theo dõi mốc matchMedia) chuyển ra `shared/media.ts` (vào danh mục qua `shared/index.ts`)
  cho khung `list-detail` và `InboxTopBar` cùng dùng (màn cũ không được nhập khung, luật `crm/khong-dung-bo-cu`, nên
  không đặt trong khung); test Đơn gom `pickCancelGroup`, test vỏ gom `callbacks(n)`. `jscpd` máy: 0 đoạn trùng.
- Module Đơn: logic thuần lấy lại từ bộ cũ (41cddb47) thay vì viết mới: `returnRules`, `receiveRules`, `paymentRules`,
  `shipmentRules`, `quoteRules`, `parcelRules`, `warehouseRules`. Màn vẽ bằng `shared/khung` + shadcn. jscpd báo 7 đoạn
  trùng: 6 với mẫu `khung1812/DonMau.tsx` (mẫu đã chốt, sẽ bỏ khi xong bước 4) → bỏ mẫu khỏi jscpd như tiền lệ `mau1812`;
  1 đoạn localStorage trùng Hộp chat → `useDevicePref`. Thêm 1 đoạn đọc lịch sử đơn → `useTimeline` (orderData). Máy: 0
  đoạn trùng.

- 719e: dùng lại `fakeResponse` (qa/fakeApi.ts) và hồ sơ `PROFILES` (qa/hardData.ts), cùng nguồn với máy dò vỡ; chỉ viết
  mới lớp nối vào Vite (middleware connect). Không thêm thư viện.

## Soát thiết kế

719b: 5.1–5.10, 6.1–6.12 không áp dụng (không chạm máy chủ, dữ liệu, quyền). 6.13: đường của màn không có quyền vẫn
hiện "Không có quyền" (router giữ `canSee`), hộp tìm vẫn chỉ gọi API loại có quyền (test "thiếu quyền xem màn nào…").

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
| Phần 2: đổi nhóm khi danh sách mới chưa về: bảng cũ mờ, khóa, không khung xương; đầu trang giữ dòng mô tả | `OrderList.test.tsx` "đổi nhóm khi danh sách mới chưa về…", "mở màn lần đầu, danh sách chưa về…", "nhóm cũ không có đơn, đổi nhóm…" (đỏ trên mã trước, xanh trên mã mới) | `npx vitest run src/ui src/screens/don` | qua |
| Phần 2: bảng `src/ui` giữ dòng cũ khi đang tải; khác bộ cột hoặc sau lỗi thì khung xương | `DataTable.test.tsx` "đổi tab, lọc…", "danh sách cũ rỗng, đang tải danh sách mới…", "đổi sang bảng có cột khác…", "lỗi rồi tải lại…" (ca đầu, ca rỗng đỏ trên mã trước) | `npx vitest run src/ui src/screens/don` | 515 qua |
| Phần 2: mọi ô nhập nền trắng, viền #cbd3e3, góc 8px | xem tận mắt (Vite 4292 + API giả), dò bằng JS mọi ô của khung mẫu và các nhóm route | đo `getComputedStyle` | chỉ còn ô "Chọn tỉnh trước" (đang khóa) nền xám, đúng ý; Nhật ký thao tác: mọi ô 40px, trắng, góc 8px |
| Phần 2: đổi tab không giật | xem tận mắt, đo `layout-shift` và từng khung hình | Đơn hàng (6 nhóm), Sản phẩm (4 tab) | không còn khung xương, đầu bảng đứng yên; Sản phẩm 0 dịch chuyển; Đơn còn 0,032 do hàng nhãn con của nhóm có/không (đúng thiết kế) |
| Phần 2: cả bộ | — | `npx tsc --noEmit`; `npx eslint .`; `npx prettier --check src`; `npx vitest run` | 0 lỗi; 1 cảnh báo cũ; sạch; 288 tệp, 3369 test qua |
| Phần 1, 2: cổng kiểm của task (tĩnh, jscpd, test-guard, test gói đổi) | — | `scripts/agent/ci-task.sh` (từ xa) | lần 1 đỏ jscpd, test-guard (run 50355559948, đã sửa ở e131b0fa); lần 2 `CI-TASK XANH` run 50360724569 |
| Phần 1, 2: ảnh chụp, máy dò vỡ trên GitHub | — | đẩy lên `ci/mau-1812` (điều phối) | 824a0a38: do-vo 50351066172, mau-giao-dien 50351066299 xanh; 75c3b638: do-vo 50355488313, mau-giao-dien 50355488275 xanh; gói ảnh 192 ảnh, không có ảnh lệch |
| Phần 1: kiểu, lint | — | `npx tsc --noEmit`; `npx eslint .`; `npx prettier --check src` | 0 lỗi; eslint 0 lỗi (1 cảnh báo cũ ConversationList); prettier sạch |

| Đơn: danh sách theo nhóm, chọn nhiều xác nhận gửi version, đọc lại dòng khi order.changed, 403, xác nhận trong khung → đơn kế, hủy đơn, đóng gói, số đếm về chậm không nhỏ hơn số dòng | `OrderList.test.tsx` (14 ca, thêm "đổi nhóm khi danh sách mới chưa về: mờ, khóa", "số đếm về mà không có nhóm đang xem", "máy chủ lỗi 500: không ghi đang tải, không ghi số 0") | `cd console && npx vitest run src/screens/don` | qua |
| Đơn: ghi phiếu thu, quá hạn mức không gửi, ẩn khi thiếu quyền, miễn hoàn cần lý do, chi hoàn mặc định số còn lại | `OrderMoney.test.tsx` (5 ca) | như trên | qua |
| Đơn: tạo phiếu trả gửi dòng + số lượng, chưa chọn dòng không gửi, đổi hàng cần order.create, nhận hàng khóa tới khi đủ số, hủy phiếu hỏi lại, thiếu quyền không có nút | `OrderReturns.test.tsx` (6 ca) | như trên | qua |
| Đơn: hiện vận đơn, hủy vận đơn cần lý do, thiếu quyền không có nút, Gửi hãng khi đã xác nhận | `OrderShipping.test.tsx` (4 ca, có "hãng từ chối (409 giá cũ): báo lý do") | như trên | qua |
| Đơn trùng: sản phẩm chung tô nền, Không trùng, hủy bên trái/phải gửi version, đơn đã gửi hãng, 409, thiếu quyền | `OrderDuplicates.test.tsx` (6 ca) | như trên | qua |
| Chữ cắt, "+N": bấm, chạm xem đủ; chữ đủ thì cú bấm đi tiếp; trong nút thì thuộc về nút | `shared/khung/cells.test.tsx` (6 ca, có "trong dòng mở được: cú bấm mở dòng") | `npx vitest run src/shared/khung` | qua |
| API giả: số đếm khớp số dòng | `qa/fakeApi.test.ts` "số đếm đơn khớp số dòng" | `npx vitest run qa` | qua |
| Đơn: cả bộ | — | `npx tsc --noEmit`; `npx eslint .`; `npx vitest run`; `make jscpd`; `make catalog` | 0 lỗi; sạch; 107 tệp, 1078 test qua; 0 đoạn trùng; danh mục khớp |
| Đơn: cổng kiểm task | — | `ci-task.sh` của task | XANH run 50488698656; sau sửa theo soat-anh: XANH run 50496474139; cây cuối (sau reviewer opus): XANH run 50507730427 |
| Đơn: máy dò vỡ + ảnh màn thật | 57 ca khung + 30 ca màn thật | GitHub do-vo 50492423272, mau-giao-dien 50492423219 (SHA tạm 7a5eb678); bản cuối: do-vo 50507746028, mau-giao-dien 50507746005 (SHA tạm 58931555) | 0 lỗi, 0 lỗi JS, so-mau 0 lệch; bản cuối 0 lỗi, 0 lỗi JS |

| 719e: /api trả lời giả theo hồ sơ (tron 10 đơn, loi 500, tai không trả lời), đường khác đi tiếp, hồ sơ sai tên báo ngay | `qa/devGia.test.ts` (3 ca) | `cd console && npx vitest run qa/devGia.test.ts` | 3 qua |
| 719e: cổng kiểm | — | `ci-task.sh` của task | XANH run 50510590737 |
| 719e: chạy thật | — | `npm run dev:gia`, mở http://127.0.0.1:5163/don | trang Đơn hàng hiện dữ liệu hồ sơ tron; `/api/v1/orders/counts` trả 200 |

| 719f: hộp hỏi lại, hộp nhập không tràn với chữ dài | ca máy dò vỡ `don-hop-huy`, `-thu`, `-chi`, `-mien`, `-nhan-tra`, `-trung` (tron, 1512 và 390) | GitHub do-vo, cuối cùng trên 7e7dcd05 (Task 722c), run 50524894270 | XANH: 0 lỗi, 0 ca sập, 0 lỗi JS |
| 719f: đổi nhãn nút (Đơn trùng "Hủy đơn này", "Gửi yêu cầu hủy"), bước đóng gói là tab | `OrderDuplicates.test.tsx`, `OrderList.test.tsx` (chọn theo nhãn, vai trò mới) | `cd console && npx vitest run` | 108 tệp, 1081 test qua |

## Test bị xóa hoặc tắt

719b (222 tệp test, đọc lại bằng `git show 41cddb47:console/<đường>`). Trong đó 30 tệp là test nghiệp vụ (luật, tính
tiền, hook) nằm cạnh màn cũ, task làm lại module nên lấy lại khi dùng lại luật đó: `birthday-gifts/birthdayRules.test.ts`, `cai-dat-don/settingsRules.test.ts`, `carriers/carrierRules.test.ts`, `carriers/exampleFor.test.ts`, `cod/codRules.test.ts`, `feedback/feedbackRules.test.ts`, `flash-sales/flashRules.test.ts`, `inbox/conversation/conversationRules.test.ts`, `inventory/WarehouseSelect.test.ts`, `inventory/m7.css.test.ts`, `inventory/stocktakeRules.test.ts`, `inventory/useBarcodeScan.test.ts`, `jobs/jobsRules.test.ts`, `khach/customerRules.test.ts`, `live/useLiveComments.test.ts`, `ma-giam-gia/couponRules.test.ts`, `order-requests/requestRules.test.ts`, `payments/paymentRules.test.ts`, `products/productRules.test.ts`, `reports/cover.test.ts`, `roles/roleRules.test.ts`, `service-keys/serviceKeyRules.test.ts`, `shipping/SendForm.test.ts`, `shipping/shipmentRules.test.ts`, `warehouse/warehouseRules.test.ts`, `web-banners/ProductPicker.test.ts`, `web-banners/listEditor.test.ts`, `web-campaigns/campaignRules.test.ts`, `web-carriers/webCarrierRules.test.ts`, `web-looks/lookRules.test.ts`.
  - `console/e2e/cai-dat-don.spec.ts`, `console/e2e/carriers.spec.ts`, `console/e2e/cod.spec.ts`, `console/e2e/don.spec.ts`, `console/e2e/errors.spec.ts`, `console/e2e/health.spec.ts`, `console/e2e/hoi-thoai.spec.ts`, `console/e2e/imports.spec.ts`, `console/e2e/inbox.spec.ts`, `console/e2e/inventory.spec.ts`, `console/e2e/khach.spec.ts`, `console/e2e/len-don.spec.ts`, `console/e2e/lost-files.spec.ts`, `console/e2e/ma-giam-gia.spec.ts`, `console/e2e/mo-so-hang-hoan.phone.spec.ts`, `console/e2e/order-requests.spec.ts`, `console/e2e/product-article.spec.ts`, `console/e2e/product-edit.spec.ts`, `console/e2e/product-images.spec.ts`, `console/e2e/products.spec.ts`, `console/e2e/roles.spec.ts`, `console/e2e/staff.spec.ts`, `console/e2e/stock-documents.spec.ts`, `console/e2e/stocktake.phone.spec.ts`, `console/e2e/suppliers.spec.ts`, `console/e2e/van-chuyen-sau-gui.spec.ts`, `console/e2e/van-chuyen.spec.ts`, `console/e2e/warehouse.spec.ts`, `console/e2e/web-looks.spec.ts`
  - `console/qa/testCu.test.ts`
  - `console/src/screens/audit/AuditLog.test.tsx`
  - `console/src/screens/auto-dispatch/AutoDispatchPage.test.tsx`, `console/src/screens/auto-dispatch/BreakerCard.test.tsx`, `console/src/screens/auto-dispatch/ShadowReport.test.tsx`
  - `console/src/screens/birthday-gifts/BatchList.test.tsx`, `console/src/screens/birthday-gifts/BirthdayGifts.test.tsx`, `console/src/screens/birthday-gifts/CustomersTab.test.tsx`, `console/src/screens/birthday-gifts/SettingsTab.test.tsx`, `console/src/screens/birthday-gifts/birthdayRules.test.ts`
  - `console/src/screens/bo-component/ComponentGallery.test.tsx`
  - `console/src/screens/cai-dat-don/OrderSettings.test.tsx`, `console/src/screens/cai-dat-don/settingsRules.test.ts`
  - `console/src/screens/carriers/CarrierAccountDetail.test.tsx`, `console/src/screens/carriers/CarrierAccountsPage.test.tsx`, `console/src/screens/carriers/FulfillmentSettingsPage.test.tsx`, `console/src/screens/carriers/carrierRules.test.ts`, `console/src/screens/carriers/exampleFor.test.ts`
  - `console/src/screens/cod/ImportDialog.test.tsx`, `console/src/screens/cod/ListsPage.test.tsx`, `console/src/screens/cod/StatementDetailPage.test.tsx`, `console/src/screens/cod/StatementsPage.test.tsx`, `console/src/screens/cod/codRules.test.ts`
  - `console/src/screens/ctv/ActionDialog.test.tsx`, `console/src/screens/ctv/CtvList.test.tsx`, `console/src/screens/ctv/CtvProfile.test.tsx`, `console/src/screens/ctv/LedgerPage.test.tsx`, `console/src/screens/ctv/PayoutRuns.test.tsx`, `console/src/screens/ctv/ProfileInList.test.tsx`, `console/src/screens/ctv/ReportPage.test.tsx`, `console/src/screens/ctv/SettingsPage.test.tsx`
  - `console/src/screens/dispatch-review/DispatchReviewPage.test.tsx`
  - `console/src/screens/don/DuplicatePairs.test.tsx`, `console/src/screens/don/OrderDetail.test.tsx`, `console/src/screens/don/OrderList.test.tsx`, `console/src/screens/don/OrderWork.test.tsx`, `console/src/screens/don/ReturnDialog.test.tsx`
  - `console/src/screens/errors/ErrorsPage.test.tsx`
  - `console/src/screens/feedback/FeedbackList.test.tsx`, `console/src/screens/feedback/feedback640.test.tsx`, `console/src/screens/feedback/feedbackRules.test.ts`
  - `console/src/screens/flash-sales/FlashSaleEditor.test.tsx`, `console/src/screens/flash-sales/FlashSaleList.test.tsx`, `console/src/screens/flash-sales/flashRules.test.ts`
  - `console/src/screens/health/route.test.tsx`
  - `console/src/screens/imports/ImportPage.test.tsx`
  - `console/src/screens/inbox/ConversationList.test.tsx`, `console/src/screens/inbox/FollowUps.test.tsx`, `console/src/screens/inbox/InboxPage.test.tsx`, `console/src/screens/inbox/conversation/AssigneePill.test.tsx`, `console/src/screens/inbox/conversation/AttachmentView.test.tsx`, `console/src/screens/inbox/conversation/CommentActions.test.tsx`, `console/src/screens/inbox/conversation/Composer.test.tsx`, `console/src/screens/inbox/conversation/ConversationView.test.tsx`, `console/src/screens/inbox/conversation/MessageBubble.test.tsx`, `console/src/screens/inbox/conversation/PostCard.test.tsx`, `console/src/screens/inbox/conversation/PresenceBar.test.tsx`, `console/src/screens/inbox/conversation/SendStatus.test.tsx`, `console/src/screens/inbox/conversation/TagBar.test.tsx`, `console/src/screens/inbox/conversation/conversationRules.test.ts`, `console/src/screens/inbox/platform.test.tsx`, `console/src/screens/inbox/side-panel/CallResultDialog.test.tsx`, `console/src/screens/inbox/side-panel/CustomerCard.test.tsx`, `console/src/screens/inbox/side-panel/OrderPanel.test.tsx`, `console/src/screens/inbox/side-panel/SidePanel.test.tsx`
  - `console/src/screens/inventory/Balances.test.tsx`, `console/src/screens/inventory/DocumentEdit.test.tsx`, `console/src/screens/inventory/DocumentList.test.tsx`, `console/src/screens/inventory/Stocktake.test.tsx`, `console/src/screens/inventory/SupplierPicker.test.tsx`, `console/src/screens/inventory/Suppliers.test.tsx`, `console/src/screens/inventory/WarehouseSelect.test.ts`, `console/src/screens/inventory/legacy/LegacyReturn.test.tsx`, `console/src/screens/inventory/m7.css.test.ts`, `console/src/screens/inventory/opening/CountImport.test.tsx`, `console/src/screens/inventory/opening/OpeningStocktakePage.test.tsx`, `console/src/screens/inventory/stocktakeRules.test.ts`, `console/src/screens/inventory/useBarcodeScan.test.ts`
  - `console/src/screens/jobs/JobsPage.test.tsx`, `console/src/screens/jobs/jobsRules.test.ts`
  - `console/src/screens/kenh/AutomationForms.test.tsx`, `console/src/screens/kenh/ChannelsPage.test.tsx`, `console/src/screens/kenh/FacebookCallback.test.tsx`, `console/src/screens/kenh/SystemTokenForm.test.tsx`, `console/src/screens/kenh/TemplatesPage.test.tsx`
  - `console/src/screens/khach/CustomerList.test.tsx`, `console/src/screens/khach/CustomerProfile.test.tsx`, `console/src/screens/khach/ImportDialog.test.tsx`, `console/src/screens/khach/MergeView.test.tsx`, `console/src/screens/khach/ProfileFeedback.test.tsx`, `console/src/screens/khach/ProfileInList.test.tsx`, `console/src/screens/khach/TagRuleEditor.test.tsx`, `console/src/screens/khach/customerRules.test.ts`, `console/src/screens/khach/khach640.test.tsx`
  - `console/src/screens/len-don/OrderForm.test.tsx`, `console/src/screens/len-don/OrderPage.test.tsx`
  - `console/src/screens/live/ClaimPanel.test.tsx`, `console/src/screens/live/LiveCommentList.test.tsx`, `console/src/screens/live/PendingDraftsPage.test.tsx`, `console/src/screens/live/useLiveComments.test.ts`
  - `console/src/screens/ma-giam-gia/CouponDetail.test.tsx`, `console/src/screens/ma-giam-gia/CouponList.test.tsx`, `console/src/screens/ma-giam-gia/couponRules.test.ts`
  - `console/src/screens/ops-lists/CallbackHistory.test.tsx`, `console/src/screens/ops-lists/CallbacksPage.test.tsx`, `console/src/screens/ops-lists/OtherLists.test.tsx`
  - `console/src/screens/order-requests/DetailInList.test.tsx`, `console/src/screens/order-requests/RequestDetail.test.tsx`, `console/src/screens/order-requests/RequestList.test.tsx`, `console/src/screens/order-requests/requestRules.test.ts`
  - `console/src/screens/payments/CodAdjustmentDialog.test.tsx`, `console/src/screens/payments/OrderRefundsCard.test.tsx`, `console/src/screens/payments/PaymentsBox.test.tsx`, `console/src/screens/payments/RefundObligationsPage.test.tsx`, `console/src/screens/payments/paymentRules.test.ts`
  - `console/src/screens/products/ArticleEditor.test.tsx`, `console/src/screens/products/ImageManager.test.tsx`, `console/src/screens/products/ProductEdit.test.tsx`, `console/src/screens/products/ProductList.test.tsx`, `console/src/screens/products/VariantGrid.test.tsx`, `console/src/screens/products/productRules.test.ts`
  - `console/src/screens/reports/BestSellers.test.tsx`, `console/src/screens/reports/CarriersReport.test.tsx`, `console/src/screens/reports/Dashboard.test.tsx`, `console/src/screens/reports/DashboardCharts.test.tsx`, `console/src/screens/reports/DiscountsReport.test.tsx`, `console/src/screens/reports/DrilldownPanel.test.tsx`, `console/src/screens/reports/MovementsReport.test.tsx`, `console/src/screens/reports/OrdersReport.test.tsx`, `console/src/screens/reports/OrdersSummary.test.tsx`, `console/src/screens/reports/PeriodPicker.test.tsx`, `console/src/screens/reports/ProductsExportButton.test.tsx`, `console/src/screens/reports/ReportBanners.test.tsx`, `console/src/screens/reports/RunsPage.test.tsx`, `console/src/screens/reports/StockReport.test.tsx`, `console/src/screens/reports/cover.test.ts`
  - `console/src/screens/returns/CorrectionDialog.test.tsx`
  - `console/src/screens/roles/roleRules.test.ts`
  - `console/src/screens/service-keys/ServiceKeys.test.tsx`, `console/src/screens/service-keys/serviceKeyRules.test.ts`
  - `console/src/screens/shipping/AddressFeePreview.test.tsx`, `console/src/screens/shipping/SendForm.test.ts`, `console/src/screens/shipping/ShipmentCard.test.tsx`, `console/src/screens/shipping/ShippingPanel.test.tsx`, `console/src/screens/shipping/shipmentRules.test.ts`
  - `console/src/screens/warehouse/LabelBatchDialog.test.tsx`, `console/src/screens/warehouse/PickingListPrint.test.tsx`, `console/src/screens/warehouse/ReturnReceiptPage.test.tsx`, `console/src/screens/warehouse/ShipmentsToPackPage.test.tsx`, `console/src/screens/warehouse/warehouseRules.test.ts`
  - `console/src/screens/web-banners/BannerEditor.test.tsx`, `console/src/screens/web-banners/ProductPicker.test.ts`, `console/src/screens/web-banners/listEditor.test.ts`
  - `console/src/screens/web-campaigns/CampaignEditor.test.tsx`, `console/src/screens/web-campaigns/CampaignList.test.tsx`, `console/src/screens/web-campaigns/campaignRules.test.ts`
  - `console/src/screens/web-carriers/WebCarriers.test.tsx`, `console/src/screens/web-carriers/webCarrierRules.test.ts`
  - `console/src/screens/web-intake/WebIntake.test.tsx`
  - `console/src/screens/web-looks/LookEditor.test.tsx`, `console/src/screens/web-looks/lookRules.test.ts`
  - `console/src/ui/ActionMenu.test.tsx`, `console/src/ui/BulkResult.test.tsx`, `console/src/ui/Button.test.tsx`, `console/src/ui/Calendar.test.tsx`, `console/src/ui/Choice.test.tsx`, `console/src/ui/Combobox.test.tsx`, `console/src/ui/DataTable.test.tsx`, `console/src/ui/DateFields.test.tsx`, `console/src/ui/DateInput.test.ts`, `console/src/ui/Dialog.test.tsx`, `console/src/ui/Display.test.tsx`, `console/src/ui/Fields.test.tsx`, `console/src/ui/FileDrop.test.tsx`, `console/src/ui/Form.test.tsx`, `console/src/ui/FormDialog.test.tsx`, `console/src/ui/Guide.test.tsx`, `console/src/ui/Input.test.tsx`, `console/src/ui/Layout.test.tsx`, `console/src/ui/Notice.test.tsx`, `console/src/ui/PageState.test.tsx`, `console/src/ui/SaveBar.test.tsx`, `console/src/ui/Stack.test.tsx`, `console/src/ui/WorkPanel.test.tsx`, `console/src/ui/cn.test.ts`, `console/src/ui/deletedStatus.test.ts`, `console/src/ui/dialogHost.test.tsx`, `console/src/ui/fieldFormat.test.ts`, `console/src/ui/statusTone.test.ts`, `console/src/ui/toast.test.tsx`, `console/src/ui/useConflict.test.tsx`, `console/src/ui/useLongPress.test.tsx`, `console/src/ui/useUnsavedGuard.test.tsx`
- Sửa, không xóa: `shell/Layout.test.tsx` (bỏ 2 ca mục lục Cài đặt cũ; ca ⌘K theo hộp tìm mới; ca không có quyền đọc
  chữ thay vì heading; ca lề `.main` đổi thành không còn lề), `shell/settings.test.tsx` (bỏ 4 ca mục lục Cài đặt cũ),
  `shell/SearchPalette.test.tsx` (viết lại theo Command: 13 ca, thêm "chưa gõ → Đi tới màn", "ngừng gõ 0,3 giây tự
  tìm"), `src/lint-guard.test.ts` (bỏ 3 ca soát `src/ui` và CSS cũ), `screens/don/labels.test.ts` (bỏ kiểm `tone`),
  `screens/ops-lists/route.test.tsx` (chưa có số đếm).


- `shell/Layout.test.tsx` viết lại cho vỏ mới: bỏ các ca của vỏ cũ không còn (mục mở xuống của menu trái, ☰ và menu
  trượt, nút tài khoản trên điện thoại, đường dẫn `.top-trail` ở thanh trên); thay bằng ca hàng tab con, tấm "Thêm" (mở,
  đi tới màn, Esc trả focus), ảnh tài khoản, màn `khung: true`. `settings.test.tsx`: số trên mục Cài đặt và góc tài
  khoản đọc theo vỏ mới (aria-label thay lớp `.nav-n`, `.side-user`). `ui/Layout.test.tsx`: ca "ô #top-crumb đưa đường
  dẫn lên thanh trên" thay bằng ca đường dẫn trong trang (vỏ mới không có ô đó).
- `console/qa/so-anh.spec.ts`: `test.skip` khi một ca chưa có ảnh chuẩn chủ shop OK. Không do task này thêm: có từ
  Task 718 (commit 269e2ad8 trên nhánh gốc `ui/khung-1812`, chưa gộp vào main, lý do ghi ở `docs/tasks/task-718.md`
  mục này); test-guard so với điểm tách của main nên báo lại ở đây.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- API giả không có đơn đã xác nhận chưa gửi, vận đơn chờ thu gom, đơn đã giao: máy dò vỡ chưa mở được hộp Gửi SPX, Hủy
  vận đơn, Tạo phiếu trả ở dữ liệu khó (719f). "Xác nhận đơn" không có hộp (ghi thẳng).

- Đơn phần 2: khối Vận chuyển chưa chuyển các việc ít dùng của bộ cũ: đổi địa chỉ qua hãng, ghi giao một phần, đảo
  "Thành công", cập nhật trạng thái tay (vận đơn nhập mã tay/tự giao), "Khách hủy — yêu cầu hoàn", băng tin nhắn hoàn,
  khung COD bốn ngăn, bảng so phí nhiều hãng. Mã cũ ở `git show 41cddb47:console/src/screens/shipping/`. Chủ shop
  chốt 20/12 ("ko thì làm sau đi, ưu tiên làm các module cho xong hết đi"): làm sau các module, nhưng **phải xong trước
  khi CRM thay bản cũ**.

- Phần 2: ô của màn cũ cao 40px (44px điện thoại), ô của khung 36px; mỗi hệ đồng đều trong nó, thống nhất khi màn cũ
  chuyển sang khung (bước 5).
- Viền ô `--input` (#cbd3e3) trên nền trắng dưới mức tương phản 3:1 cho thành phần không phải chữ; đây là màu theme mới
  chủ shop đã chốt, cần chủ shop quyết nếu muốn đậm hơn.
- `components/ui/*` đã sửa nền: chạy `npx shadcn add --overwrite` sẽ mất sửa đổi này.

- Hộp Nhận hàng, Hủy phiếu trả giữ bản phiếu đọc lúc mở: gặp 409 `version_conflict` có câu báo nhưng bấm lại vẫn gửi
  version cũ, phải đóng rồi mở lại (reviewer opus 19/12, không bắt buộc). Trường tiền tên đúng `total` trong API giả nhận
  số dòng (chỉ ảnh QA).

## Reviewer

Phần 1 (đổi vỏ), agent `reviewer` (Sonnet), hai lượt.
- Lượt 1: CẦN SỬA, 3 phát hiện. (1) `inbox.css` ẩn thanh vỏ theo lớp cũ `.tabbar`, `.top` đã bỏ, và chiều cao tính theo
  56px cũ. (2) Chip, chuông của Hộp chat dựng vào `#top-slot` đang ẩn trên điện thoại. (3) Đường dẫn `PageHeader` còn
  portal thừa, điện thoại mất "‹ mục cha". Cả ba đã sửa (mục Ảnh hưởng, bảng bằng chứng).
- Lượt 2: ĐẠT, không còn phát hiện phải sửa. Ghi chú không bắt buộc: trên điện thoại, băng mất mạng trên Hộp chat làm
  trang cuộn thêm bằng chiều cao băng (hiếm, không sai dữ liệu); luật "‹ mục cha" áp cho mọi `PageHeader` có đường dẫn,
  cần xem lại bằng mắt khi làm các commit Đơn hàng.

Phần 2, agent `reviewer` (Sonnet).
- Lượt 1: CẦN SỬA, 1 phát hiện. Danh sách cũ rỗng vẫn được giữ: đổi tab lúc đang tải hiện câu trống của tab mới (nút
  trong đó bấm được) thay vì khung xương; Đơn hàng bị cùng lỗi qua `keepPreviousData`. Đã sửa: chỉ giữ khi lần trước có
  dòng; Đơn hàng đưa bản cũ rỗng về "đang tải"; thêm 2 ca test (đỏ trước khi sửa). Kèm theo ghi chú của reviewer: thanh
  chọn nhiều khóa khi danh sách là bản cũ (`busy` gồm `isPlaceholderData`).
- Lượt 2: ĐẠT, không còn phát hiện phải sửa; không thấy hồi quy (làm mới định kỳ không khóa bảng vì `isPlaceholderData`
  chỉ đúng khi khóa truy vấn đổi).
- Commit gộp đoạn trùng (đổi cấu trúc, sau ci-task đỏ jscpd): ĐẠT, hành vi giống hệt (mốc 1023px, 767px giữ nguyên; hàm
  đăng ký tạo một lần ở cấp module), test khẳng định cùng điều.

Module Đơn (19/12), agent `reviewer` model opus (điều phối đòi opus cho phần nối nút thao tác đơn), 52 tệp đã stage.
- Lượt 1: CẦN SỬA, 2 phát hiện. (1) Gửi hãng một đơn ở khối Vận chuyển mà hãng từ chối (409 `quote_stale`, 422, 5xx)
  thì im lặng: `onDone` bỏ qua kết quả. Đã sửa: hộp đóng, khối ghi lý do (`role=alert`), "chưa rõ kết quả" dùng câu
  `TEXT_UNSURE`; ca `OrderShipping.test` "hãng từ chối (409 giá cũ)" đỏ trên bản cũ. (2) Đổi nhóm khi danh sách mới chưa
  về: bảng khung vẽ dòng của nhóm cũ như dữ liệu thật (bấm, chọn được). Đã sửa ở `DataTable`: khi `pager.busy` và đang
  "ready" thì làm mờ, `inert`, `aria-busy`; ca `OrderList.test` "đổi nhóm khi danh sách mới chưa về" đỏ trên bản cũ.
  Ghi chú không bắt buộc đã làm: "In nhãn" chỉ hiện khi có quyền của trang Đóng gói (`fulfillment.pack`,
  `inventory.read`); chú thích `states()` trong `qa/manThat.ts` về đúng chỗ. Ghi chú để lại: xem "Việc phát hiện thêm".
- Lượt 2 (opus): ĐẠT, không còn phát hiện phải sửa. Đã soát hai chỗ sửa, "In nhãn", `qa/manThat.ts` và mọi màn dùng
  `DataTable` khung: làm mới 20 giây và đọc lại khi `order.changed` không khóa bảng (`isPlaceholderData` chỉ đúng khi khóa
  truy vấn đổi); màn khác không truyền `pager.busy` nên không đổi; câu báo gửi hãng không mang sang đơn khác
  (`OrderView` có `key`).

719e, agent `reviewer` (Sonnet): ĐẠT, không phát hiện phải sửa. `dev`, `build`, vitest không nạp plugin (mode khác
"gia"); không gọi mạng; stream, hang, 204 khớp `routeFakeApi`. Ghi chú để lại: kênh stream chưa `flushHeaders` (màn
không dựa vào `onopen`); nhánh 204 chưa có test riêng; cổng 5163 trùng mặc định `CRM_QA_PORT` của
`qa/khung1812-shot.ts`, chỉ chạy trên GitHub nên không vướng trên Mac.

Kết luận: ĐẠT
