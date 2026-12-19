# Task 721 — Công cụ chụp màn thật trên GitHub: API giả dữ liệu khó, ca theo module, máy dò vỡ soát màn thật, bỏ check-ui

Kế hoạch: `docs/yeu-cau/2026-12-19-ke-hoach-buoc-4.md` (mục 3 Đợt 0, chủ shop duyệt 19/12); tệp yêu cầu
`docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` ("Chủ shop OK 18/12: bước 4 chuyển danh sách màn thật và API giả… sang
máy dò vỡ `qa/do-vo.ts`… rồi xóa `check-ui.ts`"). Loại việc (quy trình mục 3): A. Công cụ soát giao diện (`console/qa`),
workflow `do-vo`; không chạm mã màn, Go, OpenAPI, SQL.

## Phần 2: mọi đường màn thuộc một task (chủ shop 19/12 "Thêm cả hai", điều phối nhắn sau khi phần 1 đã commit)

`qa/manThat.ts`: `MODULES` đổi thành module → `{ task, routeTasks?, cases }`; đủ 40 module (38 thư mục màn có
`route.tsx`, cộng `shell` cho `/cai-dat`, `vo` cho vỏ app), số task theo kế hoạch bước 4 mục 3 và bảng "Màn trong Cài
đặt → task" (mục 4). Ngoại lệ theo đường: `/warehouse/pack` → 719 (Đóng gói về Đơn hàng, chủ shop 18/12), phần còn lại
của `warehouse` → 729. `taskOf(module, path)`; `realCases()` kèm `task`. Test lấy đường từ chính bảng route của app
(cùng `import.meta.glob("../src/screens/*/route.tsx")` như `src/app/screens.ts`, cộng `SETTINGS_PATH` của router), nên
đường giả của test không lọt vào. Gán module → task của tôi (không có câu chủ shop riêng, theo tên màn của mục 3):
`imports` (Nhập Excel) 723, `feedback` (Góp ý) 724, `ops-lists`, `dispatch-review` 727, `payments` (Nghĩa vụ hoàn) 728,
`live` 730, `web-campaigns` (Chiến dịch giảm giá) 731.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có.
- Gói phụ thuộc ngược (go list): không áp dụng: không đổi Go.
- Operation OpenAPI bị chạm, oasdiff: không có (chỉ đọc `openapi.yaml` để sinh API giả, như trước).
- Chỗ dùng trên màn hình: không đổi mã màn.
  - `qa/hardData.ts`: thêm `HARD_TEXT_120` (120 ký tự có dấu, có dấu cách), `HARD_TEXTS` (5 chữ khó: tên dài, 60 ký tự
    không dấu cách, emoji, địa chỉ 3 dòng, ghi chú nhiều đoạn), `HARD_MONEYS` (0, âm, 1.234.567.890), `HARD_COUNTS`
    (0, 99.999, 12); hồ sơ mới `tron` (10 dòng, mỗi dòng một kiểu khó, còn trang sau) và `tai` (máy chủ không trả lời);
    bỏ `DEFAULT_PROFILES` (chỉ check-ui dùng).
  - `qa/fakeApi.ts`: chữ, tiền, số lượng theo dòng ở hồ sơ `tron` (tiền âm bị `minimum` của hợp đồng chặn về 0 ở trường
    không cho âm, như cũ); hồ sơ `tai` trả `hang` và `routeFakeApi` không trả lời.
  - `qa/manThat.ts` (mới): `MODULES` (module → ca), `states(url)` (8 trạng thái chuẩn → hồ sơ), `realCases()`,
    `openRealCase()` (API giả, ảnh xám, chặn mọi origin khác, chờ API im, `onlyShell` gắn `data-qa-ignore` cho `<main>`),
    `SHOT_WIDTHS` 1512/1280/390. Ca hiện có: vỏ app (`vo-may-tinh`, `vo-tim`, `vo-dien-thoai`, `vo-dien-thoai-them`) cho 719a.
  - `qa/do-vo.ts`: thân vòng lặp tách thành `check()` dùng cho cả ca khung lẫn ca màn thật; ca màn thật chụp thêm ảnh
    duyệt vào `anh/` (artifact `do-vo`); báo cáo ghi số ca màn thật, module, danh sách ảnh.
  - Bỏ: `qa/check-ui.ts`, lệnh `npm run check-ui`, `collectTokens` của `qa/audit.ts`, `selectRoutes` của `qa/routes.ts`
    (chỉ check-ui dùng) và ca test của nó. README của console viết lại mục công cụ; `docs/phu-thuoc.md` dòng js-yaml;
    chú thích `do-vo.yml`.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run qa` (fakeApi, manThat, routes, audit…), `npx tsc --noEmit`, `npx eslint qa`,
  `prettier --check`; `actionlint .github/workflows/do-vo.yml`; workflow `do-vo` trên GitHub (commit tạm, nhánh
  `ci/mau-1812`); `ci-task.sh`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `qa/fakeApi.ts` (`loadSpec`, `routeFakeApi`, `QA_HOST`),
  `qa/hardData.ts` (`PROFILES`), `qa/routes.ts` (`listRoutes`, `QA_ID`), `qa/qaPage.ts` (`startDevServer`, `openQaPage`,
  `writeReport`), `qa/khungCases.ts` (`openCase`), `qa/audit.ts` (`runAuditIn`, `[data-qa-ignore]`), cách chờ trang
  của check-ui (`settle`).
- Dùng lại / viết mới vì: API giả, hồ sơ, luật soát, đọc route dùng lại, chỉ thêm hồ sơ; máy dò vỡ giữ một vòng soát
  (`check()`) cho cả hai loại ca thay vì công cụ thứ hai; ảnh duyệt chụp ngay trong lượt soát (không thêm job). Chờ trang
  viết lại gọn trong `openRealCase` (cách của check-ui: đếm yêu cầu API, chờ im 600 ms, tối đa 10 s) vì `networkidle`
  không tới được khi luồng realtime treo. `openQaPage` (chụp tay `qa/shot.ts`) không dùng vì chặn ảnh bằng 404 và một
  ngữ cảnh cho mọi bề ngang; máy dò cần ngữ cảnh riêng mỗi bề ngang (điện thoại có cảm ứng).

## Soát thiết kế

5.1–5.10: không áp dụng: không chạm module, dữ liệu, transaction, API, quyền máy chủ.
5.11: không thêm thư viện.
5.12: công cụ ở `console/qa` cạnh máy dò vỡ; bỏ công cụ cũ (check-ui) thay vì để song song.
6.1–6.13: không áp dụng: không ghi dữ liệu, không chạy đồng thời trên dữ liệu thật.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hồ sơ `tron`: mỗi dòng một chữ khó, tiền 0 / lớn, trường không cho âm thì không âm, trường cho âm có dòng âm, còn trang sau | `qa/fakeApi.test.ts` "hồ sơ 'tron'…" | `npx vitest run qa/fakeApi.test.ts` | đỏ trước khi sửa; sau: 9 passed |
| Hồ sơ `tai`: API giả không trả lời, `/me` vẫn trả | `qa/fakeApi.test.ts` "hồ sơ 'tai'…" | như trên | đỏ trước; sau: passed |
| Ca màn thật: module là thư mục màn hay `vo`, route có thật, hồ sơ có thật, tên không trùng; ca vỏ app đủ 4 ca, chỉ soát vỏ; `states()` đủ 8 trạng thái | `qa/manThat.test.ts` (4 ca) | `npx vitest run qa/manThat.test.ts` | đỏ trước (chưa có mô-đun); sau: 4 passed |
| Cả bộ qa sau khi bỏ check-ui, selectRoutes, collectTokens | — | `npx vitest run qa`; `npx tsc --noEmit`; `npx eslint qa vite.config.ts` | 9 tệp, 56 test passed; 0 lỗi |
| Workflow hợp lệ | — | `actionlint .github/workflows/do-vo.yml` | ok |
| Trên GitHub: máy dò vỡ soát cả màn thật, ảnh màn thật | workflow `do-vo`, `mau-giao-dien` | commit tạm 1dd7bac2 (cùng mã 721, trước commit 720) đẩy lên `ci/mau-1812` (điều phối), đã nhờ xóa nhánh | do-vo run 50455038214 xanh: "35 ca khung × 6 bề ngang; 4 ca màn thật (vo). Lỗi: 0. Lỗi JS: 0.", 6 ảnh `anh/` (vo-may-tinh 1512/1280, vo-tim 1512/1280, vo-dien-thoai 390, vo-dien-thoai-them 390); đã xem ảnh: hàng tab con, hộp Tìm mọi thứ, tấm Menu đúng; mau-giao-dien run 50455038164 xanh |
| Phần 2: đọc được bảng route của app; đường chưa có task thì đỏ kèm tên đường; đường Cài đặt, Đóng gói, Lên đơn đúng task của kế hoạch; mỗi module có task 719–736 | `qa/manThat.test.ts` khối "mọi đường màn thuộc một task" (4 ca) | `npx vitest run qa/manThat.test.ts`; thử xóa dòng `health` | đỏ trước (chưa có `taskOf`); xóa `health` thì đỏ `[ '/suc-khoe' ]`; sau: 8 passed; `npx vitest run qa` 9 tệp, 60 passed; tsc, eslint, prettier sạch |
| Phần 2: cổng kiểm, máy dò vỡ | — | `ci-task.sh` (từ xa); commit tạm 521fc221 trên `ci/mau-1812` | run 50459190697 `CI-TASK XANH`; do-vo 50459226130 xanh (35 ca khung, 4 ca màn thật, 0 lỗi, 6 ảnh), mau-giao-dien 50459226199 xanh |
| Cổng kiểm của task | — | `ci-task.sh` (từ xa) | run 50457605470 `CI-TASK XANH`; vitest `--changed=<điểm tách main>` chạy cả bộ 139 tệp, 1426 test passed (so với main nhánh có đổi `vite.config.ts`, `package.json` nên vitest chạy cả bộ) |

## Test bị xóa hoặc tắt

- `console/qa/routes.test.ts` khối `selectRoutes` (một ca): hàm `selectRoutes` chỉ phục vụ cờ `--route/--group/--all`
  của check-ui, đã bỏ cùng check-ui theo chốt của chủ shop 18/12 (tệp yêu cầu ở trên); ca mới `qa/manThat.test.ts`
  kiểm route của ca màn thật.
- Không do task này thêm: `console/qa/so-anh.spec.ts` có `test.skip` (Task 718, lý do ở `docs/tasks/task-718.md`);
  test-guard so với điểm tách của main nên báo lại.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Luật token của `qa/audit.ts` (`ngoai-token-*`, `thieu-nhan`, `thieu-placeholder`, `nut-khong-ten`) không còn công cụ
  nào bật (máy dò vỡ coi là "không phải vỡ"; lint khung và impeccable lo phần này). Bỏ hẳn là việc riêng nếu chủ shop muốn.
- Ca vỏ app mở `/don` (màn Đơn cũ) và chỉ soát vỏ; cuộn ngang cả trang vẫn tính cho cả nội dung màn cũ.

## Reviewer

Phần 2 (agent `reviewer`, Sonnet, 19/12): ĐẠT, không phát hiện phải sửa. Đã đối chiếu từng đường của 38 `route.tsx`
với mục 3, mục 4 của kế hoạch; các gán riêng (imports, feedback, ops-lists, dispatch-review, payments, live,
web-campaigns) khớp tên màn ở mục 3.

Phần 1, lượt 1 (agent `reviewer`, Sonnet, 19/12): ĐẠT, không phát hiện phải sửa. Đã so từng dòng `check()` với vòng lặp cũ
(ca khung giữ nguyên bề ngang, loại lỗi, ảnh vỡ, mã thoát); `openRealCase` với hồ sơ `tai` và luồng realtime không treo.
Ghi chú: ca màn thật không gọi API nào sẽ chờ đủ 10 giây (ca vỏ luôn gọi `/me`).

Kết luận: ĐẠT
