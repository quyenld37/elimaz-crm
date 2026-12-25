# CI của pull request: số đo và nghiên cứu ngày 24/12/2026

Ghi lại để phiên sau làm tiếp. Chủ shop yêu cầu: nhanh, chất lượng giữ nguyên, không vá từng lỗi.

## Trạng thái

- `main` (`7c913edb`): CI cũ, 6 phần test, lint nằm trong cổng tĩnh.
- Pull request #5, nhánh `ci/ban-chot-2412` (`92f14921`): xanh, chưa gộp. Sửa xếp nhóm tệp, thêm `pr-lint`, `pr-cross`,
  8 phần test, cache công cụ lưu ở `main`, `make hook-test`, 4 test canh trong `tests/deploy/ci_test.go`.
- Phiên mở trong `apps/crm` không `git push` được (hook chặn): chủ shop tự chạy lệnh đẩy.

## Số đo

| Lượt | Tổng | Ghi chú |
|---|---|---|
| PR #2 (6 phần, backend) | 16 phút 11 giây | |
| PR #4 (sửa tài liệu, xếp nhầm nhóm) | 11 phút 47 giây | |
| PR #3 (chỉ tài liệu) | 2 phút 41 giây | |
| PR #5 (bản chốt, 8 phần) | 11 phút 41 giây | mục tiêu 8–9 phút, không đạt |

PR #5 theo job: cổng tĩnh 4:36; lint riêng 8:17 (bước lint 6:05); phần test nhanh nhất 6:06, chậm nhất 11:17 (bước
`go test` 8:28). Mỗi job mất 2,3–2,6 phút chuẩn bị (setup-go 30–50 giây, cài công cụ 65–90 giây, `make db-up` 20 giây).

Gói chậm nhất ở PR #5: `tests/arch` 416 giây, `internal/modules/cash` 322, `internal/modules/reporting` 214,
`internal/modules/fulfillment` 161, `internal/httpapi/web` 160, `internal/queries` 152. Tổng cộng dồn khoảng 3.950 giây.
Phần có tổng chỉ 180 giây vẫn mất 3,5 phút ở bước `go test`: phần lớn là biên dịch và liên kết.

## Nguyên nhân đã xác minh

1. **Cache biên dịch Go đã cũ 13 ngày.** `gh cache list`: chỉ có một bản `setup-go-…` trên `main`, tạo ngày 11/12. Khóa
   của `actions/setup-go` là hash `go.mod`, chỉ lưu khi chưa có khóa đó, mọi job dùng chung một khóa. Mã đổi suốt 13 ngày
   nên job nào cũng biên dịch lại gần hết.
2. **Lint chạy hai lần.** `tests/arch` có `TestLintCleanOnRealCode` (`lint_test.go:116`) chạy golangci-lint trên cả repo,
   trùng với job `pr-lint`. Nhiều khả năng là phần lớn của 416 giây (chưa đo riêng từng test).
3. **PostgreSQL trên CI ghi đĩa như máy thật.** `docker/compose.dev.yml` không đặt `fsync`, `synchronous_commit`, tmpfs.
   Gần như mỗi test tạo và xóa một database (`internal/testkit/pg.go:44`, clone từ template).
4. **Tệp chạy test không được cache.** Với `-count=1`, gói nào cũng liên kết lại bản `-race` ở mỗi lượt (mã nguồn cmd/go).
5. **Hai gói chạy tuần tự:** `internal/platform/files` (101 test, 2 test song song, có chờ 3 giây), `internal/testkit`
   (21 test tuần tự, khoảng 100 lần tạo và xóa database).

## Nghiên cứu (nguồn đã mở ngày 24/12/2026)

- Cache của setup-go: khóa và luật "chỉ lưu khi trượt" ở mã nguồn `actions/setup-go` (`cache-restore.ts`, `cache-save.ts`);
  sự cố nhiều job dùng chung khóa: actions/setup-go#357. Pull request đọc được cache của nhánh mặc định (GitHub Docs,
  dependency caching). Bản `-race` và bản thường nằm riêng trong cache (`go help build`).
- PostgreSQL cho test: tài liệu PostgreSQL mục "Non-Durable Settings" (tắt `fsync`, `synchronous_commit`,
  `full_page_writes`, đĩa RAM). IntegreSQL báo ba thiết lập này được khoảng 30%; pgtestdb khuyên một server trên RAM với
  `fsync=off`.
