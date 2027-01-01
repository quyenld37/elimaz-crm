# Triển khai CRM bằng Kamal trên một máy mới (giai đoạn thử)

Trạng thái: **chờ chủ shop duyệt** (viết 01/01/2027, trên main `7bf5d2797`). Chưa dựng, chưa chạy thử gì.

> **Cho agent làm:** dùng superpowers:executing-plans, làm từng task, đánh dấu ô `- [ ]`. Đọc trước ADR-37, ADR-43
> (`../../docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`) và RUNBOOK mục "Image và compose máy chủ", "Deploy, lùi bản".

**Mục tiêu:** deploy và lùi bản bằng một lệnh, người dùng không thấy gián đoạn, trên một máy chủ mới.

## Phần chủ shop đọc

### Làm gì

- Kamal chỉ lo phần thay đổi mỗi lần deploy: `worker`, `api`, `ingest`, màn hình. Nó bật bản mới, chờ khỏe, chuyển khách
  sang, rồi mới tắt bản cũ.
- Database, kho tệp, Valkey, xử lý ảnh, đường hầm Cloudflare vẫn chạy bằng `docker/compose.prod.yml` sẵn có. Các phần
  này hiếm khi đổi và đã có test.
- GitHub dựng image sẵn sau mỗi lần gộp vào `main`, chạy riêng, **không làm CI chờ thêm**.
- Máy thử cũ giữ nguyên, hỏng thì quay về dùng máy cũ.

### Chưa làm ở giai đoạn này

Máy dự phòng, tự chuyển máy, luật CI bắt migration chạy cùng bản cũ, chuyển web bán hàng sang Kamal. Làm trước khi bán thật.

### Chủ shop cần chốt và chuẩn bị

| # | Việc | Đề xuất | Vì sao |
|---|---|---|---|
| 1 | Thuê máy | Ubuntu 24.04, chip x86, 4 vCPU, 16 GB RAM, NVMe 160 GB, Singapore hoặc Việt Nam | Image dựng cho x86 |
| 2 | Tên miền thử | `crm2`, `hooks2`, `files2` `.elimaz.com.vn` | Không đụng `crm.elimaz.com.vn` đang dùng |
| 3 | Kho ngoài để sao lưu database | Một bucket S3, không thuộc Cloudflare | Bắt buộc: PostgreSQL đã bật đẩy WAL; không có chỗ đẩy thì WAL dồn đầy đĩa |
| 4 | Image để công khai trên GHCR | Có | Repo vốn đã công khai, image không chứa khóa |
| 5 | Dữ liệu trên máy mới | Dữ liệu giả từ `crm seed-staging` | Không chép dữ liệu khách |
| 6 | Cho CI quyền ghi image lên GHCR | Có | Test hiện cấm, ghi rõ "cần chủ shop OK" |

Khóa và mật khẩu chủ shop tự nhập vào tệp trên máy mình, không dán vào chat.

- **Được:** deploy không ngừng; hai phiên không đè nhau vì Kamal có khóa deploy; lùi bằng một lệnh.
- **Mất:** thêm một công cụ phải biết; giai đoạn chuyển tiếp có hai máy chạy song song.
- **Tốn:** tiền một máy và một bucket.
- **Cách khác:** ở lại máy cũ, mỗi lần deploy ngừng 20–53 giây.

### Thế nào là đạt

1. Gọi API liên tục mỗi 0,2 giây trong lúc deploy: 0 lỗi.
2. Gửi webhook tự kiểm liên tục trong lúc deploy: không mất gói nào.
3. Bản mới cố tình hỏng: bản cũ vẫn phục vụ, lệnh deploy báo lỗi.
4. Lùi bản không ngừng, không đụng database.
5. Khởi động lại cả máy: CRM tự lên.
6. Khôi phục được database từ kho ngoài, có bấm giờ.

---

## Phần kỹ thuật

**Kiến trúc:** `cloudflared` → `kamal-proxy:80` (không mở cổng ra máy) → `crm-console` (mọi đường), `api` (`/api`,
`/health`), `ingest` (host `hooks2`). Compose và Kamal chung mạng Docker tên `kamal`. `worker` thêm mạng `crm_imaging`
để tới `imager`. Migration chạy bằng dịch vụ `crm-migrate` của compose, gọi từ hook `pre-deploy`.

