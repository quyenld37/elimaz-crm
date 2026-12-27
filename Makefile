# Lệnh dev của CRM (kế hoạch M0 bản 5). Task 3 thêm `ci`, Task 4 và 6 thêm `gen`.
#
# Cổng mặc định đúng kế hoạch (PostgreSQL 5442, Jaeger UI 16686, OTLP 4318). Nhiều phiên chạy song song
# trên một máy thì mỗi phiên đặt tên dự án compose và cổng riêng, ví dụ:
#   make db-up COMPOSE_PROJECT=crm-t02 CRM_PG_PORT=5452 CRM_S3_PORT=8440 CRM_S3_OFFSITE_PORT=8441
#   make spike-test CRM_PG_PORT=5452
# Test đọc chuỗi kết nối từ CRM_TEST_DATABASE_URL (crm_app); mặc định dựng từ CRM_PG_PORT.

include tools/versions.mk

COMPOSE_PROJECT ?= crm
CRM_PG_PORT ?= 5442
export CRM_PG_PORT
CRM_TEST_DATABASE_URL ?= postgres://crm_app:crm_app_dev@127.0.0.1:$(CRM_PG_PORT)/crm?sslmode=disable
export CRM_TEST_DATABASE_URL

CRM_S3_PORT ?= 8333
CRM_S3_OFFSITE_PORT ?= 8334
CRM_IMAGER_PORT ?= 4193
export CRM_S3_PORT CRM_S3_OFFSITE_PORT CRM_IMAGER_PORT

# Image chính của compose dev theo dự án compose (việc treo Task 395): phiên song song không ghi đè image của nhau.
# CI đặt CRM_IMAGE=crm:<mã commit>.
CRM_IMAGE ?= crm:$(COMPOSE_PROJECT)
export CRM_IMAGE

COMPOSE := docker compose -p $(COMPOSE_PROJECT) -f docker/compose.dev.yml

# Dịch vụ M1 có profile riêng (Valkey của M5, Task 184: profile valkey, luôn bật ở dev); `dev` chỉ bật profile nào đã có Dockerfile (Task M1-42, M1-31, M1-45 thêm).
DEV_PROFILES := $(if $(wildcard docker/imager/Dockerfile),--profile imager) \
	$(if $(wildcard tools/fakecarrier/Dockerfile),--profile fakecarrier) \
	$(if $(wildcard docker/filesync/Dockerfile),--profile filesync) \
	--profile valkey

.PHONY: db-up db-ci-fast db-down db-reset devprobe-test perf-test perf-m2 perf-reports perf-reports-load spike-test test-imager test-imager-compose image app-up app-down image-check verify-drill demo-mot-don

db-up: ## Dựng PostgreSQL 18, Jaeger, SeaweedFS (kho chính, kho ngoài giả, tạo bucket), chờ tới khi sẵn sàng
	$(COMPOSE) up -d --wait

# Test tạo và xóa một database cho gần như mỗi ca; PostgreSQL mặc định ghi đĩa cẩn thận từng lần. Tắt ba thiết lập này
# (tài liệu PostgreSQL, mục Non-Durable Settings) không đổi kết quả câu SQL, chỉ mất dữ liệu khi máy sập, mà database
# của CI bỏ đi sau mỗi lượt. Lưu vào postgresql.auto.conf của volume: không chạy trên máy dev có dữ liệu cần giữ.
db-ci-fast: ## CHỈ TRÊN CI, sau db-up: PostgreSQL thử không ghi đĩa cẩn thận (fsync, synchronous_commit, full_page_writes)
	$(COMPOSE) exec -T postgres psql -U postgres -d crm -v ON_ERROR_STOP=1 \
		-c "ALTER SYSTEM SET fsync = off" -c "ALTER SYSTEM SET synchronous_commit = off" \
		-c "ALTER SYSTEM SET full_page_writes = off" -c "SELECT pg_reload_conf(), pg_sleep(1)" -c "SHOW fsync"

dev: ## Như db-up, cộng các dịch vụ M1 đã có mã (imager, fakecarrier, filesync)
	$(COMPOSE) $(DEV_PROFILES) up -d --wait --build

probe-test: ## Phép thử SeaweedFS (Task M1-40) trên compose dev: make dev trước; ghi số đo vào docs/do-luong/seaweedfs-m1.md
	go test -tags probe -count=1 -v ./tests/probe/...

