# Làm lại toàn bộ giao diện CRM (chủ shop 18/12/2026)

## Chủ shop đã chốt
- Kiểu dáng **mới hoàn toàn**, không lấy mẫu cũ (ux-1612, ux-ctv) làm chuẩn. Không cần theo website.
- Chỉ tập trung việc giao diện, dừng việc giao diện khác (Task 714 lô 2, 3 gộp vào đây).
- Luật, runbook, mockup giao diện cũ đã xóa (commit fec14b8e). Bản lưu ngoài git: `~/Documents/luu-tru-ui-crm-1812/`.
- **Code là bản gốc, không Figma**: mockup dựng bằng chính code (component shadcn, dữ liệu giả); chủ shop chỉ xem ảnh chụp rồi góp ý.
- Giữ: shadcn/ui qua CLI chính thức + Tailwind + Radix (luật chung 16/12); code nghiệp vụ, API không đổi.

## Bước 1 đã chốt (chủ shop 18/12, Task 715)
- Bố cục **C "Bàn làm việc"** (thanh biểu tượng trái, danh sách và chi tiết trên cùng một màn), font IBM Plex Sans, dòng 36px.
- **Phông chữ: giữ IBM Plex Sans** (chủ shop hỏi lại sau bước 3, chốt 18/12): một phông cho cả chữ, số, mã; ba độ đậm 400/500/600.
  Không đổi phông khi chuyển module ở bước 4.
- Màu **Navy vàng**: thanh trái navy chuyển màu, ô logo và số đếm vàng, nút navy; nội dung nền sáng. Đã loại: ba bộ ấm
  theo website, bản tối, tím chàm, hồng, ngọc lục, tím hồng. Biến màu ở `console/src/mau1812/mau.css` (`data-mau="navy"`).
- **Luật trải nghiệm "Danh sách – chi tiết trong một trang"** cho mọi màn danh sách (Đơn, Sản phẩm, Kho, Khách, CTV,
  Kỳ chi, Đối soát COD, Yêu cầu về đơn…); chủ shop: "trải nghiệm xuyên suốt một chỗ", không vào ra trang khác:
  1. Vào màn: bảng rộng đủ cột để lọc, so sánh.
  2. Bấm một dòng: bảng thu thành cột trái (bộ lọc, vị trí, dòng đang chọn giữ nguyên), chi tiết hoặc form mở bên phải.
  3. Đổi dòng ngay ở cột trái hoặc ↑ ↓; × hoặc Esc về bảng rộng; còn thay đổi chưa lưu thì hỏi Lưu · Bỏ · Ở lại.
  4. Chọn nhiều dòng: thanh thao tác hàng loạt; việc đổi nhiều dữ liệu có hộp xem trước kèm đúng số lượng.
  5. Thêm mới cũng mở ở khung phải. Địa chỉ trang ghi dòng đang mở và bộ lọc (F5, gửi link mở đúng chỗ).
  6. Điện thoại: chi tiết phủ kín màn, có ← và ‹ › sang dòng kế, bộ lọc giữ nguyên.
  7. Ngoài luật: Hộp chat (luôn chia cột), Tổng quan, Báo cáo, Cài đặt, trang in. Chi tiết quá rộng có nút phóng to.
  8. Thay hộp nổi chi tiết của Task 714 (Khách, CTV, Kỳ chi, Yêu cầu về đơn, Đối soát COD) khi chuyển module ở bước 4.
  - Được: học một lần dùng mọi màn, làm hàng loạt nhanh; một khung dùng chung nên các màn không lệch kiểu.
  - Mất: mỗi màn phải chọn thêm bộ cột gọn cho cột trái; chi tiết quá rộng cần nút phóng to.
  - Tốn: khung chung dựng một lần ước 1,5–2 ngày (kèm test giữ bộ lọc, phím tắt, hỏi khi chưa lưu); mỗi màn sau ước nửa ngày (ước).
  - Cách khác: mỗi màn tự chọn hộp nổi / trang riêng / chia cột: rẻ lúc đầu nhưng là nguyên nhân app không đồng nhất.

