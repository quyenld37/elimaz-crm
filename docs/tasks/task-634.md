# Task 634 — UI ux-2911 T0: bộ component + bộ kiểm chống vỡ + dữ liệu khó

Kế hoạch: đợt UI/UX ux-2911 (chủ shop duyệt 02/12), đề bài mục **T0** trong tệp điều phối `trien-khai-ui-2911.md`; mockup `docs/mockups/ux-2911/bo-component.html` (nhánh `mockup/ux-2911-30-11`). Nhánh gốc `ui-2911`. Kế hoạch M6 (`../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md`) đã duyệt 27/11; điều kiện "M1–M5 đóng" được miễn (ghi chú điều phối 27/11). Loại việc (quy trình mục 3): A (chỉ màn hình và công cụ dev; không Go, không API, không database).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (task không sửa Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không sửa gói Go).
- Operation OpenAPI bị chạm, oasdiff: không có. Bộ kiểm chỉ ĐỌC `openapi/openapi.yaml` để dựng API giả.
- Chỗ dùng trên màn hình:
  - Đối chiếu 10 mục của `bo-component.html` với `console/src/ui/` (Task 562, 568, 569 đã làm phần lớn): đã có Button, ActionMenu, TextField/MoneyField/PhoneField/SearchField (300 ms, ✕), Select, Combobox (+ thêm mới), MultiSelect, DateField/DateRange (mốc nhanh), Checkbox/Radio/Switch/Segmented, ImageUpload/FileDrop, StatusChip, Avatar, ProductThumb, Money, Progress, InfoList, DataTable (sắp xếp, chọn nhiều, đầu dính, tải thêm, dòng tổng), Pager, BulkBar, Notice, toast (Hoàn tác 10 s), Banner, Dialog/Drawer (tấm trượt < 760 px), confirm/confirmDelete({typeToConfirm}), FormDialog, PageState (lần đầu, đang tải, lỗi có mã lỗi, không quyền, không tìm thấy, mất mạng, trống do lọc), PageHeader, Tabs, FilterBar, SaveBar (Ctrl/⌘S), Steps, useUnsavedGuard, useConflict.
  - Còn thiếu so với mockup (task này bổ sung): (1) "Kiểm khi rời ô **và khi bấm Lưu**; bấm Lưu lúc còn lỗi thì cuộn tới ô lỗi đầu tiên và báo 'Còn N ô cần sửa'" — hiện lỗi chỉ hiện sau khi rời ô, chưa có khung form gom lỗi → thêm `Form` (`ui/Form.tsx`), `useBlurError` đọc ngữ cảnh "đã bấm Lưu"; (2) SaveBar chưa "hỏi khi rời trang" → thêm tùy chọn `leaveGuard` (dùng `useUnsavedGuard`); (3) ImageUpload chưa "kéo để đổi thứ tự" → thêm kéo thả (giữ nút ◀ ▶ cho bàn phím). Mỗi phần có test và mục trong trang Bộ component (`screens/bo-component`).
  - `useBlurError` dùng ở `ui/Field.tsx` (useField → mọi ô của ui/) và 0 màn trực tiếp (`grep useBlurError console/src/screens`: 0); hành vi cũ không đổi khi ô không nằm trong `Form`. `SaveBar` dùng ở nhiều màn: tùy chọn mới mặc định tắt, không đổi màn nào. `ImageUpload` chỉ dùng ở trang Bộ component.
  - Bộ kiểm tự động mới `console/qa/` (không vào bản dựng, chỉ chạy tay): mở từng route của console trên Vite dev với API giả sinh từ `openapi.yaml`, ở 1512/1280/390, theo hồ sơ dữ liệu khó; báo chữ. Lệnh: `npm run check-ui -- …` (README console).
  - Bộ dữ liệu khó dùng chung `console/qa/hardData.ts` (tên 60/120 ký tự không dấu cách, 0/1/200 dòng, lỗi, không quyền) cho API giả của bộ kiểm và cho test vitest của màn.
  - Sửa nhỏ trong ui/ do bộ kiểm bắt ở lần chạy thử: `MoneyField` có placeholder mặc định "0" (mockup mục 9; dùng ở 4 tệp: GalleryFields, payments/CodAdjustmentDialog, khach/SegmentSettingsDialog, len-don/TotalsPanel — đã chạy test 3 thư mục màn đó); `.ui-tag-x` `font: inherit`; nền Notice "ok" dùng biến `--success-soft` (cùng màu).
  - Cấu hình console: `tsconfig.json` (thêm `qa`, `allowImportingTsExtensions` để Node chạy thẳng .ts), `vite.config.ts` (vitest nhận `qa/**/*.test.ts`), `package.json` (script `check-ui`, devDependency `js-yaml`), `README.md` mới.
  - Test: phần dựng router + hộp hỏi dùng chung của `useUnsavedGuard.test.tsx` và `SaveBar.test.tsx` gom vào `src/ui/guardTestkit.tsx` (jscpd báo trùng ở lượt ci-task đầu).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp `src/ui/Form.test.tsx`, `src/ui/Layout.test.tsx` + `src/ui/SaveBar.test.tsx` (SaveBar), `src/ui/FileDrop.test.tsx`, `src/ui/Fields.test.tsx`, `src/screens/bo-component/*.test.tsx`, `qa/*.test.ts`; `npx tsc --noEmit`; `npx eslint` các tệp đổi; ci-task một lần (từ xa). Không Playwright e2e; bộ kiểm chạy thử một lần trên 1–2 route để chắc công cụ chạy được (QĐ-634-2).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` chỉ có Go; phía console đã đọc `src/ui/index.ts` (mọi xuất), `e2e/fixtures.ts` (API giả theo từng spec, `noHorizontalScroll`), `src/app/screenTestkit.tsx`, `src/app/loadScreens.ts` (quy ước route), `src/screens/bo-component/*`. Tìm "scrollIntoView", "cần sửa", "draggable", "check-ui", "hard" trong console: chưa có gì tương đương.
- Dùng lại / viết mới vì:
  - `Form` dùng lại `useBlurError`/`useField` (chỉ thêm ngữ cảnh), `Notice` cho câu "Còn N ô cần sửa". SaveBar dùng lại `useUnsavedGuard` (không viết hộp hỏi mới). ImageUpload dùng lại `onMove` sẵn có cho kéo thả.
  - Bộ kiểm: dùng lại Playwright đã có trong devDependencies (thư viện `chromium`, không qua bộ chạy test) và Vite `createServer`; luật route lấy từ quy ước `src/screens/*/route.tsx` (đọc tĩnh, không nhập TSX). Không dùng lại `e2e/fixtures.ts` vì API giả ở đó khai tay từng đường cho từng spec; bộ kiểm cần trả cho MỌI đường → sinh từ schema của `openapi.yaml`.
  - Đọc YAML: `js-yaml` 4.3.2 đã có trong cây phụ thuộc (override sẵn trong package.json), khai thành devDependency trực tiếp + dòng `docs/phu-thuoc.md`.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13 (database, tiền, quyền máy chủ, hàng đợi, khóa, transaction, gọi ra ngoài): không áp dụng — task chỉ sửa thành phần màn hình và thêm công cụ dev chạy trên máy (không Go, không API thật, không dữ liệu khách).
Các câu liên quan giao diện và công cụ:
1. `Form`: bấm Lưu khi còn lỗi KHÔNG gọi `onSubmit` (không gửi dữ liệu sai), focus và cuộn tới ô lỗi đầu tiên theo thứ tự DOM; hết lỗi thì gọi đúng một lần mỗi lần bấm; đang lưu (`busy`) thì không gửi lại.
2. SaveBar `leaveGuard`: chỉ bật khi màn yêu cầu (useBlocker cần router dạng dữ liệu); hỏi khi `dirty`, không hỏi khi đang lưu xong.
3. ImageUpload kéo thả: thả lên chính nó hay khi đang khóa thì không gọi `onMove`; tệp kéo từ máy vào (không phải ảnh trong danh sách) không bị coi là đổi chỗ.
4. Bộ kiểm: API giả chặn MỌI yêu cầu /api và /health; mọi origin khác Vite bị chặn (abort), địa chỉ ảnh giả ở tên miền dành riêng `qa.invalid` (không lọt ra API thật hay máy chủ nào); không ghi gì ra ngoài thư mục chỉ định; cổng mặc định 5149 (không dùng 4175/4176/4180/4181); dừng Vite và trình duyệt của chính nó khi xong hay lỗi; dữ liệu giả không chứa dữ liệu khách thật.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Form: bấm Lưu khi còn lỗi không gửi, mọi ô hiện lỗi, báo "Còn 2 ô cần sửa", focus + cuộn tới ô đầu; số giảm khi sửa; hết lỗi gửi đúng 1 lần; Enter gửi; busy không gửi; ô khóa không tính | `src/ui/Form.test.tsx` (6 ca) | `npx vitest run src/ui/Form.test.tsx src/ui/Fields.test.tsx` | 2 tệp, 29 test qua |
| Ô ngoài Form giữ hành vi cũ (lỗi chỉ sau khi rời ô) | `src/ui/Fields.test.tsx` (HV26 …) | như trên | qua |
| SaveBar `leaveGuard`: rời trang khi còn thay đổi hỏi "Bỏ N thay đổi chưa lưu?" + chi tiết; Ở lại giữ trang; Bỏ thay đổi đi tiếp; không dirty / không bật thì không hỏi | `src/ui/SaveBar.test.tsx` (3 ca) | `npx vitest run src/ui/SaveBar.test.tsx src/ui/Layout.test.tsx` | đỏ trước khi code (2 ca hỏng, chờ hộp hỏi), sau khi code 2 tệp, 25 test qua |
| ImageUpload kéo thả đổi thứ tự; thả lên chính nó hay kéo tệp từ máy không đổi chỗ | `src/ui/FileDrop.test.tsx` "kéo thả để đổi thứ tự (Task 634)…" | `npx vitest run src/ui/FileDrop.test.tsx` | đỏ trước khi code; sau 12 test qua |
| Trang Bộ component có mẫu Form (ảnh kéo thả trong trang dùng ImageUpload, kiểm ở FileDrop.test) | `src/screens/bo-component/ComponentGallery.test.tsx` "mẫu Form (Task 634)…" | `npx vitest run src/screens/bo-component` | đỏ trước khi code; sau 4 test qua |
| Toàn bộ ui/ + trang Bộ component + qa không vỡ | mọi test của `src/ui`, `src/screens/bo-component`, `qa` | `npx vitest run src/ui src/screens/bo-component qa` | 27 tệp, 278 test qua (trước khi thêm ca qa sau); sau sửa lint: `npx vitest run qa src/ui/Form.test.tsx` 4 tệp, 27 test qua |
| MoneyField placeholder mặc định "0" không làm vỡ màn dùng nó | test của payments, khach, len-don | `npx vitest run src/screens/payments src/screens/khach src/screens/len-don` | 18 tệp, 412 test qua |
| API giả: /me đủ mọi quyền ở mọi hồ sơ; danh sách "kho" 200 dòng tên 120 ký tự, còn trang sau; "rong" 0 dòng; đường {id}; uuid, date-time; 500/403; đường lạ 404 đánh dấu; mọi GET của hợp đồng sinh được dữ liệu | `qa/fakeApi.test.ts` (6 ca) | `npx vitest run qa` | qua |
| Route: đọc > 80 route kèm nhóm, thay tham số; chọn --route/--group/--all; route/nhóm lạ ném lỗi | `qa/routes.test.ts` (3 ca) | như trên | qua |
| Luật soát: thiếu nhãn, thiếu placeholder, nút không tên, cuộn ngang + tràn mép, khung tự cuộn không tính tràn, chữ tràn/cắt (khối và phần tử dòng), khung cuộn ngang bên trong, sr-only và ô tích tự vẽ không báo nhầm, bị che (sticky bỏ qua), màu/cỡ chữ/bo góc ngoài token, [data-qa-ignore] | `qa/audit.test.ts` (12 ca) | như trên | `qa`: 3 tệp, 21 test qua |
| Reviewer lượt 1 CẦN SỬA: API giả sinh địa chỉ ảnh `https://elimaz.vn/…` và bộ kiểm chỉ chặn /api, /health → ảnh trên trang gọi web thật. Sửa: mọi địa chỉ, email giả dùng tên miền dành riêng `qa.invalid` (`QA_HOST`); check-ui chặn (abort) mọi origin khác Vite, trả ảnh PNG giả cho `qa.invalid` | `qa/fakeApi.test.ts` "mọi địa chỉ (ảnh, liên kết) … qa.invalid" | `npx vitest run qa src/ui/Form.test.tsx`; `npm run check-ui -- --route /san-pham --widths 390 --profiles kho --shots …` | 4 tệp, 28 test qua; check-ui chạy được: "== /san-pham · 390px · kho … tiêu đề "Sản phẩm"", "[Khung cuộn ngang bên trong (soát)] div.ui-dt-scroll: nội dung 2598px, khung 356px", "[Ô thiếu chữ gợi ý] ô "Kho tính có thể bán"" (ảnh chụp: ảnh giả qa.invalid hiện, không lỗi mạng) |
| ci-task lượt cuối (bản đã stage sau review) | cổng tĩnh + test gói đổi | `scripts/agent/ci-task.sh` (run 46845408160, github) | `static: success`, `test (1): success`, `REMOTE-TEST XANH`, `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 98fd577e…)` |
| Bộ kiểm chạy thật được (QĐ-634-2) | chạy thử | `npm run check-ui -- --route /bo-component --route /don --widths 1512,1280,390 --profiles kho --out …` | 6 lượt; trang Bộ component 1512 "✓ không thấy lỗi"; báo cáo trích dưới |
| ci-task lượt 1 (run 46842275875): ĐỎ ở jscpd (SaveBar.test trùng useUnsavedGuard.test) và console-check (prettier Form.tsx) → gom `guardTestkit.tsx`, prettier | `src/ui/useUnsavedGuard.test.tsx`, `src/ui/SaveBar.test.tsx` | `npx vitest run src/ui/useUnsavedGuard.test.tsx src/ui/SaveBar.test.tsx`; `npx prettier --check .` | 2 tệp, 8 test qua; "All matched files use Prettier code style!" |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint qa src/ui/Form.tsx … src/screens/bo-component vite.config.ts` | không lỗi |

Trích báo cáo chạy thử (hồ sơ `kho`):

```
== /bo-component · 1512px · kho (200 dòng, tên 120 ký tự, số lớn) · tiêu đề "Bộ component"
  ✓ không thấy lỗi