**Công cụ:** Kamal 2.13.0 (gem, cần Ruby 3; máy Mac đang có 2.6 nên `brew install ruby`), Docker Engine ≥ 25 (một container
vào nhiều mạng), GHCR, Caddy 2 phục vụ tệp tĩnh.

### Ràng buộc chung

- Không dịch vụ nào mở cổng ra máy. Cổng vào duy nhất là Cloudflare Tunnel.
- `imager` chỉ ở mạng internal `imaging`.
- Chỉ `crm-migrate` giữ chuỗi kết nối chủ bảng `crm_owner`.
- IP máy chủ, khóa, mật khẩu không vào Git (repo công khai). IP đọc từ biến `CRM_HOST`.
- Image bên thứ ba ghim digest; action GitHub ghim mã commit 40 ký tự.
- Tắt êm 30 giây; container ứng dụng chỉ đọc, `cap_drop ALL`, `no-new-privileges`, không root.
- Docker, test database và e2e chạy trên GitHub, không chạy trên máy Mac.
- Vào máy chủ, thuê máy, tạo tài khoản, deploy: mỗi việc một OK riêng của chủ shop.

### Mặc định của Kamal phải đổi (đọc từ mã nguồn 2.13.0)

| Mặc định | Hỏng gì | Đặt |
|---|---|---|
| Cắt `path_prefix` khi chuyển tiếp | `/api/v1/x` tới api thành `/v1/x`, 404 | `strip_path_prefix: false` |
| Đệm request và response | Luồng `/api/v1/stream` không tới trình duyệt | `buffering` cả hai `false` |
| Vai trò có proxy chỉ được 10 giây để tắt | Cắt ngang request đang chạy | `stop_timeout: 30` từng vai trò |
| Vai trò chính là `web`, lên trước | Trái thứ tự worker → api của RUNBOOK | `primary_role: worker` |
| Hook `pre-deploy` chạy cả khi `rollback` | `crm migrate` bản cũ thấy thiếu tệp migration, từ chối, không lùi được | Hook thoát 0 khi `KAMAL_COMMAND=rollback` |
| Proxy mở cổng 80, 443 | Trái luật không mở cổng | `proxy.run.publish: false` |

### Ca dễ hỏng, test hay bước kiểm giữ

1. Hai `ingest` cùng nạp một tệp tạm → không báo lỗi, không mất gói (Task 1).
2. Mở CRM suốt lúc deploy → luồng báo mới tự nối lại, không phải đăng nhập lại (Task 7).
3. Tải ảnh sản phẩm từ trình duyệt → `S3_ENDPOINT` của api phải là địa chỉ công khai (Task 2, 7).
4. Biến có ở compose mà quên ở Kamal → test đỏ (Task 5).
5. Gõ mã commit chưa có image → dừng trước khi đụng máy chủ (Task 5).

### Tệp

| Tệp | Việc |
|---|---|
| `internal/platform/webhooks/spool.go` | Bỏ qua tệp tạm đã được tiến trình khác nạp |
| `docker/compose.prod.yml`, `compose.prod.env.example` | Thêm phần đang thiếu |
| `docker/compose.kamal.yml` (mới) | Lớp gộp: nhường ba vai trò cho Kamal, dùng mạng `kamal` |
| `docker/console/Dockerfile`, `docker/console/Caddyfile` (mới) | Image màn hình |
| `.github/workflows/image.yml` (mới) | Dựng và đẩy image |
| `docker/kamal/crm.yml`, `docker/kamal/console.yml`, `docker/kamal/hooks/pre-deploy` (mới) | Cấu hình Kamal |
| `scripts/ops/len-ban.sh`, `scripts/ops/lui-ban.sh` (mới) | Lệnh deploy, lùi |
| `tests/deploy/kamal_test.go` (mới) | Giữ các luật trên |

---

### Task 1: Hai `ingest` dùng chung thư mục tệp tạm

**Tệp:** sửa `internal/platform/webhooks/spool.go`; test `internal/platform/webhooks/spool_test.go`.

**Hiện tại:** `Drain` liệt kê tệp rồi đọc từng tệp. Tiến trình kia xóa trước thì `readEntry` lỗi, `os.Rename` lỗi theo, cả
lượt dừng. Gói không mất nhưng có cảnh báo giả và các tệp sau phải chờ lượt tới.

- [ ] Viết `TestSpoolDrain_TwoDrainersSameDir`: ghi 50 tệp, hai `Spool` cùng `Dir` gọi `Drain` song song; đòi cả hai trả
  `err == nil`, `webhook_deliveries` đủ 50 dòng, thư mục rỗng, không có tệp `.corrupt`.
