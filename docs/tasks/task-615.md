# Task 615 — màn Việc nền + Chạy lại

Kế hoạch: việc sau của Task 524 ("Việc phát hiện thêm": console chưa có trang Việc nền, `listJobs`/`retryJob` chỉ có
API), giao qua ghi chú điều phối M6 (`../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md`); không có mục riêng
trong tệp kế hoạch. API nền: Task 12 (M0, `2026-11-15-crm-m0-nen-tang-ban-5.md`). Loại việc (quy trình mục 3): A.
Điều kiện "M1–M5 đóng" của M6 được miễn (chủ shop 27/11 duyệt bắt đầu M6).

Phạm vi: màn "Việc nền" trong nhóm Hệ thống: danh sách việc nền cần người xử lý (hỏng/dead, không chắc đã gửi/in_doubt,
đã bỏ/expired) với loại, lúc, số lượt, lỗi cuối; nút "Chạy lại" có hộp xác nhận, khóa chống trùng, ghi audit (đường
`retryJob` sẵn có); chỉ người có `platform.jobs.manage` (mặc định chỉ Chủ). Không lộ payload.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences / grep):
  - `queue.JobSummary` thêm trường `FinishedAt time.Time` (zero khi chưa kết thúc). Chỗ dựng: chỉ `summary()` trong
    `queue/manage.go`; `summary` (không xuất) đổi sang nhận một `store.LockTenantJobRow` (bốn câu trả cùng cột, dòng
    của ba câu kia chuyển kiểu sang nó — gom đoạn lặp jscpd của RetryJob/AbandonJob). Chỗ đọc: `httpapi/handlers_jobs.go` (`jobOut`, `changeJob` — audit không đổi). Chữ ký
    `queue.ListAttention`, `queue.RetryJob`, `queue.AbandonJob` không đổi; các test gọi `queue.RetryJob`/`AbandonJob`
    (`files/process_retry_test.go`, `fulfillment/terminal_test.go`, `fulfillment/lists_stuck_test.go`) bỏ qua kết quả,
    không phải sửa.
- Gói phụ thuộc ngược (go list): `internal/platform/queue` có 41 gói nhập; ci-task chạy theo `affected.py`. `queue` là
  vùng rủi ro cao → cả bộ `queue` chạy ở ci-task.
- Operation OpenAPI bị chạm, oasdiff: schema `Job` thêm `finishedAt` (date-time, tùy chọn) — dùng bởi `listJobs`,
  `retryJob`, `abandonJob`. Chỉ thêm trường trả về, không phá vỡ.
- Chỗ dùng trên màn hình: màn mới `console/src/screens/jobs/` (`JobsPage.tsx`, `jobsRules.ts`, `route.tsx`, `jobs.css`,
  test), menu Hệ thống (`/he-thong/viec-nen`, order 25: sau Sự kiện lỗi, trước Tệp bị mất); mã sinh `console/src/api/**`.
- Câu sqlc, bảng, pha migration: `queries/platform/jobs.sql` — 4 câu `ListAttentionJobs`, `LockTenantJob`,
  `RequeueTenantJob`, `AbandonTenantJob` trả thêm cột `finished_at` (cột có sẵn từ 0007). Không bảng mới, không
  migration, không chỉ mục mới (câu đọc cũ không đổi điều kiện).
- Tài liệu sinh: `docs/danh-muc-dung-chung.md` (`make catalog`, dòng `FinishedAt` của `JobSummary`).
- Test sẽ chạy: `go test -race -run '^(TestListJobs|TestListJobsFinishedAt|TestRetryJob|TestRetryJobStates|TestAbandonJob)$'
  ./internal/httpapi/`; console `npx vitest run src/screens/jobs src/app/screens.test.tsx src/app/menu.test.ts`; tsc,
  eslint tệp sửa; cả gói (httpapi, queue -race; gói nhập queue) ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (queue:
  `ListAttention`, `RetryJob`, `AbandonJob`, `JobSummary`); httpapi `changeJob`/`jobOut`; màn: `ui/` (`PageHeader`,
  `Segmented`, `DataTable`, `StatusChip`, `confirm`, `Notice`, `toast`), `app/idempotency.useWriteAction` (khóa chống
  trùng, gửi lại cùng khóa), `app/errors.unwrap/errorMessage` (câu `job_state_conflict` có sẵn), mẫu màn
  `auto-dispatch/BreakerCard.tsx` (nút có xác nhận), `lost-files` (màn Hệ thống), `screenTestkit`.
