# CRM — chi tiết lệnh, CI và module mẫu

Chuyển nguyên văn từ `CLAUDE.md` ngày 05/12/2026 (chủ shop chọn rút gọn ngữ cảnh mỗi phiên). `CLAUDE.md` giữ bản tóm tắt;
đọc tệp này khi: chạy hay sửa CI, test từ xa, bể máy; dựng module, đường ghi, adapter mới; chạy nhiều database song song.

## Lệnh

Có dần theo kế hoạch; lệnh nào chưa có thì task tương ứng sẽ tạo.

- `scripts/agent/ci-task.sh` — cổng kiểm của một task, chạy trước khi review (thay `make ci` trong phiên làm task, từ 18/11): đủ mọi cổng tĩnh như `make ci`, test chỉ gói đổi + gói phụ thuộc + cả bộ vùng rủi ro cao nếu chạm (đổi go.mod, testkit thì toàn bộ; migration mới chỉ thêm → gói dùng đối tượng nó chạm, migration thu hẹp hay sửa tệp cũ → toàn bộ, Task 473); so hợp đồng và test-guard với điểm tách nhánh. Toàn bộ test chạy trên `main` do điều phối viên sau mỗi đợt gộp.
- Test từ xa trên GitHub Actions (Task 493, repo private, gói Free 2.000 phút/tháng): `scripts/ci/remote-test.sh <tree|commit> <base> <tệp gói> [tệp gói -race]` (tệp gói: mỗi dòng một gói, hoặc `ALL`) đẩy commit tạm lên `ci/<worktree>`, chạy `.github/workflows/test-remote.yml` (cổng tĩnh `scripts/ci/static-gates.sh` + test chia tối đa 6 phần), in kết quả, phút tính tiền, dòng FAIL; thoát 0 xanh, 1 đỏ, 2 sai tham số, 3 không chạy được từ xa. Điều phối viên gọi trực tiếp khi gộp. Sau khi chủ shop áp `scripts/ci/ci-task-tu-xa.patch`, ci-task chạy từ xa mặc định (`CRM_CI_REMOTE=0` ép chạy máy; `CRM_BASE_BRANCH` chọn nhánh gốc, mặc định dò m4/main). Ước một lượt `ALL` và cập nhật `scripts/ci/test-times.txt`: xem tệp đó.
- Chia máy (Task 494, 495): `scripts/ci/pool.py` giữ chỗ trống theo thứ tự blacksmith (4) → ubicloud (3) → github (3); vps tắt mặc định (Task 498, chậm; `CRM_CI_POOL_SLOTS=vps=1` bật lại 1 chỗ, chỉ ≤ 15 gói, không ALL; ép `CRM_CI_RUNNER=vps` cũng cần bật); hết chỗ thì chờ chỗ đầu tiên trống; bể lỗi hạ tầng tạm hỏng 30 phút; sổ phút tháng (blacksmith ×2, hết ở 2.700; ubicloud ×1, hết ở 1.100 — chủ shop không trả tiền; github hết ở 1.600). Máy Mac 0 chỗ (chủ shop 26/11: máy để làm task, test chạy trong bể): chỉ dự phòng cuối khi không chạy được từ xa hay mọi bể từ xa bị loại, in `== DỰ PHÒNG CUỐI: chạy trên máy Mac (lý do: …)` — gặp dòng này thì báo chủ shop; `CRM_CI_POOL_SLOTS=mac=0` tắt hẳn cả dự phòng, `mac=1` cho mac vào lượt thường. `pool.py status` xem chỗ bận, phút. Cổng tĩnh (`static-gates.sh`) quét gitleaks chỉ phần `BASE..HEAD` của lượt (`make gitleaks GITLEAKS_LOG_OPTS=…`; không biến: mọi nhánh như `make ci`). `CRM_CI_RUNNER=blacksmith|ubicloud|mac|github|vps` ép bể (cả cho remote-test.sh). Điều phối viên test bản đã gộp: `scripts/ci/merge-test.sh [commit|tree] [base] [tệp gói] [tệp -race]` (mặc định HEAD, base cha thứ nhất, ALL), in `MERGE-TEST XANH|ĐỎ (<bể>)`, thoát 0 khi xanh. Gộp mốc (vd m4 vào main) thì test đủ cả e2e: `CRM_CI_E2E=1 scripts/ci/merge-test.sh <commit>` (Task 499: thêm job `e2e` — `tests/e2e` trên compose dev đủ profile — và `console-e2e` — Playwright; chỉ bể từ xa, không Mac, không vps). Bản vá ci-task (cùng tệp `.patch`) cho ci-task đi qua bộ điều phối.
- `make ci` — toàn bộ cổng kiểm (từ Task 3): build, vet, golangci-lint, sinh lại mã và đòi không chênh, `sqlc vet`, `go test -race ./...`, govulncheck, test kiến trúc, oasdiff, jscpd, `test-guard.sh`, danh mục dùng chung, gitleaks.
- Test một gói: `go test -race ./internal/platform/queue/...`
- Chọn test: chỉ gói vừa đổi và gói nhập chúng. Ngoại lệ: chạm vào vùng rủi ro cao thì chạy cả bộ của vùng đó. `-race` chỉ cho gói có mã viết tay hay test bị sửa và vùng rủi ro cao bị chạm; gói chỉ dùng tới chạy test thường (`affected.py --split`, Task 473; toàn bộ `-race` vẫn chạy trên `main` sau mỗi đợt gộp). Vùng rủi ro cao (một nguồn: `HIGH_RISK_DIRS` trong `scripts/agent/lib.sh`): `internal/platform/{tenancy,queue,commands,idempotency,db,webhooks,fieldcrypt,files}`, `internal/modules/{identity,inventory,order,promotion,cash}`, `internal/imager`, `internal/httpapi/guard.go`, `fulfillment/status.go`, `catalog/internal/importer/apply.go`, `catalog/article_html.go` (mở rộng 20/11 sau đóng M1, M2).
- Test mới của gói lớn (order, fulfillment, inventory, customer, catalog…) gọi `t.Parallel()` ở dòng đầu khi có database riêng (`testkit.OpenStaff`) và không dùng trạng thái chung của tiến trình (`t.Setenv`, biến cấp gói, `CaptureSpans`, cổng cố định); test con dùng chung một env chạy lần lượt. Gói order, fulfillment, inventory giới hạn 6 test song song bằng `testkit.SetParallel(6)` trong `TestMain` (máy chủ thử 300 kết nối, nhiều phiên); đổi bằng `-parallel N` (Task 469, 470).
- `make gen` — sinh lại mã ogen, sqlc, bảng route (từ Task 4 và Task 6).
- Màn hình (từ Task 17): `cd console && npm test`, `npx tsc --noEmit`, `npx eslint .`
- **Màn chỉ dùng `console/src/ui/`** (rà UI 29/11, Task 566): màn mới và màn được sửa dựng bằng thành phần của `console/src/ui/` (Button, StatusChip, PageState, Dialog, toast…), không viết tay `<dialog>`, `<table>`, class `btn`, không tự chế hộp thoại, chip trạng thái, trạng thái tải/rỗng/lỗi. Thiếu thành phần thì thêm vào `ui/` (kèm test và mục trong trang "Bộ component"), không làm bản riêng trong màn. Không còn danh sách ngoại lệ (Task 617): lint chặn mọi tệp ngoài `src/ui`. Mockup chuẩn: `docs/mockups/ux-2911/` (`index`, `man-chinh`, `bo-component`), từ 03/12 cộng `DESIGN.md` (hệ thống thiết kế, chủ shop chốt) và `docs/mockups/ux-0312/` (đơn, chi tiết đơn, tồn kho); chỗ khác nhau thì `DESIGN.md` thắng; làm đúng mockup đã chốt, vòng chưa chốt thì không làm. Khoảng cách giữa khối dùng `ui/Stack`, không `marginTop` tay.
- **Giao diện theo quy trình** (chủ shop 03/12, chỉ CRM): mọi task chạm `console/src` theo `docs/quy-trinh-giao-dien.md` (skill `lam-giao-dien`): phân loại M/N (M = màn mới, đổi bố cục, đổi hành vi → mockup chủ shop chốt trước), bớt chữ, chỉ `ui/`, `check-ui` trước/sau, agent `design-critic` "Đạt" rồi mới gửi chủ shop; `task-check` chặn khi thiếu mục "Giao diện".
- PostgreSQL dev: `make db-up` (PostgreSQL 5442, Jaeger 16686, OTLP 4318). Không dùng cổng 4175, 4176, 4180, 4181.
- Nhiều phiên song song trên một máy: mỗi phiên một tên dự án compose và cổng riêng, `make db-up COMPOSE_PROJECT=crm-tNN CRM_PG_PORT=54x2` (thêm `CRM_JAEGER_UI_PORT`, `CRM_OTLP_PORT` nếu cần); test đọc `CRM_TEST_DATABASE_URL` (crm_app, Makefile dựng từ `CRM_PG_PORT`). Chỉ xóa container, volume của dự án compose của mình.
- Phép đo flash sale (module riêng `spikes/flashsale`): `make spike-test`; cách đo tải ở `docs/do-luong/flash-sale-go.md`.
- Test thời gian (nhãn build `perf`, chạy trên máy rảnh): `make perf-test`. Test đúng/sai không lấy ngưỡng giờ thật làm tiêu chí (Task 400).

