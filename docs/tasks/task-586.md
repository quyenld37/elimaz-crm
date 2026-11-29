# Task 586 — Tự gửi hãng G: e2e Go

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ thêm test trong `tests/e2e`, gói `e2e` chỉ có tệp _test; `m3Wiring` thêm trường `clock`, 1 chỗ dựng `wireM3`).
- Gói phụ thuộc ngược: không (gói test `e2e`, không ai nhập).
- Operation OpenAPI bị chạm: không (dùng sẵn POST /orders, POST /orders/{id}/cancel, GET /shipments/{id}).
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: không đổi; test đọc `fulfillment.auto_dispatch_orders`, `fulfillment.auto_dispatch_decisions`, `fulfillment.auto_dispatch_breakers` qua API công khai của gói fulfillment (ReadAutoDispatch, ListAutoDispatchDecisions, ReadAutoDispatchBreakers).
- Test sẽ chạy: `go vet ./tests/e2e/` (biên dịch), `go build`; KHÔNG chạy `tests/e2e` trong task (luật chủ shop 24/11, 28/11); điều phối chạy sau gộp (`CRM_CI_E2E=1`, job e2e Go). Đủ ca của 582/584 đã có ở test gói fulfillment (`auto_dispatch_run_test.go`, `auto_dispatch_watch_test.go`, `auto_dispatch_eval_test.go`).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` không có mục e2e; tìm `newM3Run`, `orderRun`, `waitFor`, `awaitingTracking`, `fakeMode`, `fakeParcels`, `runSchedule`, `noDeadJobs` trong `tests/e2e`.
- Dùng lại: toàn bộ khung `orderRun` (stack đủ M3, hãng giả thật, worker thật). Viết mới: `auto_dispatch_test.go` (cùng gói) và trường `clock` của `m3Wiring` (đồng hồ chỉnh được cho `fulfillment.Deps.Now`, mặc định giờ thật nên test M3 cũ không đổi); không có bản tương đương ở e2e.

## Soát thiết kế

Chỉ mục liên quan tới test e2e; còn lại không áp dụng: không đổi mã sản xuất.

- Khóa/đồng thời (6): ca hai lô cùng chạy gọi `Run` song song 4 lần trên cùng đơn, đòi đúng một vận đơn và một dòng `send:sent` (khóa đơn → dòng trạng thái, ADR-46).
- Đồng hồ (Bẫy: test thời gian chỉ dùng một đồng hồ): giờ của việc tự gửi là đồng hồ chỉnh được `m3Wiring.clock`; `created_at` của đơn đặt lùi so với chính đồng hồ đó, không so với `time.Now()`.
- Chờ theo sự kiện (`waitFor`/`awaitingTracking`), không `Sleep` làm tiêu chí.
- Khác: không áp dụng: không đổi mã sản xuất.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đơn sạch tự đi tới done, một kiện | `TestAutoDispatch_CleanOrderGoes` (tests/e2e) | `go vet ./tests/e2e/` (biên dịch; KHÔNG chạy e2e) | vet sạch; chạy: chờ điều phối (CRM_CI_E2E=1) |
| Mỗi nhóm luật K7, D1, D3, A1, H1 chặn | `TestAutoDispatch_EachRuleGroupBlocks` | như trên | như trên |
| Hủy trong lúc giữ; hủy/sửa trong lô | `TestAutoDispatch_CancelAndEditWhileWaiting` | như trên | như trên |
| Hai lô song song, một vận đơn | `TestAutoDispatch_ParallelBatches` | như trên | như trên |
| Cầu dao mở, đứng chờ, đóng lại | `TestAutoDispatch_BreakerOpensAndRecovers` | như trên | như trên |
| in_doubt tra lại, không gửi lại | `TestAutoDispatch_InDoubtIsLookedUpNotResent` | như trên | như trên |
| Ca đủ ở cấp gói (chạy trong ci-task) | `TestAutoDispatchFlow`, `…Review`, `…StaleInBatch`, `…ConcurrentBatches`, `…StockShort`, `TestAutoDispatchBreaker*`, `…CarrierOutcomes` (internal/modules/fulfillment) | ci-task | xem log ci |

## E2E viết sẵn, chưa chạy

Sáu test `TestAutoDispatch_*` trong `tests/e2e/auto_dispatch_test.go` (tên ở bảng trên). Điều phối chạy: `CRM_CI_E2E=1 scripts/ci/merge-test.sh`.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

- Hãng thử trong e2e là hãng giả (`fake`), ghi cài đặt thẳng bằng `settings.Put` (bỏ Validate chỉ cho viettelpost) như test gói. Vì: không có Viettel Post giả ở e2e. Khác: sửa Validate (trái ràng buộc "chỉ Viettel Post").
- Không chạy e2e trong task (luật chủ shop); chỉ vet/biên dịch. Test cầu dao phụ thuộc thời gian thật của worker nên chờ bằng `waitFor` 40 s, đồng hồ nhích 2 s mỗi lượt.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 2). Lượt 1 CẦN SỬA: test cầu dao bị lệch OpenUntil và đua fakeMode/Resend → đã sửa (chờ cả ba đơn sang Cần duyệt rồi mới đọc cầu dao; bỏ kiểm fakeParcels()==0). Ghi chú còn lại: nếu một đơn bị cầu dao chặn lần gửi lại thì waitFor thứ hai có thể hết 40 s (xác suất thấp); sửa nếu e2e chạy thật gặp.
Tệp reviewer đã đọc: tests/e2e/auto_dispatch_test.go, tests/e2e/m3_stack_test.go, docs/tasks/task-586.md, auto_dispatch_run.go, auto_dispatch_watch.go.

## Gộp vào main

- Nhánh `task-586` (commit 59d253b8, chỉ test e2e + tệp task) gộp `--no-ff` vào main 03782975.
- Lệnh new-task tạo tệp task mẫu chưa theo dõi trên main, chặn merge; bỏ tệp mẫu đó, dùng tệp task của nhánh (có đủ mục), thêm mục này.
- Xung đột duy nhất: mã sinh `console/src/api/index.ts` (nhánh cũ hơn main, thiếu các thao tác mới của main). Không sửa tay: `openapi/openapi.yaml` gộp tự động không xung đột, chạy `make gen` → tệp sinh ra trùng đúng bản của main (không chênh so với HEAD).
- `tests/e2e/auto_dispatch_test.go` (mới), `tests/e2e/m3_stack_test.go` (thêm `stepClock`, `Deps.Now`) gộp tự động; `fulfillment.Deps.Now` có sẵn trên main.
- Kiểm trên máy: `go build ./...` OK; `go vet ./tests/e2e/` OK.
- Test từ xa: merge-test (nhãn integrate-main-586, vps=0) trên tree bf9dd6da, base HEAD, gói `./tests/arch` (+ -race), cổng tĩnh đầy đủ. Không chạy e2e (luật phiên gộp); sáu test `TestAutoDispatch_*` vẫn ở "E2E viết sẵn, chưa chạy".
- Lượt merge-test 1 (run 46305695314, github): ĐỎ ở cổng jscpd — 1 đoạn trùng mới trong chính `tests/e2e/auto_dispatch_test.go` (hai thân `waitFor` của test cầu dao, dòng 427–432 và 438–443: nhích đồng hồ + `Run`). Nhánh chưa từng qua jscpd (task không chạy ci-task từ xa). Sửa: gom thành hàm cục bộ `tick` trong `TestAutoDispatch_BreakerOpensAndRecovers`, hành vi không đổi; `go vet ./tests/e2e/` OK. Lượt 2 trên tree 9b9125cd.
- Reviewer (phần gộp): ĐẠT, không phát hiện phải sửa. Đã đối chiếu mọi ký hiệu test dùng còn trên main (`Deps.Now`, `AutoDispatchSummary` (có thêm `Early` của Task 599), `ReadAutoDispatchBreakers`, `settings.Put`, `commands.ResolveInDoubt`…). Ghi chú: số đếm `sum.Queued`/`sum.Review` trong e2e chỉ được xác nhận khi chạy `CRM_CI_E2E=1 scripts/ci/merge-test.sh` (Task 598/599 đổi hành vi `Run`).
- Reviewer lượt 2 (sau sửa jscpd): ĐẠT — `tick` giữ đúng thứ tự đặt giờ → nhích 2 s → `Run`, hai lần chờ dùng chung một `clock`, hành vi không đổi.
- Lượt merge-test 2 (run 46306818688, github, tree 9b9125cd): MERGE-TEST XANH (cổng tĩnh gồm jscpd + `./tests/arch` -race). Không có test chập chờn.