- [ ] Đẩy nhánh, xác nhận test đỏ trên CI.
- [ ] Sửa `Drain`: `errors.Is(err, fs.ErrNotExist)` ở bước đọc thì `continue`; ở bước `os.Remove` thì coi như đã xóa.
  `readEntry` phải giữ `%w`. Lỗi khác giữ nguyên hành vi.
- [ ] CI xanh. Commit: `fix(webhook): hai ingest cùng nạp tệp tạm không báo lỗi`.

### Task 2: Bổ sung compose chạy thật

**Tệp:** sửa `docker/compose.prod.yml`, `docker/compose.prod.env.example`; test `tests/deploy/compose_test.go`.

- [ ] Viết test:
  - `TestProdCompose_Valkey`: có `valkey-cache`, `valkey-gate`; image ghim digest; `valkey-gate` có volume ở `/data`; có
    `mem_limit`, healthcheck; `crm-api` có `VALKEY_CACHE_URL`, `VALKEY_GATE_URL`, `CACHE_KEY_SECRET`.
  - `TestProdCompose_BucketBootstrap`: `s3-bootstrap` chạy `bootstrap.sh main`, có `CONSOLE_ORIGINS`, `S3_BUCKET_PREFIX`,
    `WEED_MASTER=seaweedfs:9333`; không gọi `offsite`.
  - `TestProdCompose_APIPublicS3Endpoint`: `S3_ENDPOINT` của `crm-api` lấy từ `S3_PUBLIC_ENDPOINT`; của `crm-worker` là
    `http://seaweedfs:8333`. Lý do: api ký đường dẫn cho trình duyệt PUT thẳng vào kho.
  - `TestProdCompose_FieldKeys`: cả ba vai trò có `FIELD_ENC_KEYS`.
- [ ] Thêm hai dịch vụ Valkey và `s3-bootstrap` theo `docker/compose.dev.yml` (cùng digest, không mở cổng, mật khẩu từ
  biến, log có giới hạn). Healthcheck Valkey đọc mật khẩu từ biến của container, không viết thẳng.
- [ ] Thêm biến còn thiếu. Bắt buộc có giá trị: `FIELD_ENC_KEYS`, `CACHE_KEY_SECRET`, `VALKEY_*`, `S3_PUBLIC_ENDPOINT`. Cho
  phép trống (`${X:-}`): `WEBSITE_ORIGIN`, `SPX_APP_ID`, `SPX_APP_SECRET`, `SPX_BASE_URL`, `INVOICE_FAKE`. Mỗi biến chỉ
  đặt cho vai trò mà `internal/platform/config/config.go` cho đọc.
- [ ] Thêm tên biến kèm giá trị giả vào `compose.prod.env.example`, và dòng tương ứng ở bảng khóa của `docs/REBUILD.md`.
- [ ] CI xanh. Commit: `feat(deploy): compose chạy thật đủ Valkey, bucket và khóa`.

### Task 3: Lớp gộp nhường ứng dụng cho Kamal

**Tệp:** tạo `docker/compose.kamal.yml`; test `tests/deploy/kamal_test.go`.

**Tạo ra cho task sau:** mạng `kamal` (external), mạng `crm_imaging`, volume `crm_spool`, dịch vụ `crm-migrate`.

- [ ] Viết `TestKamalCompose_LeavesAppToKamal`: gộp hai tệp thì `crm-ingest`, `crm-api`, `crm-worker` biến mất; mọi dịch
  vụ khác còn; bật `--profile migrate` thì có `crm-migrate`; mạng `default` tên `kamal` và external; `cloudflared` ở
  `default`; `imager` chỉ ở `imaging`; không dịch vụ nào có `ports`.
- [ ] Viết tệp:

  ```yaml
  services:
    crm-ingest: { profiles: [chay-bang-kamal] }
    crm-api: { profiles: [chay-bang-kamal] }
    crm-worker: { profiles: [chay-bang-kamal] }
    cloudflared: { networks: [default, edge] }
  networks:
    default: { name: kamal, external: true }
  ```

- [ ] CI xanh. Commit: `feat(deploy): compose nhường ba vai trò cho Kamal`.

### Task 4: Image màn hình và workflow đẩy image