# Test thời gian (nhãn build perf, Task 400): ngưỡng thời gian không nằm trong test đúng/sai vì phụ thuộc máy bận hay
# rảnh. Chạy trên máy rảnh (không phiên test khác cùng dùng PostgreSQL).
perf-test: ## Trần thời gian câu nhận việc ở 100.000 việc chờ (50 ms, Task 394), đối soát 50.000 số dư (60 s), lệnh treo của imager bị giết (2 s), cần PostgreSQL dev
	go test -tags perf -count=1 -run '^TestClaimLongQueueTimeBudget$$' -v ./internal/platform/queue/
	go test -tags perf -count=1 -run '^TestReconcile_LargeTenantTimeBudget$$' -v ./internal/modules/inventory/
	go test -tags perf -count=1 -run '^(TestImager_HangKilledTimeBudget|TestExecRunner_TimeoutTimeBudget)$$' -v ./internal/imager/

# Đo báo cáo M6 trên dữ liệu gấp 10 lần (kế hoạch M6 Task 243, ngoài make ci): p95 dưới 2 s, không Seq Scan bảng lớn,
# xuất 200.000 dòng dưới 60 s và bộ nhớ dưới 100 MB, chụp tồn một ngày dưới 10 s. Quy mô đủ cần máy rảnh (hàng triệu
# dòng, vài GB); REPORT_PERF_SCALE=0.1 chạy 1/10 (số đo ghi kèm quy mô). Kết quả: các dòng "PERF" của -v.
perf-reports: ## Đo báo cáo M6 trên dữ liệu gấp 10 lần (Task 243); REPORT_PERF_SCALE=0.1 chạy cỡ nhỏ
	go test -tags perf -count=1 -timeout 120m -run '^(TestReportsPerf|TestSalesReportsPerf)$$' -v ./internal/modules/reporting/

# Tải báo cáo nặng giữa giờ bán (BC05): xem loadtest/README.md, mục "Bộ thử tải báo cáo M6".
perf-reports-load: ## Thử tải BC05: tạo đơn 5/giây, thêm 4 người xem báo cáo kỳ 366 ngày (loadtest/reports_run.sh)
	loadtest/reports_run.sh

# Thử tải M2 (kế hoạch M2 Task 88, ngoài make ci): 1 triệu khách, 5 triệu đơn nạp bằng tools/seedperf, tìm khách và lên
# đơn 10× bằng k6; cần compose dev riêng (make db-up), database mới. Chủ shop 26/11: máy Mac không chạy tải nặng.
perf-m2: ## Thử tải M2: tìm khách trên 1 triệu khách (p95 < 300 ms) và lên đơn 10× (loadtest/m2_run.sh)
	loadtest/m2_run.sh

# Test của imager cần libvips: chạy trong stage `test` của docker/imager/Dockerfile (cùng bản libvips với image chạy).
# --init: tini gặt tiến trình con mồ côi để test nhóm tiến trình bị giết thấy đúng. IMAGER_REQUIRE_VIPS=1: ca cần
# libvips, prlimit không được tự bỏ qua.
test-imager: ## Test của internal/imager, cmd/imager với libvips thật (Task M1-42)
	docker build -q -f docker/imager/Dockerfile --target test -t crm-imager-test . >/dev/null
	docker run --rm --init -e IMAGER_REQUIRE_VIPS=1 crm-imager-test \
		go test -race -count=1 $(TEST_IMAGER_FLAGS) ./internal/imager/... ./cmd/imager/...

test-imager-compose: ## Container imager của compose dev: không biến bí mật, không tới PostgreSQL hay cổng nội bộ của SeaweedFS, chỉ đọc (dựng lại imager)
	$(COMPOSE) --profile imager up -d --wait --build imager imager-port s3-imaging postgres seaweedfs
	COMPOSE_PROJECT=$(COMPOSE_PROJECT) CRM_IMAGER_PORT=$(CRM_IMAGER_PORT) go test -tags imagercompose -count=1 -run '^TestImagerCompose_' -v ./internal/imager/

# ---- Image chính và ba vai trò trên compose dev (Task 21). Cổng máy: CRM_API_PORT (4197; 4190 nằm trong danh sách cổng fetch chặn), CRM_INGEST_PORT (4191).
image: ## Dựng image chính $(CRM_IMAGE) (mặc định crm:<dự án compose>; Go tĩnh, distroless, không root)
	docker build -t $(CRM_IMAGE) .

