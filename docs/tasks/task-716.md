# Task 716 — Giao diện bước 2 lô 1: khung dùng chung

Yêu cầu: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` (bước 2, lô 1). Loại việc (quy trình mục 3): A. Chỉ màn hình (console), không chạm Go, OpenAPI, SQL.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (không chạm Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không chạm Go).
- Operation OpenAPI bị chạm, oasdiff: không có. Ghi chú: API danh sách (vd. `listOrders` → `OrderPage`) trả `nextCursor`, không có tổng; thanh phân trang hiện "1–50 đơn · còn trang sau" khi chưa biết tổng (câu hỏi cho chủ shop, xem "Việc phát hiện thêm").
- Chỗ dùng trên màn hình:
  - Mới: `console/src/shared/khung/` (theme, vỏ app, ô chữ, trạng thái, bảng, phân trang, khung danh sách – chi tiết), trang thử `console/khung-1812.html` + `console/src/khung1812/` (chỉ Vite dev, không vào bản dựng). Chưa màn thật nào nhập `shared/khung` (luật lô 1: chưa đổi màn thật).
  - Sửa mã shadcn: `components/ui/button.tsx` (nút chính thêm `bg-linear-135 from-brand-from to-brand-to`): CSS app cũ không có màu `brand-*` nên lớp chuyển màu trong suốt, màn cũ không đổi (đã kiểm CSS sinh của `src/theme.css`: không có `from-brand-*`). `components/ui/select.tsx`: chữ của ô chọn cắt "…" (`truncate`, `data-cat-chu`) thay vì `line-clamp-1` + `flex` (cắt cụt không có "…"); màn cũ dùng Select của shadcn (qua `src/ui/Fields.tsx`, `Combobox.tsx`…) đổi theo: chữ dài có "…".
  - Thêm bằng CLI: `components/ui/chart.tsx` (`npx shadcn add chart`, kéo recharts 3.8.0, dòng ở `docs/phu-thuoc.md`); `eslint.config.js` nới 3 luật `no-unsafe-*` chỉ cho `chart.tsx` (payload của recharts kiểu any).
  - Máy dò vỡ: `qa/audit.ts` thêm luật `de-chu`, `bop-chu`, `cat-chu-an` (chỉ bật khi `cutMarks`), tùy chọn `mark`; tên nút qua `label for` (Switch). `qa/check-ui.ts` thêm nhãn 3 luật. `qa/do-vo.ts`, `qa/khungCases.ts`, `qa/khung1812-shot.ts` mới; workflow `.github/workflows/do-vo.yml` mới, `mau-giao-dien.yml` thêm bước chụp khung.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npm test` (cả bộ, gồm `qa/audit.test.ts`), `npx tsc --noEmit`, `npx eslint .`; test mới của khung (nhịp 2); máy dò vỡ `do-vo` trên GitHub.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục `console/src/shared` (bộ `src/ui`: `Money`, `formatMoney`, `StatusChip`/`statusTone`, `EmptyState`/`ErrorState`, `ProductThumb`, `useDetailParam`, `useUnsavedGuard`, `DataTable`, `Pager`); `src/app/time.ts` (`VN_TIME_ZONE`); `src/mau1812/ListDetail.tsx`, `parts.tsx` (bước 1); `qa/audit.ts`, `qa/hardData.ts`.
- Dùng lại / viết mới vì:
  - Dùng lại: `VN_TIME_ZONE`, `LABEL_TEXT`/`LABEL_ORDER` (chữ nhãn đơn của máy chủ), `qa/hardData.ts`, `qa/audit.ts` (mở rộng, không viết máy soát thứ hai), `startDevServer` của `qa/qaPage.ts`, gốc `mau1812/ListDetail.tsx` (chuyển sang `shared/khung/list-detail.tsx`, thêm hỏi khi chưa lưu, thêm mới, điện thoại phủ kín).
  - Viết mới thay `src/ui`: bộ cũ theo theme Chàm, CSS tay (`ui.css`) và luật cũ đã xóa 18/12; tệp yêu cầu chốt khung mới chỉ Tailwind + biến theme shadcn và bộ cũ xóa ở bước 5. Giữ tên khác để không lẫn (`StatusBadge` thay `StatusChip`, sắc Radix thay 6 tông). Hai bộ cùng tồn tại tới bước 5 là cố ý.
  - `useDetailParam`, `useUnsavedGuard` cũ không dùng: một cái mở hộp nổi theo khóa riêng từng màn (`?khach=`), cái kia chặn rời trang; khung mới dùng một khóa `?mo=` và hỏi ba lựa chọn ngay trong khung.