**Tệp:** tạo `docker/console/Dockerfile`, `docker/console/Caddyfile`, `.github/workflows/image.yml`; sửa `Dockerfile`,
`.dockerignore`, `docs/phu-thuoc.md` (dòng Caddy, Kamal); test `tests/deploy/kamal_test.go`.

**Tạo ra:** `ghcr.io/quyenld37/crm:<sha>`, `ghcr.io/quyenld37/crm-console:<sha>` (sha đủ 40 ký tự); khi bấm tay với
`ha_tang=true` thêm `crm-postgres`, `crm-imager`, `crm-filesync`.

- [ ] Viết test:
  - `TestKamalImage_ServiceLabel`: `Dockerfile` có `LABEL service=crm`, Dockerfile màn hình có `LABEL service=crm-console`.
    Kamal từ chối image thiếu nhãn này.
  - `TestImageWorkflow_Rules`: chạy khi `push` vào `main` và `workflow_dispatch`; quyền mặc định `contents: read`, chỉ job
    đẩy có `packages: write`; không có `secrets.` (dùng `github.token`); action ghim mã commit; `cancel-in-progress: false`.
- [ ] Image màn hình: stage Node (bản theo `NODE_VERSION` của `ci.yml`) chạy `npm ci`, `npm run build`; stage Caddy ghim
  digest, nghe 8080, không root. `.dockerignore` đang loại `console`, `docker`: cho stage này ngữ cảnh riêng bằng
  `docker/console/Dockerfile.dockerignore`, vẫn loại `.env*`, `node_modules`.
- [ ] `Caddyfile`: gốc `/srv`; không có tệp thì trả `index.html`; header theo RUNBOOK mục "Màn hình nhân viên", tên miền
  ảnh của CSP lấy từ biến `FILES_ORIGIN`; `index.html` gửi `no-cache`, `assets/*` gửi `immutable`; `GET /up` trả 200.
  Thiếu tệp trong `assets/` phải trả 404, không trả `index.html`.
- [ ] Workflow chạy thử image màn hình trước khi đẩy: `/up` 200; `/don-hang` 200 kèm `no-cache`; `/assets/khong-co.js` 404.
  Chạy `gitleaks dir` trên `dist`.
- [ ] Bỏ qua lượt chỉ đổi `docs/**`, `**/*.md` bằng `paths-ignore`.
- [ ] Gộp xong, mở trang Packages kiểm hai image có nhãn đúng commit, ghi lại thời gian dựng thật vào plan này.
- [ ] Commit: `feat(deploy): dựng và đẩy image lên GHCR`.

### Task 5: Cấu hình Kamal và hai lệnh

**Tệp:** tạo `docker/kamal/crm.yml`, `docker/kamal/console.yml`, `docker/kamal/hooks/pre-deploy`, `scripts/ops/len-ban.sh`,
`scripts/ops/lui-ban.sh`; test `tests/deploy/kamal_test.go`.

- [ ] Viết test (thay `<%= … %>` bằng giá trị giả rồi đọc YAML):
  - `TestKamalConfig_ProxyRules`: đủ sáu dòng của bảng "Mặc định của Kamal phải đổi"; `publish: false` có ở cả hai tệp.
  - `TestKamalConfig_Hardening`: mỗi vai trò có `read-only`, `tmpfs /tmp`, `cap-drop ALL`, `no-new-privileges`, trần bộ
    nhớ bằng compose, `GOMEMLIMIT` 90%.
  - `TestKamalConfig_EnvMatchesCompose`: tập tên biến (`clear` cộng `secret`) của từng vai trò bằng đúng tập của dịch vụ
    cùng tên trong compose; không vai trò nào có `DATABASE_OWNER_URL`.
  - `TestKamalConfig_NoHostInRepo`: không có địa chỉ IP trong `docker/kamal/`.
  - `TestKamalHook_SkipsRollback`: `KAMAL_COMMAND=rollback` thì hook thoát 0 và không gọi `ssh` (đặt `ssh` giả trong `PATH`);
    `deploy` thì gọi đúng một lần; `ssh` lỗi thì hook lỗi.
  - `TestLenBan_MissingImage`: image chưa có thì thoát khác 0 và không gọi `kamal`.