app-up: ## Migrate một lần rồi chạy crm-ingest, crm-api, crm-worker từ $(CRM_IMAGE) (make db-up và make image trước)
	$(COMPOSE) --profile app run --rm -T crm-migrate
	$(COMPOSE) --profile app up -d --wait --no-deps crm-ingest crm-api crm-worker

app-down: ## Gỡ ba vai trò (giữ database)
	$(COMPOSE) --profile app rm -sf crm-migrate crm-ingest crm-api crm-worker

demo-mot-don: ## Kịch bản "một đơn đi trọn" trên compose dev: hãng giả, thẻ Access giả, khóa sinh lúc chạy (Task 395; make db-up, make image trước)
	COMPOSE_PROJECT=$(COMPOSE_PROJECT) scripts/demo/mot-don-compose.sh

image-check: ## Kiểm image: health 200, healthy, uid khác 0, không .env*, kích thước (Task 21 Step 1; make db-up trước)
	COMPOSE_PROJECT=$(COMPOSE_PROJECT) scripts/ops/image-check.sh

verify-drill: ## Diễn tập sao lưu và kiểm bản sao lưu hằng tuần trên compose diễn tập crm-t02 (Task 21 Step 2)
	scripts/backup/verify-drill.sh

db-down: ## Dừng container, giữ dữ liệu
	$(COMPOSE) down

db-reset: ## Xóa container và volume dữ liệu của dự án compose này
	$(COMPOSE) down -v

spike-test: ## Test phép đo flash sale trên PostgreSQL dev (module riêng spikes/flashsale)
	cd spikes/flashsale && go test -race -count=1 ./...

fuzz-xlsx: ## Fuzz xlsx.Read 60 s trên byte ngẫu nhiên: không panic, không treo (Task M1-38; chạy khi đổi gói xlsx hay nâng excelize)
	go test -run '^$$' -fuzz '^FuzzRead$$' -fuzztime 60s -fuzzminimizetime 5s ./internal/platform/xlsx/

# ---- Cổng kiểm (Task 3). `make ci` là lưới cuối; CI trên máy chủ git chạy đúng lệnh này.
# Task 4 thêm sinh mã sqlc và sqlc vet; Task 6 thêm ogen, bảng route, oasdiff.
# oasdiff đứng đầu: chạy vài giây, nhánh cũ hơn main thì đỏ ngay chứ không đợi hết test (27/12/2026).
.PHONY: mutation ci-tools ci build vet lint test test-part vuln catalog catalog-check jscpd test-guard hook-test gitleaks gen gen-check sqlc-vet oasdiff console-deps console-check

ci: oasdiff build vet lint gen-check sqlc-vet test vuln catalog-check jscpd test-guard hook-test gitleaks console-check ## Toàn bộ cổng kiểm phần đã có

gen: console-deps ## Sinh lại mã từ nguồn: sqlc (queries/ -> internal/**/internal/store), ogen, bảng route và client màn hình (openapi/openapi.yaml -> console/src/api)
	sqlc generate
	ogen -config openapi/ogen.yml -target internal/httpapi/gen -package gen -clean openapi/openapi.yaml
	go run ./tools/routegen -in openapi/openapi.yaml -out internal/httpapi/routes_gen.go
	cd console && npm run --silent gen

gen-check: gen ## Mã sinh phải khớp bản trong git (kể cả tệp sinh mới chưa commit)
	git diff --exit-code -- internal console/src/api
	git ls-files --others --exclude-standard -- 'internal/*/internal/store/*' 'internal/httpapi/gen/*' internal/httpapi/routes_gen.go 'console/src/api/*' | (! grep .)

# ---- Màn hình (Task 17). Phiên bản ghim trong console/package-lock.json; lý do chọn: docs/chon-cong-cu-console.md.
console-deps: ## Cài đúng phụ thuộc đã ghim của console (bỏ qua khi lock không đổi)
	@if [ ! -f console/node_modules/.package-lock.json ] || [ console/package-lock.json -nt console/node_modules/.package-lock.json ]; then \
		cd console && npm ci --no-audit --no-fund; fi

