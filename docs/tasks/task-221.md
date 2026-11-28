# Task 221 — Đóng mốc M5 (M5-38)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md`, mục "Task 221 (M5-38)". Loại việc (quy trình mục 3): A (đóng mốc), kèm test bắt đột biến và sửa phát hiện của review độc lập (nếu có).

## Ảnh hưởng

Điền trước khi viết test (bản đầu); cập nhật nếu review độc lập buộc sửa mã.

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): **không có**. Phần mã: test bắt đột biến (tệp
  `*mutation_m5*_test.go`) và một sửa hành vi từ review độc lập (phát hiện 1): hàm không xuất `order.flashOrderByRef`
  (3 chỗ gọi trong `flashbuy.go`: `BuyFlash` bước 2, `buyFlashLocked` khi claim hụt, `sameRefOrder`) trả
  `ErrDuplicateOrder` khi đơn của mã ngoài đã hủy. Câu sqlc `FlashOrderByExternalRef` (`queries/ord/flash.sql`) thêm cột
  `o.status` → kiểu sinh `store.FlashOrderByExternalRefRow` thêm `Status` (2 chỗ dùng: `flashbuy.go`, `flashcomplete.go`
  — chỗ sau chỉ đọc trường khác, không đổi).
- Gói phụ thuộc ngược (go list): `internal/modules/order` được nhập bởi `internal/httpapi`, `internal/httpapi/web`,
  `cmd/crm`, `tests/e2e`, các module/gói đọc đơn (reporting, cash, fulfillment…); đường HTTP chịu ảnh hưởng: `POST
  /api/v1/web/flash-sales/{…}/buy` (`webFlashBuy`) — mã ngoài của đơn đã hủy nay nhận 422 `idempotency_key_reused`
  (ánh xạ sẵn có của `ErrDuplicateOrder`, `errors_order.go`) thay vì 200 `bought`. Website (`src/server/crm/flash.ts`,
  nhánh `crm/m5`) sinh mã ngoài mới cho mỗi lượt giữ mới nên không gửi lại mã của đơn đã hết hạn. Test thêm vào
  `internal/modules/{order,promotion,inventory,identity}`, `internal/httpapi` — không gói nào nhập tệp `_test.go`.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không có.
- Câu sqlc, bảng, pha migration: một câu đọc `FlashOrderByExternalRef` thêm cột (không đổi bảng, không migration).
- Test sẽ chạy: test bắt đột biến mới (từng test bằng `-run`, kiểm bằng `go test -overlay`: đột biến → đỏ, mã thật →
  xanh); mutation từ xa (gremlins) theo nhóm tệp vùng cao M5; ci-task (gói đổi + phụ thuộc, vùng cao chạm → cả bộ);
  e2e Go đóng mốc một lần (`CRM_CI_E2E=1 remote-test.sh … ALL ALL`).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `testkit.OpenStaff`, bộ dựng dữ liệu flash
  `promotion/flashtest`, `invtest`, các hàm dựng env của test sẵn có trong từng gói (flashbuy_test, web_test…).
- Dùng lại / viết mới vì: test mới dùng lại hàm dựng env của gói; không thêm hàm chung. Bộ chạy mutation từ xa
  (`tests/mutationrun/<nhóm>`) là công cụ tạm như Task 182, không commit.

## Soát thiết kế