## Soát thiết kế

5.1–5.10: không áp dụng: chỉ màn hình với dữ liệu giả, không chạm dữ liệu, module, transaction, API, quyền máy chủ.
5.11: thêm recharts qua `npx shadcn add chart` (tệp yêu cầu 18/12 đã chốt), dòng ở `docs/phu-thuoc.md`.
5.12: không áp dụng cho module Go; phía màn hình theo luật console (mã chung ở `src/shared`, có ghi chú trong `index.ts`).
6.1–6.11: không áp dụng: không có ghi dữ liệu, hàng đợi, tiền thật (tiền hiện từ `int64` đồng, định dạng âm bằng dấu trừ thật).
6.12: SĐT luôn hiện bản che (`maskPhone`), dữ liệu giả bịa hoàn toàn.
6.13: màn chỉ ẩn nút khi thiếu quyền (ca `quyen=thieu`), quyền thật vẫn do API kiểm.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tiền 0 / âm "−489.000 ₫" / 1.234.567.890; số đếm; ngày theo giờ VN (hôm nay, cùng năm, khác năm, qua nửa đêm); SĐT che | `format.test.ts` (4 test: formatMoney…, formatDate… ×2, maskPhone) | `cd console && npx vitest run src/shared/khung` | 4 passed |
| Phân trang luôn hiện; trang sau rỗng "Trang 2 · 0 đơn" (không "51–50"), đang tải "Đang tải…"; 25/50/100, mặc định 50, nhớ theo màn, giá trị lạ về 50; có tổng / chưa biết tổng "còn trang sau" / 0 đơn; khóa ‹ › ở hai đầu và khi đang tải | `pager.test.tsx` (8 test: rangeText ×2, trang sau rỗng và đang tải ×2, Pager ×2, usePageSize ×2) | như trên | 8 passed |
| Bảng: đang tải, trống, lỗi (mã yêu cầu, thử lại), 403 không vẽ dòng cũ; chọn cả trang giữ trang khác, nửa chọn, trang trống khóa; ghim cột trái/phải, bảng không ghim không dính | `data-table.test.tsx` (10 test: trạng thái ×4, chọn nhiều dòng ×3, ghim cột ×3) | như trên | 10 passed |
| Danh sách – chi tiết: `?mo=` (mở, link thẳng, dòng ngoài trang, `?mo=moi`), ↑↓ dừng hai đầu, Esc giữ lọc, gõ trong ô không đổi dòng, Back không mở lại; chưa lưu hỏi Lưu · Bỏ · Ở lại (lưu lỗi thì ở lại); màn hẹp phủ kín, bảng dưới `inert` | `list-detail.test.tsx` (12 test) | như trên | 12 passed |
| Máy dò vỡ: cắt "…" ngoài `data-cat-chu`, đè chữ (>2px, bỏ `aria-hidden`, tấm có nền, ô ghim có nền; ô dính trong suốt vẫn báo), bóp chữ, che bỏ qua `[inert]`/`[aria-hidden]` | `qa/audit.test.ts` (describe Task 716: 6 test; describe che: 1 test chung `[aria-hidden]`, `[inert]`) | `cd console && npx vitest run qa/audit.test.ts` | 19 passed |
| So khung với màn mẫu: không lệch; lệch cỡ chữ báo đúng phần; thiếu một hay cả hai bên báo "có mặt" | `qa/soMau.test.ts` (2 test) | `cd console && npx vitest run qa/soMau.test.ts` | 2 passed |
| Không vỡ: 24 ca × 6 bề ngang (390, 768, 1024, 1280, 1512, 1920), gồm Kho cuộn ngang | `qa/do-vo.ts` trên GitHub | workflow `do-vo` run 50295195840 (commit tạm 0f5a9826, nhánh `ci/mau-1812` đã xóa) | xanh: "24 ca × 6 bề ngang. Lỗi: 0. Lỗi JS: 0." |
| Khung khớp màn mẫu Đơn ở 1512 (2 ca, 9 thuộc tính mỗi phần) | `qa/so-mau.ts` trên GitHub | cùng run | xanh: "2 ca ở 1512px, 9 thuộc tính mỗi phần. Lệch: 0. Lỗi JS: 0." |
| Ảnh duyệt 1512/1280/1024/768/390 | `qa/khung1812-shot.ts` | workflow `mau-giao-dien` run 50295195764 | xanh, 108 ảnh; chủ shop đã xem lần 5–8 |
| Cả bộ console | `npm test` | `cd console && npm test` | Test Files 283 passed, Tests 3328 passed |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint .` | tsc 0 lỗi; eslint 0 lỗi, 1 cảnh báo có sẵn (`src/screens/inbox/ConversationList.tsx`, không chạm) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Theo quy trình 2 nhịp của tệp yêu cầu (phần nhìn → chủ shop OK → test): test của khung viết ở nhịp 2, sau phần nhìn; không viết test thất bại trước cho phần nhìn.
- Kiểm nhanh trên Vite dev bằng khung trình duyệt của app (không Playwright, không Docker trên Mac); ảnh duyệt và máy dò vỡ chạy trên GitHub.
- `do-vo.yml` chạy cả khi push `main` (đường `console/**`) và trên PR: cố ý, để màn thật sau này bị dò vỡ ngay khi gộp. Hiện chỉ dò trang thử `khung-1812.html`.
- Đổi cách làm khung (chủ shop OK 18/12 qua phiên phụ "btw"): khung lần 1 viết lại từ đầu nên lệch màn mẫu `mau1812` (tên màn text-xl thay text-2xl; đầu cột text-xs màu nhạt thay 14px màu chữ chính; ô, Select, nút cao 32px thay 36px `h-ctl`; ô Khách hai dòng thay một dòng). Cách mới:
  1. Lấy code từ `console/src/mau1812` sang `console/src/shared/khung`, không viết lại; kiểu dáng gõ ở từng màn mẫu đưa vào component chung, đúng giá trị của mẫu.
  2. Test so với mẫu trên GitHub (`qa/so-mau.ts`): cùng dữ liệu, mở màn Đơn mẫu (`mau-1812.html?huong=c&mau=navy&man=don`) và màn Đơn của khung ở 1512, so computed style (cỡ, độ đậm, cao dòng, chiều cao, màu chữ, màu nền, bo góc) của tên màn, đầu cột, dòng bảng, ô tìm, Select, nút chính, nhãn trạng thái, thanh trái. Lệch một chỗ là CI đỏ, ghi rõ chỗ lệch.
  3. Chỉ gửi chủ shop ảnh chụp trên GitHub (deviceScaleFactor 2, PNG), dạng Hiện tại (mẫu) / Đề xuất (khung).
  - Được: khung giống hệt mẫu đã duyệt, lệch thì máy bắt. Mất: khung bị khóa theo mẫu, muốn đổi kiểu thì sửa mẫu trước. Tốn: dựng ước nửa ngày (kể cả sửa khung cho khớp); mỗi lần chạy CI thêm ước 1–2 phút. Cách khác: sửa tay 4 chỗ lệch đã thấy (rẻ hơn nhưng không bắt được chỗ lệch chưa thấy).
- Sau khi xem ảnh lần 3 (chủ shop 18/12): hàng bảng 48px thay 36px (lần 5 thử 44px, chủ shop chốt 48px) (sửa màn mẫu `mau.css` hướng C trước, khung theo); máy tính (từ 1024px) vừa khít khung màn: đầu màn, tab, lọc đứng yên, chỉ bảng cuộn, đầu cột dính, phân trang luôn ở đáy (cả màn mẫu Đơn). Màn nhỏ: dưới 1280px ẩn cột phụ (Kênh, Thời gian); dưới 1024px (máy tính bảng dọc, điện thoại) bảng thành thẻ, chi tiết phủ kín màn (`useIsNarrow`, đổi tên từ `useIsPhone` của khung). Máy dò vỡ thêm 768 và 1024 (luật kỹ như máy tính), ảnh duyệt thêm 1024 và 768.
  - Được: thoáng hơn, luôn thấy bộ lọc và phân trang, màn nhỏ không ép cột. Mất: ít hàng hơn trên một màn (1512×900: khoảng 14 thay 19). Tốn: dựng ước 1–2 giờ; mỗi lần CI thêm 2 bề ngang (ước 1–2 phút). Cách khác: cả trang cuộn với đầu cột dính (rẻ hơn, nhưng phân trang và lọc cuộn mất) — chủ shop chọn bảng cuộn bên trong.
- Chủ shop chốt ảnh lần 5 (18/12): hàng 48px, bảng cuộn bên trong, cách hiện 1280/1024/768/390 OK. Thanh phân trang giữ như
  máy chủ đang có ("1–50 đơn · còn trang sau", không tổng); không thêm đếm tổng ở máy chủ.
- Màn hẹp, chủ shop chọn cách C (18/12): bảng chung có cả hai cách, mỗi màn tự chọn: ẩn cột phụ (`hideBelow`, màn Đơn
  ẩn Kênh, Thời gian dưới 1280) hoặc cuộn ngang bên trong với cột ghim hai mép (`pin`: cột đầu trái, cột cuối phải; ô chọn
  dính theo). Màn thử nhiều cột: `?man=kho` (tồn kho màu × cỡ, 15 cột). Không cài TanStack Table: máy chủ phân trang, lọc,
  sắp; ghim cột làm bằng CSS `sticky`. Cài khi một màn cần người dùng tự chọn cột, đổi độ rộng (bước 4).
  - Được: màn nhiều cột không mất thông tin. Mất: cuộn ngang bằng chuột thường phải giữ Shift. Tốn: ước 1 giờ. Cách khác:
    TanStack Table (viết lại khung bảng, ước nửa–một ngày, thêm thư viện ngoài ADR-44).

## Việc phát hiện thêm

- Thanh phân trang "1–50 / 1.284 đơn" cần tổng số dòng; API danh sách hiện chỉ trả `nextCursor`. Khung hiện "1–50 đơn · còn trang sau" khi chưa có tổng. Thêm tổng là việc máy chủ (openapi, queries), cần chủ shop quyết.
- Trang mẫu bước 1 (`mau1812`) có hai lỗi khung mới đã sửa: chuỗi không dấu cách tràn ô bảng không có "…", mã đơn xuống dòng ở cột trái.
- `docs/danh-muc-dung-chung.md` chỉ đọc `console/src/shared/index.ts` (`tools/catalog`); khung mới có lối vào riêng
  `console/src/shared/khung/index.ts`, chưa vào danh mục. Không gộp vào `shared/index.ts` vì trùng tên với bộ cũ (`Money`,
  `DataTable`, `Pager`… tới bước 5 mới xóa). Thêm `shared/khung` vào `tools/catalog` ở bước 3 (khóa), trước khi màn thật dùng.
- Reviewer (ghi chú, không bắt buộc ở lô 1), để bước 3–4 quyết:
  - Khung chỉ hỏi Lưu · Bỏ · Ở lại khi đổi dòng, Esc, nút Đóng; nút Back của trình duyệt khi còn thay đổi chưa lưu không bị chặn (mất thay đổi). Đổi bộ lọc bằng `navigate({search})` làm mất cờ "đã mở từ bảng", Esc sau đó còn dư một mục lịch sử.
  - Máy dò `de-chu`: `panelBetween` miễn mọi cặp chữ khi một bên có tổ tiên có nền (hàng đang mở, hàng đã chọn), rộng hơn cần; chặt hơn thì so lớp trên bằng `elementFromPoint`. `clipOf` giao hai khung cuộn rời nhau cho hộp âm (hiếm).
  - `select.tsx` bỏ `gap-1.5`: mục có biểu tượng kèm chữ sau này cần thêm khoảng cách.
- Luật lint `crm/khong-dung-bo-cu` (chủ shop 18/12, làm sau commit lô 1): tệp trong `src/shared/khung`, `src/khung1812`
  hoặc có nhập khung mới thì không được nhập `src/ui`. Khi làm thấy 3 chỗ khung mới còn dính đồ cũ, để bước 3 sửa (mỗi chỗ
  phải tính lại vì màn cũ cũng dùng):
  - Gói `cn` trỏ về `src/ui/cn.ts` (tsconfig `paths`, `vite.config.ts`): thang cỡ chữ, góc bo có tên của theme cũ (`small`,
    `r`, `box`, `card`). Xóa `src/ui` ở bước 5 thì `cn` gãy; cần tệp `cn` riêng theo theme khung.
  - `components.json` khai `tailwind.css: src/theme.css` (theme cũ): `npx shadcn add` sau này ghi biến CSS vào theme cũ
    thay vì `src/shared/khung/theme.css`.
  - Câu báo của các luật lint cũ (`<table>`, `<dialog>`, lớp `btn` viết tay) còn bảo "Dùng thành phần của src/ui".
- `ci-task.sh` lần 1 (run 50297238807) đỏ ở jscpd, 13 đoạn trùng mới:
  - 4 đoạn trùng trong mã mới, đã gộp: `runAuditIn`, `isFinding` dùng chung trong `qa/audit.ts` cho `check-ui.ts` và
    `do-vo.ts`; `textRanges` trong `auditDom`; hàm `stickyOver` trong `audit.test.ts`; `expectBothLocked` trong `pager.test.tsx`.
  - 9 đoạn khung mới giống màn mẫu `mau1812` (khung lấy từ mẫu, cố ý) và `src/ui/useIsPhone.ts` (luật cấm khung nhập bộ cũ).
    Chủ shop chốt 18/12: `.jscpd.json` bỏ qua `console/src/mau1812/**`, `console/src/ui/**` (đều không sửa nữa); bỏ hai
    dòng này khi xóa hai thư mục ở bước 5. Được: CI xanh, đúng thực tế. Mất: trùng bên trong hai thư mục đó không bị dò
    (chúng đóng băng). Tốn: 2 dòng cấu hình. Cách khác: ghi 9 đoạn vào `jscpd-baseline.json` (vị trí dòng đổi là báo lại);
    màn mẫu nhập từ khung (bộ so mẫu mất tác dụng); xóa hai thư mục ngay (14 màn đang chạy vỡ).

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet, lần 2, 18/12/2026).

- Lần 1: CẦN SỬA. `rangeText` ra "51–50 đơn" khi sang trang sau mà chưa có dòng (đang tải, lỗi, trang cuối rỗng). Đã sửa: "Trang N · 0 đơn", đang tải hiện "Đang tải…"; thêm 2 test (thấy đỏ trước khi sửa). Ghi chú không bắt buộc chép vào "Việc phát hiện thêm"; sửa chữ bảng bằng chứng (pager 8 test, audit describe che 1 test) và chú thích `do-vo.yml`.
- Lần 2: ĐẠT, không còn phát hiện phải sửa.
- Luật lint `crm/khong-dung-bo-cu` (commit sau lô 1): ĐẠT (agent reviewer, Sonnet, 18/12). Ghi chú không bắt buộc: chưa bắt `import()` động, `require`, `vi.mock` (khung hiện không có); thêm `ImportExpression` nếu cần chặn kín.
- Gộp đoạn trùng jscpd và bỏ qua `mau1812`, `src/ui` (commit thứ ba): ĐẠT (agent reviewer, Sonnet, 18/12), không phát hiện phải sửa.