- Dùng lại / viết mới vì: API đọc/chạy lại/audit/khóa chống trùng dùng lại nguyên của Task 12; chỉ thêm `finishedAt`
  (lúc việc hỏng; `createdAt` có thể sớm hơn nhiều ngày). Màn viết mới vì chưa có; mọi thành phần lấy từ `ui/`. Hàm
  giờ hiển thị: `lostAtText` của lost-files là quy tắc riêng màn đó (không xuất dùng chung); dùng `toLocaleString`
  vi-VN theo giờ Việt Nam trong `jobsRules.ts`.

## Soát thiết kế

- 5.1 chủ dữ liệu: `platform.jobs` thuộc `internal/platform/queue`; màn chỉ đọc qua API, đổi qua `queue.RetryJob`.
- 5.2 không ghi bảng module khác: không đổi.
- 5.3 đọc qua view: không áp dụng (gói nền tảng, câu sqlc của chính nó).
- 5.4 nguyên tử: chạy lại + audit + lưu khóa trong một `WriteTx` (sẵn có).
- 5.5 việc sau commit: không áp dụng (không thêm việc nền).
- 5.6 gọi ra ngoài: chạy lại lệnh `in_doubt` có thể gửi lại ra ngoài — spec 04 mục 5.3 "nhân viên quyết"; hộp xác nhận
  nói rõ phải kiểm bên nhận trước với việc không chắc đã gửi.
- 5.7 tenant: bảng không RLS, mọi câu lọc `tenant_id` tường minh (sẵn có); test tenant khác 404 sẵn có.
- 5.8 HTTP mỏng: chỉ thêm một trường vào `jobOut`.
- 5.9 đường ghi: `retryJob` có `x-permission`, Idempotency-Key bắt buộc (sẵn có); màn dùng `useWriteAction`.
- 5.10 Valkey: không áp dụng. 5.11 thư viện: không thêm. 5.12 module mẫu: đúng mẫu Task 12.
- 6.1 đồng thời: hai người cùng bấm Chạy lại → khóa dòng (`LockTenantJob FOR UPDATE`), người sau nhận 409
  `job_state_conflict` (câu có sẵn) và màn tải lại; test 50 song song sẵn có (`TestRetryJobFiftyParallel`).
- 6.2 gửi lại: cùng khóa → phát lại kết quả (sẵn có, `useWriteAction` giữ khóa khi lỗi mạng).
- 6.3 thứ tự khóa: không đổi (jobs trước idempotency_keys, ADR-46 ngoại lệ c).
- 6.4–6.9: không áp dụng (không thêm transaction, việc nền, gọi ngoài mới).
- 6.10 tiền: không áp dụng.
- 6.11 quy luật: không đổi.
- 6.12 dữ liệu cá nhân: không trả payload, kết quả, dấu vết (test sẵn có kiểm thân không có "payload"); lỗi cuối là
  chuỗi lỗi máy ghi (đã có trong API từ Task 12, luật không ghi SĐT/địa chỉ vào lỗi giữ nguyên).
- 6.13 quyền: đọc và chạy lại cùng quyền `platform.jobs.manage` (mặc định chỉ vai Chủ, `docs/quyen.md`); menu ẩn khi
  không có quyền; 403 có trạng thái riêng.

## Quyết định thay chủ shop