- [ ] `crm.yml`, phần quyết định (biến môi trường chép theo compose):

  ```yaml
  service: crm
  image: quyenld37/crm
  minimum_version: 2.13.0
  primary_role: worker
  retain_containers: 3
  deploy_timeout: 60
  drain_timeout: 20
  hooks_path: docker/kamal/hooks
  secrets_path: <%= ENV.fetch("CRM_KAMAL_SECRETS") %>
  registry: { server: ghcr.io, username: quyenld37, password: [KAMAL_REGISTRY_PASSWORD] }
  builder: { arch: amd64 }
  logging: { driver: local, options: { max-size: 20m, max-file: "5" } }
  proxy:
    run: { publish: false }
  servers:
    worker:
      hosts: [<%= ENV.fetch("CRM_HOST") %>]
      proxy: false
      stop_timeout: 30
      options: { network: crm_imaging }
    api:
      hosts: [<%= ENV.fetch("CRM_HOST") %>]
      stop_timeout: 30
      proxy:
        host: <%= ENV.fetch("CRM_DOMAIN") %>
        app_port: 4190
        path_prefixes: [/api, /health]
        strip_path_prefix: false
        response_timeout: 60
        buffering: { requests: false, responses: false }
        healthcheck: { path: /health/ready, interval: 1, timeout: 3 }
    ingest:
      hosts: [<%= ENV.fetch("CRM_HOST") %>]
      stop_timeout: 30
      options: { volume: "crm_spool:/var/spool/crm" }
      proxy:
        host: <%= ENV.fetch("HOOKS_DOMAIN") %>
        app_port: 4191
        path_prefixes: [/hooks, /health]
        strip_path_prefix: false
        buffering: { requests: false, responses: false }
        healthcheck: { path: /health/ready, interval: 1, timeout: 3 }
  ```

  `network` trong `options` được Kamal nối thêm sau `--network kamal`. `/health/deep` vẫn cần `HEALTH_TOKEN`.
- [ ] `console.yml`: `service: crm-console`, một vai trò `web`, cùng host với api, không `path_prefix`, `app_port: 8080`,
  healthcheck `/up`, biến `FILES_ORIGIN`; cũng phải có `proxy.run.publish: false`
  (lệnh deploy màn hình có thể tự bật lại proxy); không dùng hook migrate (`hooks_path` trỏ thư mục rỗng `docker/kamal/hooks-console`).
- [ ] `pre-deploy`: qua một kết nối `ssh` tới `$KAMAL_HOSTS`: `pg_dump -Fc` vào `/srv/crm/sao-luu/` (quyền 600, giữ 5 bản),
  rồi `CRM_IMAGE=ghcr.io/quyenld37/crm:$KAMAL_VERSION docker compose … run --rm crm-migrate`. Lỗi ở bước nào thì thoát
  khác 0; lúc này bản cũ vẫn đang phục vụ.
- [ ] `len-ban.sh <sha> [het|may-chu|man-hinh]`, mặc định `het`: kiểm sha đủ 40 ký tự, kiểm image có trên GHCR
  (`docker buildx imagetools inspect`), rồi `kamal deploy -P --version=<sha> -c …`, máy chủ trước, màn hình sau.
- [ ] `lui-ban.sh <sha> [het|may-chu|man-hinh]`: `kamal rollback <sha> -c …`, màn hình trước, máy chủ sau. In rõ: database
  không lùi.
- [ ] Trên máy Mac, không nối máy chủ: `kamal config -c docker/kamal/crm.yml --version=<sha>` đọc được với biến giả.
- [ ] CI xanh. Commit: `feat(deploy): cấu hình Kamal, lệnh lên bản và lùi bản`.

Task 1 tới 5 chạm vùng rủi ro và tệp deploy: chạy agent `reviewer` một lần trên cả nhánh trước khi mở pull request.

### Task 6: Dựng máy (mỗi bước cần OK riêng của chủ shop)

- [ ] Chủ shop thuê máy, thêm khóa SSH, tạo bucket kho ngoài, tạo Cloudflare Tunnel, tạo token GHCR chỉ đọc.
- [ ] Máy: cập nhật tự động bản vá, NTP, Docker ≥ 25, tường lửa chặn mọi cổng vào trừ SSH; SSH chỉ nhận khóa.
- [ ] Tạo `/srv/crm`: hai tệp compose, thư mục `docker/valkey` và `docker/seaweedfs/bootstrap.sh`, `crm.env` quyền 600 do
  chủ shop nhập khóa. `CRM_ENV=staging`, `STAFF_AUTH=password`,
  `COMPOSE_FILE=compose.prod.yml:compose.prod.no-filesync.yml:compose.kamal.yml`.
  Tệp bí mật cho Kamal nằm ở `~/.config/elimaz-crm/` trên máy Mac, quyền 600.