# VITEST_ARGS: truyền --changed=<BASE> để chỉ chạy test liên quan tệp đổi.
VITEST_ARGS ?=
console-check: console-deps ## tsc (TypeScript 7), eslint, prettier, vitest, bản dựng, gitleaks trên console/dist
	cd console && npx tsc --noEmit
	cd console && npx eslint .
	cd console && npx prettier --check .
	cd console && npx vitest run $(if $(VITEST_ARGS),--passWithNoTests $(VITEST_ARGS))
	cd console && npx vite build
	gitleaks dir --no-banner --redact console/dist

# Thay đổi phá vỡ của hợp đồng so với nhánh main phải có dòng trong breaking-approved.yaml (tools/apicheck gọi
# oasdiff). Thử với tệp mẫu: make oasdiff OASDIFF_BASE=-base=<tệp gốc> OASDIFF_REV=<tệp mới>
OASDIFF_BASE ?= -base-ref=main
OASDIFF_REV ?= openapi/openapi.yaml
OASDIFF_APPROVED ?= openapi/breaking-approved.yaml
oasdiff: ## Chặn thay đổi phá vỡ openapi.yaml chưa được duyệt (so với main; lần đầu main chưa có tệp thì bỏ qua)
	go run ./tools/apicheck $(OASDIFF_BASE) -rev $(OASDIFF_REV) -approved $(OASDIFF_APPROVED)

sqlc-vet: ## sqlc vet (luật sqlc/db-prepare) trên database thử đã migrate; câu mẫu sai phải đỏ (tests/arch)
	go test -race -count=1 -run '^TestSqlcVet$$' ./tests/arch

build: ## Dựng mọi gói, tệp chạy không cgo
	CGO_ENABLED=0 go build -trimpath ./...

# Dòng hai (Task 483): thư mục chỉ có tệp mang nhãn build riêng bị go vet ./... bỏ trắng; vet (biên dịch cả tệp test)
# với đúng nhãn. CHỈ vet, không chạy test: drill làm hỏng thật (docker kill, xóa volume). Thư mục mới loại này phải thêm
# vào đây (tests/deploy TestMakeVet_CompilesTagOnlyDirs tự dò và đòi).
vet: ## go vet mọi gói, cộng tests/drills (nhãn drill) và tests/probe (nhãn probe)
	go vet ./...
	go vet -tags drill,probe ./tests/drills/... ./tests/probe/...

# --allow-serial-runners (Task 481): phiên khác đang giữ khóa $$TMPDIR/golangci-lint.lock thì chờ lượt, không đỏ.
lint: ## golangci-lint theo .golangci.yml
	golangci-lint run ./... --allow-serial-runners

test: ## Mọi test, có -race, với PostgreSQL dev (make db-up trước)
	go test -race -count=1 -timeout 30m ./...

# Một phần của bộ test (các phần chạy song song của .github/workflows/ci.yml): qua make để có đủ biến test như make test
# (CRM_TEST_DATABASE_URL, cổng kho S3…). RACE: gói chạy -race; PLAIN: gói chạy test thường.
# TEST_FLAGS: cờ thêm cho go test (job pr-test đặt qua biến môi trường). make test không nhận biến này: luôn chạy đủ.
test-part: ## Test một phần của bộ test: make test-part RACE="<gói…>" PLAIN="<gói…>" (make db-up trước)
	@rc=0; \
	if [ -n "$(RACE)" ]; then go test -race -count=1 -timeout 30m $(TEST_FLAGS) $(RACE) || rc=1; fi; \
	if [ -n "$(PLAIN)" ]; then go test -count=1 -timeout 30m $(TEST_FLAGS) $(PLAIN) || rc=1; fi; \
	exit $$rc

vuln:
	govulncheck ./...

catalog: ## Sinh lại docs/danh-muc-dung-chung.md
	go run ./tools/catalog

catalog-check: catalog ## Danh mục dùng chung phải khớp mã
	git diff --exit-code -- docs/danh-muc-dung-chung.md

jscpd: ## Chỉ báo đoạn trùng mới so với mốc nền jscpd-baseline.json
	jscpd --config .jscpd.json --similarity --baseline jscpd-baseline.json --fail-on-new-clones=0 .

test-guard: ## Test không bị xóa, tắt, nới mà không ghi lý do (so với main)
	scripts/agent/test-guard.sh main

hook-test: ## Ca kiểm của hook chặn lệnh (scripts/agent/bashguard.py)
	python3 scripts/agent/bashguard_test.py