- **QĐ-615-1 (không có mockup riêng):** dựng bằng `ui/` theo khung màn Hệ thống (đầu trang `PageHeader`, thanh lọc
  `Segmented`, `DataTable`), như ghi chú điều phối. Khác: vẽ mockup và chờ duyệt — chủ shop vắng, màn nội bộ chỉ Chủ
  dùng, dễ đổi sau.
- **QĐ-615-2 (cột "seller"):** không hiện. Bảng `platform.jobs` không có cột người bán; suy ra từ payload là lộ payload
  (trái yêu cầu "chỉ tóm tắt"). Màn hiện loại việc (tên nhóm tiếng Việt + mã loại), lúc hỏng, lúc tạo, số lượt, lỗi
  cuối. Khác: thêm cột seller vào jobs (migration, mọi chỗ Enqueue phải điền) — lớn, ngoài phạm vi.
- **QĐ-615-3 (lúc):** thêm `finishedAt` (lúc việc vào trạng thái hiện tại) vào `Job` của API; màn hiện "Lúc hỏng" theo
  `finishedAt`, không có thì theo `createdAt`. Khác: chỉ dùng `createdAt` — sai lệch với việc thử nhiều ngày.
- **QĐ-615-4 (chỉ "Chạy lại"):** màn chỉ có nút Chạy lại như phạm vi giao; không làm nút "Bỏ việc" (API `abandonJob` có
  sẵn, thêm sau nếu cần). Lọc mặc định "Hỏng"; lọc "Không chắc đã gửi", "Đã bỏ" (API cho chạy lại cả ba trạng thái).
  Mỗi lần tải 200 việc mới nhất (trần của API, không có con trỏ); đủ 200 thì màn nói rõ đang hiện 200 việc mới nhất.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| API: `Job.finishedAt` có khi việc đã kết thúc (đúng giờ đã ghi), không có khi `finished_at` NULL; chạy lại → pending, mất `finishedAt`; bỏ việc → expired có `finishedAt` | `TestListJobsFinishedAt` (đỏ trước khi sửa: "việc dead thiếu finishedAt") | `go test -race -count=1 -run '^(TestListJobs\|TestListJobsFinishedAt\|TestRetryJob\|TestRetryJobStates\|TestAbandonJob)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 2.629s` |
| API đọc lọc theo tenant, không payload, quyền; chạy lại có khóa chống trùng, audit, 409 khi trạng thái không cho (sẵn có, chạy lại sau đổi); 50 song song đúng 1 lần | `TestListJobs`, `TestRetryJob`, `TestRetryJobStates`, `TestAbandonJob`; `TestRetryJobFiftyParallel` (cả gói ở ci-task) | như trên; ci-task | ok |
| Màn: mặc định đọc Hỏng, `limit=200`; hiện nhóm loại, mã, chip, lúc hỏng giờ VN, số lượt, lỗi cuối; thiếu lỗi → "—", thiếu finishedAt → lúc tạo; loại lạ giữ mã | `JobsPage.test.tsx` "mặc định đọc việc Hỏng…", "không có lỗi cuối…" | `npx vitest run src/screens/jobs src/app/screens.test.tsx src/app/menu.test.ts` | `Tests 71 passed`; sau gom lặp `src/screens/jobs`: `Tests 21 passed` |
| Màn: lọc Không chắc đã gửi gửi `status=in_doubt`; rỗng có ô trống riêng; đủ 200 việc nói rõ; 403 hiện trạng thái không quyền (không như rỗng); 500 có Thử lại; không hiện payload | `JobsPage.test.tsx` 6 ca còn lại của nhóm "danh sách" | như trên | passed |
| Màn: Chạy lại hỏi xác nhận, POST đúng việc kèm Idempotency-Key, báo đã vào hàng chờ, việc rời danh sách; Quay lại không gửi; việc in_doubt nhắc kiểm bên nhận; đang gửi khóa mọi nút, không gửi thêm; 409 `job_state_conflict` có câu tiếng Việt và tải lại | `JobsPage.test.tsx` 5 ca nhóm "chạy lại" | như trên | passed |
| Màn: đổi bộ lọc khi lượt đọc đang treo → không hiện câu rỗng, bảng hay nút Chạy lại của bộ lọc trước (sửa sau review lượt 1; hai ca đỏ khi còn `keepPreviousData`, xanh sau sửa) | `JobsPage.test.tsx` "đổi bộ lọc khi đang tải…", "có bảng Hỏng rồi đổi bộ lọc…" | `npx vitest run src/screens/jobs` | đỏ với mã cũ: `Tests 2 failed \| 21 passed`; sau sửa: `Tests 23 passed (23)` |
| Quy tắc hiển thị (nhóm loại, trạng thái, giờ VN, lúc) | `jobsRules.test.ts` (7 ca) | như trên | passed |
| Màn tự đăng ký đúng đường, quyền `platform.jobs.manage`, nhóm Hệ thống, order 25 | `route.test.tsx`, `src/app/screens.test.tsx` | như trên | passed |
| tsc, eslint màn | — | `npx tsc --noEmit && npx eslint src/screens/jobs` | không lỗi |
| Cổng tĩnh + test gói ảnh hưởng, lượt 1 | ci-task | ci-task | run 46339140047: test (1–6) success; static ĐỎ jscpd (3 đoạn lặp mới: 2 ở JobsPage.test giống BreakerCard.test, 1 ở queue/manage.go) → đã gom; jscpd hẹp trên các tệp đó: `Found 0 clones` |
| Cổng tĩnh + test gói ảnh hưởng, lượt cuối (sau gom lặp và sửa review) | ci-task | ci-task | `CI-TASK XANH` run 46341220659: static success, test (1–6) success (httpapi, queue chạy -race) |

