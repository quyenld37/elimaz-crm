# Task 718 — Giao diện bước 3: khóa khung

Yêu cầu: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` (quy trình 5 bước, bước 3 "Khóa"). Loại việc (quy trình mục 3): A. Chạm màn hình (console), công cụ CI, công cụ sinh danh mục `tools/catalog`; không chạm module, OpenAPI, SQL.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có. `tools/catalog` là gói `main`: cờ `-ts` nhận nhiều tệp ngăn bằng dấu phẩy, mặc định thêm `console/src/shared/khung/index.ts`; chỉ `make catalog`/`catalog-check` gọi.
- Gói phụ thuộc ngược (go list): không có (gói `main` của công cụ).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình:
  - Lint mới `crm/khoa-khung` (`console/qa/khoaKhung.js`, gắn ở `eslint.config.js`): chỉ soát khung `src/shared/khung`, trang khung `src/khung1812` và tệp nhập khung (hiện chưa màn thật nào). Màn cũ, `src/ui`, `src/components/ui` không bị soát: `npx eslint .` 0 lỗi mới. `qa/khongDungBoCu.js` chỉ xuất thêm hàm chung cho luật mới.
  - Test mới `qa/lopKhung.test.ts`: mọi lớp Tailwind trong khung, trang khung (1568 lớp) phải sinh CSS với theme mới.
  - `cn`: bí danh của Vite, tsconfig và `src/lib/utils.ts` trỏ sang `src/shared/khung/cn.ts` (cùng cấu hình thang như `src/ui/cn.ts`, giữ tên thang của theme cũ tới bước 5 nên màn cũ ghép lớp như trước). `components.json` → css `src/shared/khung/theme.css` (lệnh `npx shadcn add` ghi biến vào theme mới). Câu báo lint cũ "Dùng thành phần của src/ui" đổi sang khung.
  - CI: workflow `do-vo` thêm so ảnh (`qa/so-anh.config.ts`, `qa/so-anh.spec.ts`, ảnh chuẩn `qa/anh-chuan/`) và `impeccable detect` (`qa/impeccable.ts`, gói `impeccable` 4.13.16 dev, `docs/phu-thuoc.md`); hạn chạy 20 → 35 phút.
  - Tài liệu: luật ngắn `src/shared/khung/LUAT.md`; danh mục dùng chung thêm mục `console/src/shared/khung`, sửa câu cũ "Màn mới lắp từ bộ component src/ui" ở mục `console/src/shared` (`docs/danh-muc-ghi-chu.yaml`, sinh lại `docs/danh-muc-dung-chung.md`).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npm test`, `npx tsc --noEmit`, `npx eslint .`; `go test ./tools/catalog/`, `make catalog-check`; `actionlint .github/workflows/do-vo.yml`; workflow `do-vo` trên GitHub (máy dò vỡ, so mẫu, so ảnh, impeccable).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: luật `crm/khong-dung-bo-cu` (vùng khung, đọc đường nhập), `no-restricted-syntax` của `eslint.config.js` (chặn `<table>`, `<dialog>` ngoài `src/ui`), máy dò vỡ `qa/do-vo.ts` và ca `qa/khungCases.ts`, `startDevServer` (`qa/qaPage.ts`), cấu hình Playwright e2e, công cụ `tools/catalog`.
- Dùng lại / viết mới vì:
  - Luật mới dùng lại cách xác định vùng của `crm/khong-dung-bo-cu` (xuất `SRC`, `NEW`, `inside`, `target`), không chép.
  - So ảnh dùng `toHaveScreenshot` của Playwright có sẵn (không thêm thư viện so ảnh), cùng danh sách ca và `openCase` với máy dò vỡ và ảnh duyệt.
  - Lớp có trong theme: hỏi chính Tailwind (`@tailwindcss/node`, đã có qua `@tailwindcss/vite`) thay vì tự liệt kê lớp; đọc lớp bằng TypeScript compiler API (đã có).
  - impeccable chạy `--cdp` trên Chromium của Playwright đã cài cho máy dò, không cần Chrome riêng; quét mã nguồn đã thử trên máy, ra 0 vì các luật chính cần trang đã vẽ.
  - jscpd (ci-task run 50324737483 đỏ, 2 đoạn trùng mới): gộp đoạn ghi báo cáo của `do-vo.ts` và `impeccable.ts` thành `writeReport` (`qa/qaPage.ts`), hàm chạy luật trên mã mẫu của hai test luật thành `lintRule` (`qa/lintRule.ts`); cùng việc, cùng lý do đổi. `make jscpd`: 0 đoạn trùng mới.
  - Danh mục: mở rộng cờ `-ts` của `tools/catalog` (một vòng lặp), không viết công cụ thứ hai.

