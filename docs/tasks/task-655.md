# Task 655 — UI ux-2911 SỬA Đơn (check-ui)

Kế hoạch: đợt sửa chống vỡ ux-2911 (03/12), đề bài ở `trien-khai-ui-2911.md` + `check-ui-tom-tat.md`. Loại việc (quy trình mục 3): A (chỉ console, không Go, không migration).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ `console/`). Ký hiệu TS: `SettingRow` (settingsRules.ts) thêm trường `example`, dùng duy nhất ở `OrderSettings.tsx` và test; hàm mới `uniqueLabels` (không xuất, trong OrderList.tsx).
- Gói phụ thuộc ngược (go list): không áp dụng, không đổi Go.
- Operation OpenAPI bị chạm, oasdiff: không (không đổi `openapi.yaml`).
- Chỗ dùng trên màn hình: `/don` (OrderList: nhãn con, cột Đơn, Món, Thu khách), `/don/:id` (OrderDetail + bố cục), `/don/trung` (DuplicatePairs dùng `.side-c`, `.mini`), `/don/yeu-cau/:id` (RequestDetail), `/cai-dat/don` (OrderSettings, TrafficSources). CSS `.side-c`, `.pair-c`, `.mini li` dùng ở `DuplicatePairs.tsx`, `khach/MergeView.tsx:65` (`.side-c`) và `ReturnDialog.tsx:315` (`.mini`); quy tắc thêm chỉ là cột `minmax(0,1fr)` + ngắt chữ dài nên bố cục thường không đổi (reviewer lần 2 xác nhận vô hại).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest `src/screens/don`, `cai-dat-don`, `order-requests`, `len-don`; tsc; eslint; prettier; check-ui 7 route × 3 bề ngang × hồ sơ thuong, kho.

## Tái dùng

- Đã kiểm: không có hàm Go/TS dùng chung cần tìm; chỉ CSS màn. Không thêm thành phần vào `ui/` (luật: `ui/` là của Task 654).
- Dùng lại: lớp sẵn có `.ellip`, `.o-cus`, `.o-code`, `.ui-thumb`; viết mới chỉ vài quy tắc CSS có phạm vi (`.o-detail`, `.rq-detail`, `.o-thumbs`, `ul.sources`) vì lớp chung (`.stack`, `.card`) dùng cho nhiều màn khác, không đổi toàn cục.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13: không áp dụng — thay đổi chỉ là CSS và chữ gợi ý của màn hình; không database, tiền (chỉ không cho chữ "đ" xuống dòng), quyền, hàng đợi, transaction, API.

## Quyết định thay chủ shop

- QĐ-655-1: "hai nhãn con Nháp cùng lúc" sửa bằng khử trùng lặp nhãn ở màn (`uniqueLabels`, giữ thứ tự đầu tiên). Máy chủ thật không trả nhãn lặp (API giả của check-ui sinh enum lặp); sửa ở màn vì rẻ, không đổi hợp đồng. Phương án khác: sửa API giả của bộ kiểm (không được: không sửa bộ kiểm).
- QĐ-655-2: ảnh món ở danh sách đơn thu về 32 px rộng (cao theo tỷ lệ 4/5, `height:auto` vì `.ui-thumb` về sau đặt cao 90 px), xếp một hàng ngang (lớp `.o-thumbs` trước đó chưa có CSS nên ảnh xếp dọc làm dòng cao 210 px); xem ảnh chụp `/don` kho 1512 sau sửa: dòng cao ~80 px, một nút Nháp, mã đơn cắt "…", "đ" cùng dòng. Chỉ dùng kích thước đã có trong thang (không cỡ chữ/màu/bo góc mới).
- QĐ-655-3: chữ "đ" của số Thu khách và Tổng đơn trùng: gốc là `.ui-money` thiếu `white-space:nowrap` (ở `ui/`, của Task 654). Vẫn thêm `white-space:nowrap` trong phạm vi `.o-cus` và `.mini li` của màn để dòng danh sách hết vỡ ngay; khi 654 sửa gốc thì quy tắc này thừa nhưng vô hại.
- QĐ-655-4: nút "Mở đơn <mã dài>" ở yêu cầu về đơn cắt "…" bằng CSS trong phạm vi màn (không sửa `ui/Button`).

## Bằng chứng