- Chia test theo thời gian đo: `gotestsum tool ci-matrix` (chia theo gói, tự giữ tệp thời gian). Chia trong một gói:
  `hashicorp-forge/go-test-split-action`.
- golangci-lint: các linter cần kiểu dữ liệu gọi `go list -export`, tức biên dịch bản thường; cache của job test `-race`
  không giúp lint. Action chính thức chỉ cache `~/.cache/golangci-lint`.
- `-race` chỉ chạy trên `main`: không nguồn chính thức nào khuyên. Giữ `-race` ở pull request.
- Cache kết quả test trên CI: không an toàn với test có database. Không dùng.
- Máy chạy: máy chuẩn của GitHub miễn phí cho repo công khai; máy lớn hơn tính tiền. Blacksmith có 3.000 phút miễn phí
  mỗi tháng, cache đặt cạnh máy chạy.

### Tệp CI thật của 9 repo Go lớn (đọc ngày 24/12/2026, thời gian đo từ 3–5 lượt xanh gần nhất)

| Repo | Chia test | `-race` ở pull request | Cache | Máy chạy | Thời gian |
|---|---|---|---|---|---|
| hashicorp/vault | theo thời gian đo, 16 phần (`gotestsum tool ci-matrix`) | có, bỏ ở bản nháp | chỉ cache module | máy lớn | 13–16 phút |
| grafana/grafana | 8 phần theo thứ tự; tích hợp 16 phần theo tệp trọng số viết tay | không | setup-go | máy lớn | 7–13 phút |
| go-gitea/gitea | 2 phần chia theo tên test trong một tệp chạy | một phần | chỉ `main` lưu, pull request chỉ đọc; job làm nóng bản `-race` | máy chuẩn | 16 phút |
| tailscale/tailscale | 3 phần theo hash tên test | có | theo từng phần, chỉ `main` lưu | máy chuẩn | 11–13 phút |
| temporalio/temporal | 5 phần theo hash tên test | có | một job biên dịch trước, các job test dùng lại | máy chuẩn | 24–29 phút |
| prometheus/prometheus | không chia | có | khóa riêng cho bản `-race` | máy chuẩn | 11–19 phút |
| mattermost/mattermost | 4 phần theo thời gian; gói từ 5 phút chia theo tên test | chỉ ban đêm | job làm nóng hằng ngày trên nhánh chính | máy chuẩn | 19–21 phút |
| coder/coder | một job 16–32 vCPU | có | cho phép cache kết quả test | máy trả tiền (Depot) | 4–6 phút |

etcd chạy trên Prow, không so được.

Rút ra:

- Không repo nào chạy máy chuẩn, có `-race` ở mọi pull request, mà dưới khoảng 11 phút. Repo duy nhất nhanh (coder) dùng
  máy 16–32 vCPU trả tiền và cache kết quả test.
- Hầu hết tắt cache có sẵn của setup-go và tự đặt khóa; chỉ nhánh chính được lưu cache (Gitea, Tailscale, Mattermost,
  coder). Khớp với nguyên nhân 1 ở trên.
- Gói test nặng được chia theo tên test (Gitea, Mattermost, coder, Tailscale, Temporal): biên dịch một lần, liệt kê bằng
  `-test.list`, mỗi phần chạy `-run '^(A|B)$'`. Đây là cách gỡ trần 416 giây của `tests/arch` nếu bỏ lượt lint trùng
  chưa đủ.
- Gitea đặt dữ liệu PostgreSQL trên tmpfs. Khớp với mục 3 của đề xuất.
- Mattermost từng bị số đo của phần test hỏng làm lệch cách chia: chỉ lưu thời gian khi mọi phần đều xanh.

## Đề xuất, xếp theo lợi ích trên độ phức tạp (tác dụng là ước lượng, chưa đo)

1. Cache biên dịch riêng cho từng loại job (`cache: false` ở setup-go; một khóa cho test `-race`, một khóa cho lint và
   build), lưu ở `main` sau mỗi lần gộp, pull request chỉ đọc.