## Soát thiết kế

5.1–5.10: không áp dụng: không chạm module, dữ liệu, transaction, API, quyền máy chủ.
5.11: thêm một thư viện dev `impeccable` (Apache-2.0), ghi `docs/phu-thuoc.md`; tệp yêu cầu đã chốt dùng nó.
5.12: luật lint ở `console/qa` cạnh `khongDungBoCu.js`; mã chung không thêm (cn chuyển chỗ, không thêm tầng).
6.1–6.13: không áp dụng: không có ghi dữ liệu, không chạy đồng thời trên dữ liệu thật.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Màn đã chuyển: giá trị Tailwind tùy ý bị chặn (cả biến thể, `-(…)`), khuôn lưới được; màu viết tay bị chặn ở khung và màn; khung được giá trị tùy ý không màu; style bị chặn; CSS cũ bị chặn, theme mới và @fontsource được; thẻ button/input/select/textarea/table/dialog và Radix thẳng bị chặn ở màn; khung được Radix; màn cũ và shadcn không bị soát; chữ thường có ngoặc vuông không bị coi là lớp, thuộc tính tùy ý `[x:y]` thì có; phông @fontsource-variable được; câu báo nói phải dùng gì | `qa/khoaKhung.test.ts` (10 test) | `cd console && npx vitest run qa/khoaKhung.test.ts qa/lopKhung.test.ts qa/khongDungBoCu.test.ts` | 18 passed |
| Lớp Tailwind phải có trong theme: đọc lớp đúng chỗ (className, cn, cva, khóa *className, hằng chữ, nhánh điều kiện, bỏ nửa lớp sát `${}`); bảng lớp tra theo khóa (`HUE_CLASS[hue]`) đọc giá trị, bỏ khóa, cva bỏ `defaultVariants` (phát hiện của reviewer, test đỏ trước khi sửa); màu ngoài theme, lớp gõ sai không sinh CSS; toàn bộ 1568 lớp của khung và trang khung có trong theme | `qa/lopKhung.test.ts` (4 test) | như trên | (trong 18 passed) |
| Danh mục đọc nhiều tệp export, mỗi tệp một mục đúng thứ tự, có ghi chú riêng; danh mục khớp mã | `TestCatalogTypeScriptSeveralIndexes` (+ test cũ của gói) | `go test ./tools/catalog/`; `make catalog` rồi so | ok; `docs/danh-muc-dung-chung.md` sinh lại có mục `console/src/shared/khung` |
| Đổi `cn`, components.json, luật mới không làm vỡ màn nào | cả bộ test màn hình | `cd console && npm test`; `npx tsc --noEmit`; `npx eslint .` | 288 tệp, 3364 test passed; tsc 0 lỗi; eslint 0 lỗi, 1 cảnh báo có sẵn |
| Workflow hợp lệ | — | `actionlint .github/workflows/do-vo.yml` | không lỗi |
| Trên GitHub: dò vỡ, so mẫu, so ảnh, impeccable | workflow `do-vo` | run 50321421626 (commit tạm 7abe7c77, nhánh `ci/mau-1812` đã nhờ xóa); lần 1 run 50318848981 đỏ: so ảnh (máy chủ chạy ở `qa/`, sửa `cwd`), impeccable (đọc JSON sai dạng; chặn cả nhóm slop) | xanh cả 4 bước: "35 ca × 6 bề ngang. Lỗi: 0"; so mẫu "Lệch: 0"; so ảnh 70 skipped (chưa có ảnh chuẩn chủ shop OK); impeccable "Lỗi chất lượng (làm CI đỏ): 0. Ghi chú kiểu dáng, advisory (chủ shop xem): 6" |

## Test bị xóa hoặc tắt

- `console/qa/so-anh.spec.ts` (test mới, không tắt test có sẵn): `test.skip` khi một ca chưa có ảnh chuẩn trong `qa/anh-chuan/`. Lý do: ảnh chuẩn chỉ được lấy từ bản chủ shop đã OK (luật bước 3, phiên điều phối dặn 18/12); chưa có ảnh OK thì không có gì để so, và không được tự ghi ảnh mới làm chuẩn. Khi chạy cập nhật (`--update-snapshots`) thì không bỏ qua. Báo cáo Playwright ghi rõ "chưa có ảnh chuẩn chủ shop OK".

## Khác kế hoạch