- **Ưu tiên máy tính** (chủ shop 18/12): web trên máy tính phải không vỡ, không cắt chữ, đẹp, cân đối. Điện thoại chỉ cần
  đủ dùng (không thanh cuộn ngang, không đè chữ). Không kiểm WebKit/Safari/iPhone riêng.
- **CSS chống dữ liệu khó nằm sẵn trong khung chung** (màn ghép từ khung là có, không tự nhớ từng màn):
  chữ một dòng (ô bảng, cột trái) cắt "…" và hiện đủ khi rê chuột; tên sản phẩm, tên khách tối đa 2 dòng; chuỗi dài
  không dấu cách được ngắt giữa chữ; tiền, mã đơn, SĐT không xuống dòng và chữ số đều cột; nhãn, nút không bị bóp;
  thanh lọc, nút tự xuống hàng khi chật; bảng có độ rộng cột cố định, cột tên co giãn; mọi khối co trong flex có `min-w-0`.

- **Bộ dữ liệu khó bắt buộc cho mọi khung** (chủ shop 18/12: "cover các ca khó, thậm chí nhiều hơn, UI phải đẹp"):
  tên 120 ký tự có dấu; chuỗi 60 ký tự không dấu cách; tên có emoji; địa chỉ 3 dòng; ghi chú nhiều đoạn;
  tiền 0 đ, âm (hoàn), 1.234.567.890 đ; số lượng 0 và 99.999; 0 dòng, 1 dòng, 500+ dòng, còn trang sau;
  sản phẩm 60 biến thể; 10+ nhãn trên một dòng; không có ảnh / ảnh dọc / ảnh ngang; bảng nhiều cột ở 1280;
  nút bị ẩn vì thiếu quyền (không để lỗ hổng bố cục); đang tải, trống, lỗi, 403, đang lưu, lưu lỗi.

- **Phạm vi: làm lại toàn bộ** (chủ shop 18/12): mọi màn trong `console/src/screens/` (khoảng 40 thư mục, 14 menu),
  không ngoại trừ màn nào, kể cả cài đặt, kênh, kho, báo cáo.
- **Phân trang, danh sách** (chủ shop 18/12):
  - Danh sách cấp màn (Đơn, Sản phẩm, Khách, Kho, lịch sử, dòng thời gian…) luôn là **bảng + thanh phân trang chung**:
    luôn hiện kể cả khi 1 trang, dạng "1–50 / 1.284 đơn ‹ ›", người dùng chọn 25 / 50 / 100 dòng (mặc định 50, mỗi màn
    nhớ trên máy). Không có "Tải thêm", "Xem thêm" kiểu tải tiếp.
  - Danh sách bên trong một chi tiết, số dòng có hạn (món trong đơn, mã size/màu của một mẫu): bảng nhỏ hiện đủ, không
    phân trang. Ô chọn bài trong Cài đặt Page (Tự ẩn comment): không phân trang.
  - Thu gọn / mở rộng (`Collapsible`) chỉ cho chữ dài (ghi chú, mô tả, nội dung tin), dùng theo ngữ cảnh: "Xem thêm ▾ /
    Thu gọn ▴". Không dùng thay danh sách.
  - Ngoại lệ duy nhất: chat (danh sách cuộc chat, tin trong cuộc chat) cuộn tự tải như Zalo, Messenger.
- **Kỹ thuật khung** (chủ shop 18/12): chỉ Tailwind + biến theme shadcn, không tệp CSS tay (màu chuyển của thanh trái,
  nút viết bằng class `bg-linear-*` lấy màu theme). Bảng dùng `Table` của shadcn, không thêm TanStack Table (máy chủ đã
  phân trang, lọc, sắp). Biểu đồ dùng `chart` của shadcn (CLI tự cài recharts, ghi `docs/phu-thuoc.md`). Đổi dòng khi
  form chưa lưu: hỏi Lưu · Bỏ · Ở lại. Laptop 1280 là cỡ nhỏ nhất phải đẹp; dưới 1280 chỉ cần không vỡ.