- 5.1–5.12: phần test và tài liệu không thêm dữ liệu, module, đường HTTP, thư viện. Sửa phát hiện 1: logic ở lại module
  `order` (hàm của nó), không đổi hợp đồng OpenAPI (`webFlashBuy` trả lỗi qua `#/components/responses/Error`; mã `idempotency_key_reused` đã có
  trong `x-error-codes`; ánh xạ ở một chỗ `errors_order.go`; `flashRefusal` đã xếp `ErrDuplicateOrder` vào loại "trả
  ngay, không lưu theo khóa"), không đổi bảng.
- 6.1–6.3 (sửa phát hiện 1): chỉ thêm một phép so trên dòng đã đọc trong cùng tx, trước khi lấy claim; không thêm khóa,
  không đổi thứ tự khóa ADR-46. Lượt chạy lại của `RetryTx` đọc lại dòng, không giữ trạng thái. Đơn đã hủy không bao
  giờ quay lại `draft` (bảng chuyển trạng thái), nên kết quả không đổi giữa hai lần đọc.
- 6.1–6.13: test mới không thêm khóa, transaction; test song song dùng database riêng (`t.Parallel()` + `OpenStaff`),
  chờ theo sự kiện, không lấy giờ thật làm tiêu chí (Task 400), một đồng hồ khi so thời gian.

## Quyết định thay chủ shop

- **QĐ-221-1 Đóng cả hai đợt M5 trong một lượt.** Kế hoạch (bảng "Cần xong trước") cho M5-38 đóng đợt 1, đợt 2 (flash
  sale) đóng ở lượt riêng; nhưng mọi task đợt 2 phía CRM (187, 199–206, 219, 220) đã gộp `main` và lệnh điều phối giao
  đóng M5. Nghiệm thu, mutation, review độc lập phủ cả hai đợt. Bật flash sale trên website vẫn là quyết định riêng
  (`FLASH_SALE_ENABLED=false`). Phương án khác: chỉ đóng đợt 1 — bỏ vì để lại mã flash đã gộp mà chưa soát.
- **QĐ-221-2 Mutation chạy trên GitHub Actions bằng bộ chạy tạm, không commit** (như QĐ-182-1): mỗi nhóm tệp một test
  tạm `tests/mutationrun/<nhóm>` gọi `gremlins unleash` với `.gremlins.yaml`; thêm `GOFLAGS='-count=1 -run=^(<test của
  tệp>)$'` để mỗi đột biến chỉ chạy test của tệp đó (gói `order` cả bộ 3–7 phút mỗi đột biến, không chạy nổi). Hệ quả:
  đột biến do test khác trong gói bắt vẫn ghi LIVED/NOT COVERED → số đo thấp hơn thật, không cao hơn. Phương án khác:
  `make mutation` cả gói (không xong trong hạn 30 phút của job), máy Mac (cấm).
- **QĐ-221-3 Không thêm `internal/httpapi/{servicekey,admission}.go` vào `HIGH_RISK_DIRS`** (tệp hook, chủ shop sửa;
  QĐ-182-2): chỉ ghi chú ở `.gremlins.yaml`; phần còn lại của vùng cao M5 đã nằm trong gói của `HIGH_RISK_DIRS`.
- **QĐ-221-4 Sửa phát hiện 1 của review độc lập ngay trong task** (kế hoạch Step 2 "sửa phát hiện"): đơn của mã ngoài
  đã hủy → `ErrDuplicateOrder` (422 `idempotency_key_reused`, không lưu theo khóa) thay vì 200 `bought` với đơn đã hủy.
  Chọn lỗi có sẵn thay vì mã lỗi mới để không đổi hợp đồng OpenAPI; website sinh mã ngoài mới mỗi lượt giữ nên không
  gặp ca này khi chạy đúng. Phương án khác: cho mua lại với cùng mã ngoài (phải đổi unique `external_ref`, đổi bảng);
  mã lỗi mới `flash_order_cancelled` (đổi hợp đồng, website phải sửa). Đảo ngược: bỏ nhánh `StatusCancelled` trong
  `flashOrderByRef`.
- **QĐ-221-5 Bốn phát hiện thấp của review độc lập không sửa ở đây** (ghi "Việc phát hiện thêm"): (2) đơn nháp flash có
  bất biến hỏng nằm `draft` mãi — chỉ khi dữ liệu đã lệch, đối chiếu đêm bắt; (3) cờ "hết suất" bị ghi đè sau commit tự
  lành ≤ 2 s, không bán sai; (4) CIDR tin `Cf-Connecting-Ip` — giả định triển khai, ghi vào threat model và RUNBOOK
  (sổ tay đêm mở bước 4); (5) giới hạn mỗi khách theo hồ sơ giữ SĐT, không theo hồ sơ gốc sau gộp — 09 G9 chưa nói rõ,
  thêm vào đề xuất sửa spec.
- **QĐ-221-6 Bước bản thử (Step 4) và ca V/D:** ghi "chờ server thử của hệ mới" ở `docs/nghiem-thu/m5.md` (giao việc
  /goal 28/11), không chặn commit. Ba bộ e2e Playwright của website nguồn CRM không chạy (chủ shop 28/11: không
  Playwright; bộ đó là việc của website khi deploy). E2E Go chạy một lần sau commit đóng mốc.
- **QĐ-221-7 Tệp đề xuất sửa spec ở `docs/m5/de-xuat-sua-spec.md`** đúng tên kế hoạch; Claude không sửa spec.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Step 1: mutation vùng cao M5 ≥ 80% mỗi nhóm | gremlins lượt 1 (11 nhóm) và lượt 2 (12 nhóm) | `remote-test.sh <tree> HEAD tests/mutationrun/<nhóm>` (QĐ-221-2); lượt 1 run 46169245835…46169275921, lượt 2 run 46187663606…46188417034 | lượt 2: order web 100%, webq 97,62%, promotion flash 100%, lifecycle 98,36%, webbatches 98,88%, webcampaign 98,69%, birthday 98,20%, inventory flash 73,08% → 93,65%, identity 87,14% → 98,57%, httpapi servicekey 94,74%; order flash 88,46% (lượt 1; lượt 2 chạm hạn), httpapi admission chưa đo trọn (chạm hạn) — bảng `docs/mutation.md` "Lần chạy M5" |
| Đột biến còn sống: test bắt hoặc lý do | 47 test `TestMutM5*` trong 6 tệp `*mutation_m5*_test.go` | mỗi test: `go test -count=1 -run '^…$'` (xanh) và `PWD=<worktree> go test -overlay … -run '^…$'` (đỏ với đột biến) | lý do từng đột biến còn sống: `docs/mutation.md`; ví dụ `TestMutM5_TakeFlashUnits` overlay `flashtake.go:23` (`>`→`>=`) → FAIL, mã thật → ok |
| Step 2: review độc lập, sửa phát hiện | agent mới (không xem lập luận) | — | 0 nặng, 1 trung bình (sửa), 4 thấp (ghi lại) — `docs/nghiem-thu/m5.md` "Review độc lập" |
| Phát hiện 1: mã ngoài của đơn đã hủy không trả `bought` | `TestFlashBuy_SameRefAfterCancelled` | `go test -count=1 -run '^TestFlashBuy_SameRefAfterCancelled$' ./internal/modules/order/` | trước sửa: `FAIL … hết hạn, cùng mã ngoài: {Result:bought OrderID:… ExpiresAt:0001-01-01…}`; sau sửa: `ok`; cùng lệnh với `TestFlashBuy_SameExternalRef`, `TestFlashBuy_RefOfOtherCustomer`, `TestFlashRelease_ExpireWhileOpen` → `ok` |
| Step 3: RUNBOOK, threat model, đề xuất sửa spec, số đo quy trình, ADR | — | đọc; tên test trong tài liệu: `git grep "func <tên>("` (tệp mới: `grep -r`) | RUNBOOK mục "Sổ tay đêm mở cho website" (6 bước, đường lùi); `docs/threat-model-m5.md` bản cuối; `docs/m5/de-xuat-sua-spec.md` (17 dòng); `docs/do-luong/cai-dat-agent-m5.md`; "Kiểm bằng" ADR-18, 21, 28, 39, 40, 41, 47; mọi tên test có thật trừ `TestSourceSignatureAndSplit` (ADR-21, dòng cũ từ M1, không phải phần M5) |
| Cổng kiểm của task | ci-task | `ci-task.sh` lần 1 (run 46192321133): test 6/6 phần xanh, cổng tĩnh đỏ (4 lint, 8 jscpd — sửa); lần 2 (run 46193548568): cổng tĩnh **xanh**, test 5/6 phần xanh, phần 3 đỏ một ca `TestSearchPlans/đuôi_số_4_chữ_số` (gói `customer`, task không chạm: planner chọn Seq Scan) | chạy lại riêng gói customer trên bản mã y hệt: `remote-test.sh <tree> HEAD <customer>` → `REMOTE-TEST XANH` (run 46194414215) — chập chờn, không do task |
| 33 ca M5 có test máy | bảng `docs/nghiem-thu/m5.md` | grep tên test | 33/33 |
| Step 4 (bản thử, nhân viên) | — | — | chờ server thử của hệ mới (QĐ-221-6) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Một commit (kế hoạch: commit test ở Step 1, sửa ở Step 2, tài liệu ở Step 3): gộp để một lượt reviewer duyệt cả test
  thêm, sửa phát hiện 1 và tài liệu. Thay đổi cấu trúc duy nhất là trong test, để qua jscpd: `flashEnv.schedule` gọi
  hàm mới `scheduleAt` (giá thường, giá flash tùy ý; thân cũ dời sang), `TestWebCampaign_MaxPercent` dùng
  `env.setMaxPercent` thay closure cùng nội dung — không đổi điều test kiểm.
- Test bắt đột biến do bốn agent con viết theo danh sách đột biến còn sống (mỗi agent một tệp riêng, kiểm bằng
  overlay); tôi đọc lại, thêm ba ca (`TakeFlashUnits` qty MaxInt32, khách sau khách trùng SĐT, xem trước thiếu
  `preview_revision`), gom hàm chờ khóa của test order (`mutHold`, `mutBlocked`) và sửa lint.
- Ca-task lần 1 đỏ cổng tĩnh (4 lint, 8 đoạn jscpd trong test mới; test 6 phần xanh) — đã sửa, chạy lần 2.

## E2E viết sẵn, chưa chạy

Không thêm e2e mới. E2E Go đóng mốc đã chạy sau commit 9ecf15d3 (`CRM_CI_E2E=1 remote-test.sh HEAD 33a10367 ALL ALL`,
run 46195076414): mọi gói xanh 6/6; `tests/e2e` 37/45 qua, 8 đỏ (M1/M3/M6) — **đỏ sẵn trên `main`**, cùng 8 ca đỏ trên
commit gốc 33a10367 (run 46196170593). Chi tiết: `docs/nghiem-thu/m5.md` "Lượt chạy máy".

## Việc phát hiện thêm

- Review độc lập M5, phát hiện 2: đơn nháp flash hủy lỗi nghiệp vụ trong `expireOneByOne` bị bỏ qua mãi (giữ suất tới
  đóng đợt) — nên ghi cảnh báo ngay thay vì chờ đối chiếu đêm.
- Phát hiện 3: ghi cờ "hết suất" sau commit có thể đè cờ vừa dựng lại (tự lành ≤ 2 s) — ghi kèm phiên bản nếu số đo
  thật cho thấy lượt đầu bị `sold_out` oan.
- Phát hiện 4: khi dựng server thử/production phải bảo đảm cổng gốc `crm-api` chỉ vào được qua Cloudflare (CIDR đọc
  `Cf-Connecting-Ip`).
- Phát hiện 5: giới hạn flash theo hồ sơ giữ SĐT hay hồ sơ gốc — chờ chủ shop (đề xuất sửa spec dòng 17).
- Thêm `internal/httpapi/servicekey.go`, `admission.go` vào `HIGH_RISK_DIRS` (tệp hook, chủ shop sửa).
- Đo trọn mutation nhóm `order` flash và `httpapi` admission (lượt 2 chạm hạn 27 phút: test chờ khóa chậm, mỗi đột
  biến dựng lại gói httpapi) — cần job dài hơn hay chạy gremlins từng phần.
- **8 e2e đỏ sẵn trên `main` 33a10367** (không do M5; giao điều phối viên): `TestM3Chaos_StatementBatchRestart`,
  `TestM3FullFlow`, `TestM3FullFlow_CarrierReturn`, `TestM3TwoSellers` (429 `rate_limited` đọc bảng kê COD, quá 5 s chờ
  vận đơn `returned`), `TestMotDonDiTron_Script` (409 `invalid_transition` ở `POST /carrier-accounts/{id}/locations/sync`),
  `TestReportsGolden`, `…_MatchIndependentCounts`, `…_ExcelExportMatchesJSON` (chờ vận đơn `returned`). M5 chỉ ghi "đã
  đóng" khi lượt e2e đóng mốc chạy lại xanh.
- `TestSearchPlans` (customer, `search_explain_test.go:149`) chập chờn theo planner trên máy CI (Seq Scan ở ca đuôi số 4 chữ số).
- ADR-21 còn nhắc `TestSourceSignatureAndSplit` (không còn trong mã) — dòng của M1/M4.
- Website: ba bộ e2e Playwright nguồn CRM (Task 218) chưa chạy lần nào; nhánh `crm/remove-nhanh` thiếu 3 commit mới nhất
  của `crm/m5` (cần rebase/merge trước đêm mở).

## Reviewer

Kết luận: ĐẠT (vòng 1, agent `reviewer`, trên `git diff --cached` 26 tệp, bản đã gộp `main` 33a10367).

- Không có phát hiện phải sửa. Reviewer kiểm: nhánh `StatusCancelled` trong `flashOrderByRef` ở cả 3 chỗ gọi trả lỗi
  thẳng lên (`sameRefOrder` trả claim trước, tx lùi cả hai); mã sinh `flash.sql.go` khớp nguồn SQL; `flashRefusal` đã
  xếp `ErrDuplicateOrder` vào loại không lưu theo khóa; `scheduleAt`, `setMaxPercent` chỉ dời mã; 47 hàm `TestMutM5*`
  kiểm hành vi thật trên PostgreSQL, chờ khóa theo sự kiện (`pg_locks`), goroutine có kênh `done`, `t.Cleanup` thả khóa;
  9 tên test lấy ngẫu nhiên ở `docs/nghiem-thu/m5.md` đều có thật.
- Ghi chú không bắt buộc: `TestMutM5Web_FlushAllTimesAndTenants` — 16 vòng duyệt map chỉ là xác suất rất cao bắt đột
  biến, không làm test xanh sai; bước 3 (Claim hụt) với đơn đã hủy nay trả `ErrDuplicateOrder` thay vì `over_limit`
  — nhất quán với bước 2 và QĐ-221-4.