## E2E viết sẵn, chưa chạy

(không có: CRM nội bộ không Playwright theo chủ shop 28/11.)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Màn Sức khỏe hệ thống hiện số việc Hỏng / Không chắc nhưng chưa có liên kết sang màn Việc nền.
- Màn chưa có nút "Bỏ việc" (API `abandonJob` có sẵn), chưa có cột người bán (bảng jobs không có cột này), xem QĐ-615-2, 4.
- Gộp main trước review: nhánh đã chứa main (9dbca033), không có gì để gộp.

## Reviewer

Kết luận: ĐẠT (lượt 2).

- Lượt 2: ĐẠT, không còn phát hiện phải sửa; đối chiếu Ảnh hưởng hai chiều và từng dòng bằng chứng. Tệp màn đọc toàn
  tệp: cả 7 tệp `console/src/screens/jobs/*` (như lượt 1). Ghi chú không bắt buộc (không sửa): quay lại một bộ lọc đã
  xem thì câu rỗng đã lưu của chính bộ lọc đó có thể hiện thoáng khi tải lại (đúng dữ liệu của bộ lọc, không phải bộ
  lọc trước).

- Lượt 1: CẦN SỬA — `placeholderData: keepPreviousData` làm màn hiện câu "không có…" hoặc bảng (kèm nút Chạy lại) của
  bộ lọc trước trong lúc đang tải bộ lọc mới (bẫy CLAUDE.md "đang tải không vẽ như rỗng hay bảng cũ"). Đã sửa: bỏ
  `keepPreviousData` (mỗi bộ lọc một khóa truy vấn, đang tải thì khung xương), thêm 2 test treo lượt đọc. Ghi chú không
  bắt buộc (không sửa): ca "không payload" của màn chỉ kiểm bản giả (bảo đảm thật ở `TestListJobs`); nút chưa khóa khi
  hộp xác nhận đang mở (hộp là modal, chặn nền).
- Tệp màn reviewer đã đọc toàn tệp (lượt 1): `console/src/screens/jobs/JobsPage.tsx`, `JobsPage.test.tsx`,
  `jobsRules.ts`, `jobsRules.test.ts`, `route.tsx`, `route.test.tsx`, `jobs.css`; đọc thêm `ui/PageState.tsx`,
  `app/idempotency.ts`, `ui/DataTable.tsx`, `httpapi/handlers_jobs.go`.