- **Bước 2 làm theo lô, mỗi lô 2 nhịp** (phần nhìn → chủ shop OK → test, dò vỡ, reviewer):
  lô 1 = máy dò vỡ + mảnh nhỏ (Badge trạng thái, tiền, ngày, ảnh, nhãn; màu từng trạng thái gửi ảnh duyệt) + vỏ app +
  danh sách – chi tiết + thử phần nhìn 2 màn khó Lên đơn, Tổng quan để kiểm khung (chủ shop OK 18/12, ước thêm 1 ngày);
  lô 2 = form thêm/sửa + hộp thoại (xác nhận, sửa hàng loạt, kết quả từng phần). Khung cài đặt, tổng quan/báo cáo,
  chat dựng ở bước 4 khi tới module đó, dùng chung mảnh nhỏ của lô 1. Ước 3–3,5 ngày (ước, chưa đo).

- **Chủ shop xác nhận 18/12:** laptop 1280 là cỡ nhỏ nhất phải đẹp, dưới đó chỉ cần không vỡ; nhân viên dùng Chrome, Edge;
  đổi dòng khi form chưa lưu hỏi Lưu · Bỏ · Ở lại; số dòng mỗi trang (25/50/100, mặc định 50, nhớ theo màn) nằm trong
  component bảng chung; thu gọn chữ dài dùng theo ngữ cảnh, không theo ngưỡng cứng; điện thoại mở chi tiết phủ kín màn.
- **Chủ shop xác nhận 18/12 (tiếp):** thẻ khách trong hộp chat hiện 5 đơn gần nhất + link "Xem tất cả đơn" (mở màn Đơn
  lọc theo khách); khung cài đặt, báo cáo, chat dựng ở bước 4 khi tới module đó; giữ nguyên chữ trên màn (tên trạng thái,
  nút, menu, cột), chỗ nào thấy khó hiểu thì ghi ra để chủ shop quyết; nhãn vận chuyển do hãng sinh, không sửa; tờ phiếu
  nhặt hàng in A4 giữ nguyên, chỉ phần trên màn (nút In, chọn kho) theo kiểu mới.
- **Làm lại là thiết kế lại, không phải đắp giao diện mới lên màn cũ** (chủ shop 18/12): mỗi module ở bước 4 xét lại luồng
  việc, UX, bố cục, cách sắp nội dung cho đúng việc người dùng làm. Mỗi module: (1) đọc màn hiện tại, ghi chỗ rối kèm bằng
  chứng từ code; (2) đề xuất luồng mới kèm đánh đổi và các câu cần chốt; (3) chủ shop OK; (4) dựng phần nhìn, gửi ảnh;
  (5) chủ shop OK; (6) test, dò vỡ, reviewer. Luồng mới cần máy chủ làm thêm (đếm theo tab, in cả tab…) thì báo riêng:
  chạm `openapi/`, `queries/` là việc "vừa" trở lên, có tệp yêu cầu riêng.
  - Tốn: bước 4 ước 3–4 tuần thay vì 1,5–2 tuần (ước, chưa đo), vì thêm phần xét luồng và một lượt duyệt mỗi module.