## Module mẫu

- **Module và đường đọc (Task 7):** `internal/modules/identity`. Phần công khai ở gói gốc (kiểu, sentinel lỗi, hàm
  nhận `ctx` và `*db.DB`); câu SQL trong `queries/identity/*.sql`, sqlc sinh `internal/modules/identity/internal/store`
  (khối riêng trong `sqlc.yaml`); mọi truy vấn trong `tenancy.WithTenant`; test ở gói `_test` trên PostgreSQL thật
  (`testkit.OpenStaff`), quy luật bằng rapid. Đường đọc mẫu: `GET /api/v1/me` — hợp đồng `openapi.yaml` (`x-permission`)
  → `auth` + `guard` → handler mỏng `internal/httpapi/handlers_me.go` → kết quả.
- **Module có chiều người bán (Task 27):** `internal/modules/catalog` — mọi hàm đọc nhận `sellerID` (ADR-29),
  sửa có `version` (khóa dòng rồi so), đường ghi là phương thức của một kiểu `Writer` tự ghi sự kiện, báo hiệu, audit
  trong transaction của bên gọi; module khác đọc qua view `catalog.*_v` (`docs/views.md`).
- **Số dư và sổ chỉ ghi thêm (Task 28):** `internal/modules/inventory` — mỗi lần đổi tồn là một câu UPDATE có điều kiện
  (`movement.go`, `applyDelta`; 0 dòng → sentinel) cùng một dòng sổ trong tx của bên gọi, không đọc số ra Go rồi ghi lại;
  khóa theo ADR-46 nhóm 11 (số dư theo khóa tăng dần, rồi giữ hàng); test quy luật rapid (`property_test.go`), test hai
  đường song song không deadlock (`deadlock_test.go`); module khác nạp tồn bằng `invtest`. Dựng module mới: bản nháp
  `docs/skill-drafts/them-module.md`.