- Tệp yêu cầu ghi "lint" cho việc cấm màu ngoài theme: phần cú pháp (giá trị tùy ý, màu viết tay, style, CSS cũ, thẻ viết tay, Radix thẳng) là luật ESLint; phần "lớp có thật trong theme" là test vitest vì phải nạp Tailwind (bất đồng bộ), ESLint không làm được trong luật đồng bộ. Cả hai chạy trong CI như nhau.
- Màn được giữ khuôn lưới `grid-cols-[…]`/`grid-rows-[…]`: theme không có thang cho khuôn lưới (4 chỗ ở trang khung). Khung `src/shared/khung` được giá trị tùy ý không phải màu (z, chiều cao tối đa, bóng lấy biến theme).
- impeccable: chỉ nhóm "quality" (tương phản, chữ nhỏ, chồng, tràn, sát viền; không tính advisory) làm CI đỏ; nhóm "slop" (gu kiểu dáng) chỉ liệt kê cho chủ shop, vì bố cục đã được chủ shop OK và đổi kiểu dáng phải hỏi. Ca `manh` (trang trưng bày mảnh nhỏ, mỗi mảnh đặt trong thẻ, không phải màn) không soát.
  - Được: CI chặn lỗi dùng được (đọc khó, tràn) mà không ép đổi bố cục đã chốt.
  - Mất: các mẫu "slop" không tự chặn; chủ shop phải đọc danh sách ghi chú.
  - Tốn: mỗi lần chạy thêm ước 2–3 phút máy GitHub (ước, chưa đo chính xác).
  - Cách khác: chặn cả "slop" (phải sửa ngay bố cục Lên đơn đã OK); không chặn gì (impeccable thành ghi chú suông).
- Giới hạn đã biết (reviewer 18/12, chấp nhận): màu viết bằng tên trong ngoặc (`bg-[red]`, `text-[currentcolor]`) lọt cả lint lẫn test lớp vì Tailwind vẫn sinh CSS; `@tailwindcss/node` dùng trong test là gói gián tiếp của `@tailwindcss/vite` (cùng bản 4.3.5), không khai riêng.
- Ảnh chuẩn chưa có: chủ shop chưa OK ảnh của bản hiện tại (đầu bảng đổi, lô 2 mới). Cơ chế dựng xong, ca chưa có ảnh chuẩn thì bỏ qua và ghi rõ; khi chủ shop OK thì chạy tay do-vo với `cap-nhat-anh-chuan` và commit (qa/anh-chuan/README.md).

## Việc phát hiện thêm

- impeccable lần đầu (run do-vo 50318848981), chờ chủ shop xem:
  - Thẻ lồng thẻ (`nested-cards`): Lên đơn (thường, lỗi, đang lưu, cả khối khách trong thẻ), hộp kết quả từng phần (danh sách có viền trong khung báo).
  - Bậc cỡ chữ gần nhau (`flat-type-hierarchy`): hộp xóa sản phẩm, chữ thân 14px, tiêu đề 16/18px.
  - Tương phản 4,47:1 (cần 4,5:1, advisory): nút Xóa nền đỏ nhạt (`destructive` của shadcn trên theme mới); chỉnh là đổi màu theme, cần chủ shop OK.

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet, 18/12, lần 3).
- Lần 1 CẦN SỬA: `classesIn` bỏ sót bảng lớp tra theo khóa (`HUE_CLASS[hue]` ở `status.tsx`: lớp gõ sai trong bảng màu trạng thái vẫn xanh) và coi khóa chuỗi của bảng, `defaultVariants` của cva là lớp. Đã sửa: hai chế độ đọc ("cn": khóa là lớp; "values": giá trị là lớp, bỏ `defaultVariants`), test mới đỏ trước khi sửa; số lớp soát 1541 → 1568. Đã làm thêm ghi chú: `[…]` chỉ tính là thuộc tính tùy ý khi có dạng `[x:y]`, cho phép `@fontsource-variable`, impeccable ra JSON không phải mảng thì đỏ.
- Lần 3 ĐẠT (sau gộp hai đoạn trùng jscpd thành `writeReport`, `lintRule`): không phát hiện, không ghi chú.
- Lần 2 ĐẠT, không phát hiện phải sửa. Ghi chú: className tra bằng biến cục bộ chứa tên sắc (`const hue = ORDER_HUE[x]`) sẽ bị báo nhầm là lớp (test đỏ, không bỏ sót); gặp thì dùng thẳng `HUE_CLASS[ORDER_HUE[x]]`.