- [ ] `docker network create kamal`, bật `postgres`, tạo role theo RUNBOOK "Dựng PostgreSQL lần đầu", rồi bật phần còn lại.
- [ ] Tunnel: `crm2` và `hooks2` → `http://kamal-proxy:80`; `files2` → `http://seaweedfs:8333`. Tệp danh tính SeaweedFS có
  khối `anonymous` chỉ `Read:crm-public`.
- [ ] `kamal server bootstrap`, `len-ban.sh <sha>`. Nạp dữ liệu giả bằng `crm seed-staging` qua `crm-migrate`, đặt mật khẩu
  bằng `crm identity set-password`.
- [ ] Cài cron sao lưu theo RUNBOOK. Cài Beszel và bộ kiểm từ ngoài gọi `/health/deep` mỗi phút, báo Telegram.

### Task 7: Diễn tập và nghiệm thu

Ghi số đo thật vào bảng ở cuối mục này.

- [ ] **Deploy không ngừng:** vòng `curl` mỗi 0,2 giây tới `/health/ready` và `/`, cộng webhook selftest mỗi giây, suốt
  `len-ban.sh`. Đạt: 0 mã khác 2xx; số gói gửi bằng số dòng nhận.
- [ ] **Người dùng thật:** mở CRM trong Chrome suốt lần deploy: không bị đăng xuất, luồng báo mới tự nối lại, tải được ảnh
  sản phẩm và ảnh hiện ra.
- [ ] **Bản hỏng:** tạo image thử trên nhánh riêng có `/health/ready` luôn 503. Đạt: lệnh lỗi sau tối đa 60 giây, bản cũ
  vẫn phục vụ. Biết trước: `worker` lên trước nên bản mới của `worker` có thể đã chạy; lùi lại bằng `lui-ban.sh`.
- [ ] **Lùi bản:** qua một bản có migration mới. Đạt: 0 lỗi, database giữ nguyên.
- [ ] **Hai phiên cùng deploy:** lệnh thứ hai bị khóa của Kamal chặn.
- [ ] **Khởi động lại máy:** đo tới khi `/health/deep` 200.
- [ ] **Khôi phục:** chạy `base-backup.sh` rồi `weekly-verify.sh` trong container `postgres`: tải bản sao lưu từ kho ngoài thật
  vào cụm tạm, so số dòng; bấm giờ. Không dùng `restore-drill.sh`: script đó dùng kho giả trên máy dev.
- [ ] **Kết nối database:** đo đỉnh lúc hai bản chồng nhau. Tính trước: 36 × 2 = 72, trần 100. Cảnh báo `pg-connections`
  có kêu nhầm thì ghi lại, chưa sửa ngưỡng.

| Bài | Ngày | Kết quả | Số đo |
|---|---|---|---|
| (chưa chạy) | | | |

### Task 8: Tài liệu

- [ ] `docs/adr/0057-kamal.md`: chọn Kamal, vì sao không Coolify (không cuốn chiếu cho Compose), không Kubernetes, khi nào
  xem lại.
- [ ] RUNBOOK "Deploy, lùi bản": hai lệnh thật kèm kết quả đã chạy, cách gỡ khóa deploy treo (`kamal lock release`), việc
  phải làm khi migration không chạy được cùng bản cũ (chọn giờ vắng, báo trước).
- [ ] `docs/REBUILD.md`: thay bước 5 bằng `len-ban.sh`.

### Đường lui

- Trước Task 6: chỉ là mã trong repo, máy thử cũ không đổi.
- Sau Task 6: tắt máy mới, xóa ba tên miền thử. Máy cũ vẫn chạy bằng cách cũ.

### Chưa kiểm được lúc viết

- Cấu hình Kamal mới đối chiếu với mã nguồn 2.13.0, chưa chạy. Chỗ đáng ngờ nhất: `worker` vào hai mạng và hai `service`
  chung một host qua proxy. Hỏng thì dừng ở Task 6, báo chủ shop.
- Thời gian CI dựng image, thời gian một lần deploy, giá máy.

### Trước khi bán thật

Thêm máy dự phòng, bật filesync, test migration chạy cùng bản cũ, chuyển web bán hàng sang cùng cách. Viết plan riêng.