- **Gọi dịch vụ ngoài:** bộ nối ở `internal/adapters/<tên>` (mẫu: `cfaccess`), hiện thực interface do module khai;
  `cmd/crm` nối. Module không nhập `net/http`.
- **Đường ghi (Task 12):** `POST /api/v1/platform/jobs/{id}/retry` (`internal/httpapi/handlers_jobs.go`) — hợp đồng
  có `x-permission` và `IdempotencyKey` → middleware chống trùng → `WriteTx` (một transaction tenant: khóa và đổi dòng
  qua public API của gói sở hữu, `identity.RecordAudit`, lưu kết quả; truyền con trỏ `&gen.X{…}`) → lỗi nghiệp vụ là
  sentinel, đổi sang HTTP ở `errors.go`. Test: 50 yêu cầu song song cùng khóa, `retry_later` không lưu, tenant khác 404.
- **Lệnh điều phối nhiều module (Task 73):** `internal/modules/order` — `create_m2.go` (`Writer.Create`: kiểm không
  database → đọc không khóa → khách → đơn → tồn theo ADR-46, một transaction của bên gọi, lỗi module khác bọc `%w`)
  và `transition.go` (đổi trạng thái đơn chỉ qua `applyTransition`; câu SQL chỉ ở `queries/ord/transition.sql`).
- **Gọi ra ngoài:** lệnh `commands` (Kind từ `CommandKind`, ghi bằng `Enqueue` trong transaction nghiệp vụ); không chắc
  đã gửi → `in_doubt`, không tự gửi lại. Module và đường mới làm theo đúng các mẫu trên.