== /don · 390px · kho (200 dòng, tên 120 ký tự, số lớn) · tiêu đề "Đơn hàng"
  [Khung cuộn ngang bên trong (soát)] 2 chỗ
    - div.ui-tabs "Nhóm đơn": khung cuộn ngang: nội dung 869px, khung 358px
    - div.ui-dt-scroll: khung cuộn ngang: nội dung 2465px, khung 356px
TỔNG: 6 lượt (route × bề ngang × hồ sơ), 5 lượt có lỗi, 7 lỗi
```

Lần chạy thử đầu tiên bộ kiểm đã tự bắt lỗi của chính ui/ và đã sửa trong task: nút × của thẻ nhãn (`.ui-tag-x`) cỡ chữ 13,33px (mặc định trình duyệt) → `font: inherit`; nền Notice "ok" `#eef3f0` không là biến → biến `--success-soft` (màu mockup đã duyệt); MoneyField không có chữ gợi ý → mặc định "0" như mockup mục 9; ô mẫu trong trang Bộ component thiếu placeholder → thêm.

## E2E viết sẵn, chưa chạy

Không có (đợt ux-2911: không Playwright e2e; bộ kiểm `check-ui` không phải e2e).

## Quyết định thay chủ shop

- **QĐ-634-1 — Phạm vi bổ sung ui/.** Đối chiếu từng mục đề bài T0 với `src/ui/` (Task 562/568/569 đã làm gần hết, kể cả ActionMenu — không tạo lại tệp ActionMenu). Chỉ thêm 3 phần mockup có mà ui/ chưa có: `Form` (kiểm khi bấm Lưu, "Còn N ô cần sửa", cuộn tới ô đầu), SaveBar `leaveGuard` (hỏi khi rời trang), ImageUpload kéo để đổi thứ tự. Phương án khác: viết lại các thành phần đã có — bỏ vì đã đúng mockup và có test.
- **QĐ-634-2 — Chạy thử bộ kiểm một lần.** Luật đợt này cấm Playwright e2e trong lúc làm task, nhưng đề bài T0 bắt dựng bộ kiểm chạy trình duyệt mà 8 task giao diện sẽ chạy. Chỉ chạy thử 1–2 route (6 lượt, Chromium headless, API giả, không e2e, không so ảnh) để chắc công cụ chạy được và báo đúng. Phương án khác: không chạy — bỏ vì công cụ chưa từng chạy sẽ làm các task sau mất thời gian (lần chạy thử đã phát hiện và sửa: chờ trang vẽ xong, báo nhầm sr-only, ô tích tự vẽ).
- **QĐ-634-3 — Bộ token cho luật "ngoài token".** Màu: mọi biến `--*` trong CSS đang nạp. Bo góc: `--r` 2px, `--r-box` 8px, `--r-card` 14px + 3px, 4px (mockup bo-component đã duyệt dùng cho ô tích, ảnh nhỏ); bo tròn hẳn luôn được. Cỡ chữ: thang 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 26, 28, 34 (các cỡ đang dùng trong ui.css, styles.css và mockup bo-component, man-chinh; bỏ 9px, 15px, 17px chỉ xuất hiện lẻ). Hằng ở `qa/check-ui.ts` (`FONT_SIZES`, `EXTRA_RADII`), đổi một chỗ.
- **QĐ-634-4 — "Dữ liệu khó dùng chung (seed dev/test)".** Làm ở phía console: `qa/hardData.ts` (hằng tên 60/120 ký tự không dấu cách, số lớn, `hardRows`, 9 hồ sơ: thường, 0, 1, 200 dòng, tên 60/120, khó, lỗi 500, không quyền 403) dùng chung cho API giả của bộ kiểm và test vitest của màn. API giả sinh từ schema `openapi.yaml` nên mọi màn có dữ liệu khó mà không phải khai tay. Không sửa `seed-dev` của Go (ngoài phạm vi chia tệp, chạm database dev dùng chung). Phương án khác: thêm dòng khó vào seed-dev Go — để sau nếu cần (ghi Việc phát hiện thêm).
- **QĐ-634-5 — "Khung cuộn ngang bên trong" là mục soát, không phải lỗi cuộn trang.** Bảng rộng trong khung tự cuộn không làm trang cuộn ngang, nhưng 2.400px trên điện thoại thường là tên dài thiếu cắt "…" (DataTable đã có `truncate`). Báo riêng để task màn tự quyết.
- **QĐ-634-6 — js-yaml.** Khai `js-yaml` 4.3.2 (đã có trong cây phụ thuộc, bản ghim ở overrides) làm devDependency trực tiếp + dòng `docs/phu-thuoc.md`; kiểu tối thiểu ở `qa/js-yaml.d.ts` thay vì thêm `@types/js-yaml`.
- **QĐ-634-7 — Kế hoạch M6.** Chủ shop 27/11 duyệt M6 và miễn điều kiện "M1–M5 đóng" (ghi chú điều phối).


## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Test `Form.test.tsx` viết cùng lượt với `Form.tsx` (không chạy đỏ riêng trước); các phần sau (SaveBar, ImageUpload, trang Bộ component) chạy đỏ trước rồi mới code.
- Không tạo lại các thành phần đề bài liệt kê mà ui/ đã có (QĐ-634-1).

## Việc phát hiện thêm

- Màn Đơn hàng (`/don`, task UI-DON): bảng 200 đơn tên 120 ký tự rộng 2.453–2.465px ở mọi bề ngang — cột tên chưa dùng `truncate` của DataTable (mockup: tên dài cắt "…" một dòng).
- Trang Bộ component ở 390px: `nav.settings-toc` (khung, task UI-HT) cuộn ngang 1.659px trong khung 358px.
- `kbd "⌘K"` trên thanh trên bo góc 4px (khung, UI-HT) — nằm trong danh sách cho phép (QĐ-634-3), ghi để UI-HT soát.
- Nếu cần dữ liệu khó trên API dev thật (không phải API giả), thêm hồ sơ vào `seed-dev` Go (QĐ-634-4).

## Reviewer

Kết luận: ĐẠT (lượt 2, model opus).

- Lượt 1: CẦN SỬA — một phát hiện an toàn: API giả sinh địa chỉ ảnh `https://elimaz.vn/…` mà bộ kiểm chỉ chặn /api, /health → trang gọi web thật. Đã sửa (`QA_HOST = "qa.invalid"`, chặn mọi origin khác Vite, `chromium.launch` vào trong `try`), thêm test. Ghi chú không bắt buộc đã làm: chú thích Form (lỗi máy chủ, không lồng trong Dialog/FormDialog), sửa câu chữ dòng bằng chứng trang Bộ component.
- Lượt 2: ĐẠT, "Phát hiện phải sửa: Không có". Ghi chú không bắt buộc còn lại (không sửa, không ảnh hưởng tính đúng): chú thích ở `check-ui.ts` nói `context.route` "khai sau" trong khi thực tế Playwright ưu tiên `page.route` bất kể thứ tự — hành vi đúng; số "Còn N ô" chỉ đếm lại khi Form vẽ lại (đã ghi trong chú thích).
- Tệp reviewer đã đọc toàn bộ: `console/src/ui/` Form.tsx, Form.test.tsx, Field.tsx, Fields.tsx, SaveBar.tsx, SaveBar.test.tsx, guardTestkit.tsx, useUnsavedGuard.test.tsx, FileDrop.tsx, FileDrop.test.tsx, index.ts, ui.css (diff + chỗ quanh); `console/src/screens/bo-component/` GalleryFields.tsx, ComponentGallery.test.tsx; `console/qa/` audit.ts, audit.test.ts, check-ui.ts, fakeApi.ts, fakeApi.test.ts, hardData.ts, routes.ts, routes.test.ts, js-yaml.d.ts; `console/README.md`; package.json, package-lock.json, tsconfig.json, vite.config.ts (diff); `docs/phu-thuoc.md` (dòng js-yaml); tệp task này.