- **Đóng gói, chủ shop chốt 18/12:** bỏ màn Kho → Đóng gói (`/warehouse/pack`); việc đóng gói làm ở **Đơn hàng → tab
  Đóng gói**, một nơi, một bộ chữ: các bước giữ đúng chữ màn Đơn "Chưa gửi hãng → Chờ đóng gói → Chờ hãng lấy", trong
  "Chờ đóng gói" có lọc nhanh "Chưa in nhãn"; thêm ô chọn kho (API `listOrders` đã có `warehouseId`, `packStep`: không
  sửa máy chủ). Tích ô là chọn (cả 1 đơn, hiện thanh thao tác), bấm dòng mở chi tiết bên phải (bỏ luật Task 693); thanh
  thao tác luôn hiện 3 nút theo thứ tự việc: "In phiếu lấy hàng", "In nhãn vận chuyển", "Đã đóng gói" (đổi tên từ "In
  phiếu nhặt", "In nhãn"); chi tiết một đơn có món cần lấy và 3 nút cho riêng đơn đó. Bỏ bước "Đang đóng gói" trên màn
  (máy chủ vẫn giữ giá trị `picking`; bỏ khỏi API là việc riêng nếu cần). Trang in phiếu lấy hàng giữ nguyên. Không dựng demo riêng: chủ shop xem ở bước 4 cùng module Đơn.
- Màn mẫu Đơn, Khách, Sản phẩm, Chat của bước 1 (chủ shop ưng) là đích kiểu dáng và luồng cho các module đó ở bước 4;
  bước 4 đọc màn thật để đưa đủ chức năng, quyền, trạng thái thật vào, phần thiếu so với mẫu thì hỏi chủ shop.
- **Module đã có màn mẫu (Đơn, Khách, Sản phẩm, Chat), chủ shop OK 18/12:** bước 4 không duyệt lại phần nhìn đã chốt ở
  màn mẫu/khung. (2) chỉ là danh sách chỗ màn thật có mà mẫu không có (nút, tab, trạng thái, quyền), chủ shop chốt từng chỗ;
  (4) gửi ảnh chỉ những chỗ đó. Module chưa có màn mẫu vẫn đủ hai lượt duyệt.
  - Được: không xem lại phần đã duyệt, bớt ước nửa ngày mỗi module có mẫu (ước). Mất: chỗ dữ liệu thật làm khác mẫu có thể
    chỉ thấy ở ảnh cuối (máy dò vỡ vẫn chặn vỡ). Tốn: không thêm. Cách khác: đủ hai lượt mỗi module (trùng phần đã xem).
- **Chủ shop chốt 18/12 (sau lô 1):** tất cả các màn dùng khung mới (component shadcn qua `console/src/shared/khung`);
  bộ cũ `src/ui` coi như đã bỏ: không sửa, không thêm, không dùng cho việc mới; chỉ để màn đang chạy không vỡ tới khi
  chuyển xong, rồi xóa hẳn ở bước 5.
- **Chủ shop OK 18/12:** bước 4 chuyển danh sách màn thật và API giả sinh từ `openapi.yaml` của `qa/check-ui.ts` (Task 634)
  sang máy dò vỡ `qa/do-vo.ts` để dò cả màn thật, rồi xóa `check-ui.ts`. Màn mẫu `mau1812` là đồ mới, không xóa ở bước 5;
  giữ hay bỏ sau bước 4 do chủ shop quyết.
- **Vỏ app ở bước 4, chủ shop chốt 19/12 (Task 719):** đổi vỏ và theme của cả app sang bản mới ngay ở module đầu
  (Đơn), làm thành commit riêng để các module sau dùng chung. Màn chưa chuyển chạy dưới theme mới (màu navy, IBM Plex
  Sans) với phần còn dùng của theme cũ (`src/theme-cu.css`, xóa ở bước 5); có thể lệch nhẹ tới khi tới lượt.
  - Được: màn đã chuyển nằm đúng trong app thật, xem trên dev. Mất: màn cũ lệch nhẹ tới lượt chuyển (chưa deploy tới
    bước 5). Tốn: ước nửa–1 ngày. Cách khác: trang riêng tạm (B), theme chỉ trong màn đã chuyển (C).
- **Màn con của một mục menu (chủ shop chốt 19/12):** thanh trái chỉ biểu tượng; bấm vào màn con đầu; mục có từ hai
  màn con hiện **hàng tab con** dưới thanh trên. Cài đặt giữ mục lục riêng. Điện thoại: thanh 5 mục ở đáy, "Thêm" mở
  menu đầy đủ.
  - Được: luôn thấy đang ở màn con nào, đổi một chạm. Mất: thêm một hàng (ước 40px) ở màn có màn con. Tốn: ước 2–3 giờ.
    Cách khác: khung menu trượt cạnh thanh trái (hai lần bấm), menu chữ ☰ (trái layout C).
- **Chỗ nào chưa biết xử lý thế nào thì hỏi chủ shop chốt trước khi làm**, không tự suy diễn (chủ shop 18/12).

## Vì sao 6 lần trước hỏng
1. Mockup vẽ riêng (HTML tay), code viết riêng → chuyển sang code lệch.
2. Chỉ chốt vài màn mẫu, phiên khác "làm theo" mỗi phiên một kiểu.
3. Làm nửa chừng: component mới trên bố cục cũ, CSS cũ không xóa.

## Quy trình 5 bước
1. **Chọn kiểu dáng** (ước 1–2 ngày): 3 hướng (Sổ cái · Cửa hàng ấm · Bàn làm việc) trên cùng 3 màn mẫu (danh sách Đơn, hồ sơ Khách, form Sản phẩm), dữ liệu giả khó (tên dài, trống, nhiều dòng, lỗi), ảnh 1512×767 và 390×844. Chủ shop chọn hoặc ghép.
2. **Chốt khung màn** (ước 3–4 ngày): 6 khung dùng chung (Danh sách · Xem nhanh · Trang chi tiết · Form thêm/sửa · Màn chia đôi · Cài đặt) + Tổng quan/báo cáo; mỗi khung có đang tải, trống, lỗi. Luật khi nào dùng hộp / ngăn bên / trang riêng; đổi hành vi so với hiện tại thì hỏi từng mục.
3. **Khóa** (ước 1–2 ngày): lint (màn chỉ ghép từ khung, cấm giá trị Tailwind tùy ý và màu ngoài theme, cấm nhập CSS cũ); test so ảnh Playwright trên GitHub, ảnh chuẩn chỉ cập nhật khi chủ shop OK; `impeccable detect` trong CI; luật mới viết ngắn từ chính khung code.
   **Máy dò vỡ** (chủ shop OK 18/12): mỗi màn × mỗi trạng thái, chạy với dữ liệu giả khó, trên GitHub (Chromium, không WebKit).
   Máy tính 1280, 1512, 1920 kiểm kỹ: không thanh cuộn ngang, không chữ bị cắt ngoài chỗ cố ý "…" (đánh dấu `data-cat-chu`),
   không phần tử đè nhau. Điện thoại 390 chỉ kiểm: không thanh cuộn ngang, không đè chữ. Lỗi thì CI đỏ kèm ảnh khoanh chỗ vỡ.
   - Được: bắt tự động lỗi tràn, cắt, đè ở mọi màn mỗi lần sửa (18/12 có 3 lỗi loại này chỉ thấy khi xem ảnh).
   - Mất: có lúc báo nhầm, phải đánh dấu chỗ cố ý cắt; chỉ dò "vỡ", không dò "xấu" (đẹp vẫn do chủ shop duyệt).
   - Tốn: dựng một lần ước 1 ngày; mỗi lần chạy thêm ước 3–5 phút máy GitHub (ước, chưa đo).
   - Cách khác: chỉ dựa vào mắt xem ảnh (rẻ, nhưng 18/12 cho thấy sót); thêm WebKit/360/768 (chủ shop bỏ: CRM ưu tiên máy tính).
4. **Chuyển từng module** (ước 1,5–2 tuần): 14 menu lần lượt, mỗi module một trang ảnh mọi màn cho chủ shop duyệt; tối đa 2 phiên, mỗi phiên một module.
5. **Dọn và deploy** (ước 1 ngày): xóa CSS, component cũ (lint đỏ nếu còn), gộp một lần, deploy một lần.

## Nguồn tham khảo (research 18/12)
- Bố cục: satnaing/shadcn-admin (MIT, Vite + React 19 + Tailwind 4), sadmann7/tablecn (danh sách + lọc), shadcn blocks.
- Mẫu trang: Shopify App Home (Homepage, Index, Details, Settings), Stripe Apps (Drawer, FullPage, Settings), Primer.
- Màu trạng thái: Radix Colors. Font có tiếng Việt: Inter, Be Vietnam Pro, IBM Plex Sans, Geist, Manrope… (không dùng Figtree, DM Sans, Outfit, Sora — thiếu tiếng Việt).
- Không dùng coss ui / bản Base UI của shadcn (không phải Radix).