# ---- Mutation testing vùng rủi ro cao (Task 23; ADR-25). Không nằm trong `ci` (vài giờ trên máy dev); CI chạy bằng tay (Task 493).
# GOFLAGS=-count=1: gremlins đặt hạn mỗi lượt theo thời gian chạy test đo lúc đầu; kết quả test lấy từ cache thì hạn gần 0
# và mọi đột biến thành TIMED OUT (không tính vào hiệu quả, điểm 100% giả).
# Một nguồn danh sách (Task 392): đọc thẳng HIGH_RISK_DIRS của hook trong scripts/agent/lib.sh, không chép lại ở đây.
# Mục là thư mục: đột biến cả gói. Mục là tệp .go (guard.go của internal/httpapi): đột biến gói chứa nó nhưng loại mọi thư
# mục con và mọi tệp .go khác của gói (tính lúc chạy, nên tệp thêm sau này cũng bị loại).
MUTATION_HIGH_RISK := $(shell sed -n 's/^HIGH_RISK_DIRS="\(.*\)"$$/\1/p' scripts/agent/lib.sh)
MUTATION_DIRS := $(filter-out %.go,$(MUTATION_HIGH_RISK))
MUTATION_FILES := $(filter %.go,$(MUTATION_HIGH_RISK))
mutation_exclude = -E '/' $(foreach g,$(filter-out $(1) %_test.go,$(wildcard $(dir $(1))*.go)),-E '^$(subst .,\.,$(notdir $(g)))$$')
MUTATION_OUT ?= .mutation
mutation: ## Đột biến mã vùng cao bằng gremlins (.gremlins.yaml, ngưỡng 80%); JSON trong $(MUTATION_OUT)/; make db-up trước
	@test -n "$(MUTATION_DIRS)" || { echo "không đọc được HIGH_RISK_DIRS trong scripts/agent/lib.sh"; exit 1; }
	@mkdir -p $(MUTATION_OUT)
	rc=0; for d in $(MUTATION_DIRS); do \
		echo "== $$d"; GOFLAGS=-count=1 gremlins unleash --config .gremlins.yaml -o $(MUTATION_OUT)/$$(basename $$d).json ./$$d || rc=1; \
	done; \
	$(foreach f,$(MUTATION_FILES),echo "== $(f)"; \
	GOFLAGS=-count=1 gremlins unleash --config .gremlins.yaml $(call mutation_exclude,$(f)) -o $(MUTATION_OUT)/$(basename $(notdir $(f))).json ./$(patsubst %/,%,$(dir $(f))) || rc=1; ) \
	exit $$rc

# ---- Công cụ cho máy CI (Task 23): đúng phiên bản ghim ở tools/versions.mk.
ci-tools: ## Cài golangci-lint, govulncheck, sqlc, ogen, oasdiff, gitleaks, gremlins, jscpd đã ghim (máy CI; máy dev đã có)
	go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@$(strip $(GOLANGCI_VERSION))
	go install golang.org/x/vuln/cmd/govulncheck@$(strip $(GOVULNCHECK_VERSION))
	go install github.com/sqlc-dev/sqlc/cmd/sqlc@$(strip $(SQLC_VERSION))
	go install github.com/ogen-go/ogen/cmd/ogen@$(strip $(OGEN_VERSION))
	go install github.com/oasdiff/oasdiff@$(strip $(OASDIFF_VERSION))
	go install github.com/zricethezav/gitleaks/v8@$(strip $(GITLEAKS_VERSION))
	go install github.com/go-gremlins/gremlins/cmd/gremlins@$(strip $(GREMLINS_VERSION))
	npm install -g --no-audit --no-fund jscpd@$(strip $(JSCPD_VERSION))

# GITLEAKS_LOG_OPTS giới hạn phần lịch sử gitleaks git quét (cờ --log-opts, vd "BASE..HEAD" ở cổng tĩnh của một lượt,
# Task 498: runner có cả nhánh tạm ci/* của phiên khác); trống: mọi nhánh (nghĩa của make ci).
GITLEAKS_LOG_OPTS ?=
gitleaks: ## Không có bí mật trong lịch sử git (mọi nhánh, hay GITLEAKS_LOG_OPTS) và thư mục làm việc
	gitleaks git --no-banner --redact $(if $(GITLEAKS_LOG_OPTS),--log-opts="$(GITLEAKS_LOG_OPTS)" ).
	gitleaks dir --no-banner --redact .