check-ui, `CRM_QA_PORT=5165`, 7 route × 1512/1280/390 × `thuong,kho`. Trước: 42 lượt, 23 lượt có lỗi, 165 lỗi. Sau (lỗi không tính "soát"): chỉ còn `/don/:id` hồ sơ kho: "Cuộn ngang cả trang" 3 và "Tràn mép phải" 6 (nav.ui-crumb, div.ui-ph-row — nằm trong `ui/PageHeader`, là của Task 654).

| Route | Loại lỗi | Trước | Sau |
|---|---|---|---|
| /cai-dat/don | Ô thiếu chữ gợi ý | 24 | 0 |
| /cai-dat/don | Cuộn ngang cả trang | 3 | 0 |
| /cai-dat/don | Tràn mép phải | 3 | 0 |
| /don/:id | Tràn mép phải | 49 | 6 (crumb + ph-row của ui/, 654) |
| /don/:id | Chữ tràn khung | 24 | 0 |
| /don/:id | Cuộn ngang cả trang | 3 | 3 (gốc là crumb/ph-row của ui/, 654) |
| /don/trung | Tràn mép phải | 16 | 0 |
| /don/trung | Cuộn ngang cả trang | 3 | 0 |
| /don/yeu-cau/:id | Tràn mép phải | 7 | 0 |
| /don/yeu-cau/:id | Chữ tràn khung | 4 | 0 |
| /don/yeu-cau/:id | Cuộn ngang cả trang | 3 | 0 |
| /don, /don/yeu-cau, /don/moi | mọi loại không "soát" | 0 | 0 |

Lỗi khó của danh sách đơn (nhìn ảnh chụp `/don` kho 1512 trước khi sửa): dòng cao 210 px vì ảnh món xếp dọc; mã đơn cắt hai đầu ("ıagổimàu…") vì nút `inline-flex` căn giữa; "đ" xuống dòng; hai nút "Nháp".

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Nhãn con lặp chỉ hiện/gửi một lần | `OrderList.test.tsx` "nhãn con của nhóm… nhãn lặp chỉ hiện và gửi một lần (Task 655)" | `npx vitest run src/screens/don src/screens/cai-dat-don src/screens/order-requests src/screens/len-don` | 21 file, 484 test qua |
| Ô Cài đặt đơn có chữ gợi ý | `OrderSettings.test.tsx` "mỗi ô có chữ gợi ý ví dụ" | như trên | qua |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`; eslint, prettier trên tệp đổi | không lỗi |
| Không vỡ ở 3 bề ngang | check-ui | `CRM_QA_PORT=5165 npm run check-ui -- --route … --widths 1512,1280,390 --profiles thuong,kho` | bảng trên |

Ghi chú quy trình: viết test sau khi sửa CSS (đa số thay đổi là CSS, kiểm bằng check-ui); hai test mới chỉ khóa phần logic (khử trùng lặp, chữ gợi ý).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Chưa đạt điều kiện xong ở `/don/:id` hồ sơ kho: "Cuộn ngang cả trang" và "Tràn mép phải" do `nav.ui-crumb`, `div.ui-ph-row` (ui/PageHeader) — của Task 654; Task 654 chưa có trong ui-2911 (`git log ui-2911 | grep 654` rỗng). Sau khi 654 vào ui-2911 cần `git merge ui-2911` và chạy lại `/don/:id`.
- `node_modules` của worktree là liên kết tới `console/node_modules` của máy (không commit; đã bị .gitignore).

## Việc phát hiện thêm

- `ui/PageHeader`: crumb và hàng tiêu đề không ngắt tên dài (cần `min-width:0`, `overflow-wrap:anywhere` hoặc cắt "…") — Task 654.
- `ui/Money`: thiếu `white-space:nowrap` — Task 654.

## E2E viết sẵn, chưa chạy

(không có; chủ shop 28/11 cấm Playwright e2e)

## Reviewer

Kết luận: ĐẠT (lần 2).
Lần 1 ĐẠT nhưng đọc chưa hết tệp; đã thêm `.o-thumbs .ui-thumb {height:auto}` (ảnh món bị kéo cao 90px) và `.rq-detail .ui-dt-scroll {overflow-wrap:normal}`. Lần 2 đọc toàn bộ: OrderDetail.tsx, RequestDetail.tsx, order-requests.css, OrderSettings.tsx, cai-dat-don.css, don.css (cả tệp), thêm ReturnDialog.tsx (305–335) và ui/ui.css (1175–1200); không có phát hiện ảnh hưởng tính đúng. Lần 1 đã đọc OrderList.tsx (205–304), OrderList.test.tsx (120–200). Ghi chú reviewer: câu mục Ảnh hưởng về `.side-c`/`.mini` — đã sửa.