2. Bỏ lượt lint trùng: `pr-test` chạy với `-skip '^TestLintCleanOnRealCode$'`; `make ci` trên `main` vẫn chạy đủ. Xem
   `scripts/agent/test-guard.sh` xử lý `-skip` thế nào trước khi làm.
3. Tắt ghi đĩa cẩn thận của PostgreSQL chỉ trên CI, sau `make db-up`: `ALTER SYSTEM SET fsync=off`,
   `synchronous_commit=off`, `full_page_writes=off`, rồi `pg_reload_conf()`.
4. `-vet=off` ở các phần test (vet đã chạy ở cổng tĩnh và lint).
5. `t.Parallel()` cho `internal/platform/files` và test của `internal/testkit`; kiểm `files.RegisterPurpose` (biến toàn
   cục) trước.
6. Chỉ khi vẫn chậm: thay danh sách 6 gói nặng viết tay bằng `gotestsum tool ci-matrix`.

Không làm: bỏ `-race` ở pull request, cache kết quả test, giảm số lượt của test `rapid`.

Mỗi mục đo lại bằng một lượt CI trước khi làm mục kế, để biết mục nào thật sự có tác dụng.

## Nhật ký làm

- 24/12, lượt 1 trên pull request #5: mục 2 (bỏ lượt lint trùng, cờ `TEST_FLAGS` của `pr-test`), mục 3
  (`make db-ci-fast`) và mục 4 của danh sách (`-vet=off`). Tác dụng tách theo gói: `tests/arch` cho mục 2, các gói
  dùng database (`cash`, `reporting`, `fulfillment`, `queries`) cho mục 3.
- Kết quả lượt đó (pull request #6, run 51531088227, đã gộp): cả lượt 10 phút 12 giây (trước 11 phút 41 giây).
  `tests/arch` 416 → 124 giây. Các gói còn lại cộng dồn 3.537 → 3.070 giây (giảm 13%), không đều: `cash` 322 → 374,
  `httpapi/web` 160 → 98, `fulfillment` 161 → 125, `inventory` 148 → 109, `queries` 152 → 169. Log có `SHOW fsync` =
  `off`. Bảy phần test 5,5–7 phút; phần chứa `cash` 9 phút 53 giây (chạy lại: 8 phút 11 giây). Lint 7 phút 12 giây.
  Chỗ nghẽn còn lại: gói `internal/modules/cash`, và khoảng 2,5 phút chuẩn bị mỗi job.
- `TestDo_HangAfterReadTimesOut` (`internal/adapters/facebook`) đỏ một lần ở lượt đó, chạy lại thì xanh; đỏ lại ở
  pull request #40. Đã tìm ra nguyên nhân gốc và sửa ngày 25/12: lỗi ở máy Meta giả, không ở client. Khi client hết
  hạn, TLS gửi `close_notify` trước rồi mới đóng socket. Máy giả thấy bên gọi bỏ thì kết thúc handler mà không ghi gì,
  nên net/http tự gửi 200 rỗng. Máy tải nặng thì client kịp đọc câu này và trả lỗi `<nil>`. Trên máy Mac có tải CPU,
  tái hiện được 1/480 lần; chèn nhịp dừng 20 ms vào net/http đúng chỗ đó và làm chậm việc đóng socket thì 478/480 lần.
  Nay máy giả đóng kết nối, không trả lời; `TestServer_HangNoReplyWhenCallerQuits` giữ việc này. Đường gửi tin thật
  không bị coi nhầm là đã gửi: trả lời 200 thiếu mã tin cho kết quả `unknown` (có ca trong `TestSend_Outcomes`).
- Mục 1 (cache biên dịch) làm ở pull request riêng: pull request chỉ đọc cache của `main`, nên tác dụng chỉ đo được ở
  pull request kế sau khi `main` đã lưu cache. Lượt CI của chính pull request đó chạy không có cache Go (chậm hơn một
  lần). Cùng lúc sửa khóa cache công cụ: trước gắn cả `Makefile`, sửa `Makefile` là mất cache; nay chỉ theo
  `tools/versions.mk`. Sau khi gộp cần xem `gh cache list`: kích thước bản `go-Linux-…` và thời gian bước khôi phục; nếu
  khôi phục lâu hơn phần biên dịch tiết kiệm được thì bỏ lại.
