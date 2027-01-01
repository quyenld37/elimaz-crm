# Triển khai CRM bằng Kamal trên một máy mới (giai đoạn thử)

Trạng thái: **chủ shop duyệt 01/01/2027, cho làm Task 1–7**. Task 8–10 (thuê máy, tạo tài khoản, vào máy chủ) chờ OK riêng.
Đã chốt 01/01/2027: **gộp vào `main`, CI xanh thì tự lên máy thử mới** ("Chốt tự đẩy lên").

> **Cho agent làm:** dùng superpowers:executing-plans, làm từng task, đánh dấu ô `- [ ]`. Đọc trước ADR-37, ADR-43
> (`../../docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`) và RUNBOOK mục "Image và compose máy chủ", "Deploy, lùi bản".

**Mục tiêu:** gộp vào `main` là bản mới tự lên máy chủ mới, người dùng không thấy gián đoạn; lùi bản bằng một nút hay một lệnh.

## Phần chủ shop đọc

### Làm gì

- Kamal chỉ lo phần thay đổi mỗi lần deploy: `worker`, `api`, `ingest`, màn hình. Nó bật bản mới, chờ khỏe, chuyển khách
  sang, rồi mới tắt bản cũ.
- Database, kho tệp, Valkey, xử lý ảnh, đường hầm Cloudflare vẫn chạy bằng `docker/compose.prod.yml` sẵn có. Các phần
  này hiếm khi đổi và đã có test.
- Gộp vào `main` → CI trên `main` xanh → GitHub dựng image → Kamal lên bản → Telegram báo kết quả. CI không phải chờ thêm.
- Chỉ đổi màn hình thì chỉ màn hình lên bản. Chỉ đổi tài liệu thì không lên bản.
- Có công tắc tạm dừng tự lên bản, và nút lên hay lùi một bản bất kỳ trên GitHub (bấm được từ điện thoại).
- Máy Mac chỉ là đường dự phòng khi GitHub hỏng.
- Máy thử cũ giữ nguyên, hỏng thì quay về dùng máy cũ.

### Chưa làm ở giai đoạn này

Máy dự phòng, tự chuyển máy, nút duyệt trước khi lên bản, chuyển web bán hàng sang Kamal. Làm trước khi bán thật.

### Khi nào không tự lên, chỉ báo Telegram

| Tình huống | Vì sao |
|---|---|
| Lượt CI gần nhất của phần máy chủ hay màn hình còn đỏ | Lượt sau chỉ đổi màn hình vẫn xanh dù phần máy chủ đang hỏng; 31/12 đã có lượt đỏ `0a78e89cd` ngay trước lượt xanh `7c69250a6` |
| Bản sắp lên cũ hơn bản đang chạy | CI của bản cũ xong sau bản mới |
| Migration ghi rõ không chạy được cùng bản cũ | Phải chọn giờ rồi bấm tay |
| Công tắc đang tắt | Vừa lùi bản, chờ sửa |

Đổi database, Valkey, kho tệp (`docker/compose*.yml`) thì mã vẫn lên, kèm tin nhắc phần hạ tầng cần làm tay.

### Chủ shop cần chốt và chuẩn bị

| # | Việc | Đề xuất | Vì sao |
|---|---|---|---|
| 1 | Thuê máy | Ubuntu 24.04, chip x86, 4 vCPU, 16 GB RAM, NVMe 160 GB, Singapore hoặc Việt Nam | Image dựng cho x86 |
| 2 | Tên miền thử | `crm2`, `hooks2`, `files2` `.elimaz.com.vn` | Không đụng `crm.elimaz.com.vn` đang dùng |
| 3 | Kho ngoài để sao lưu database | Một bucket S3, không thuộc Cloudflare | Bắt buộc: PostgreSQL đã bật đẩy WAL; không có chỗ đẩy thì WAL dồn đầy đĩa |
| 4 | Image để công khai trên GHCR | Có | Repo vốn đã công khai, image không chứa khóa |
| 5 | Dữ liệu trên máy mới | Dữ liệu giả từ `crm seed-staging` | Không chép dữ liệu khách |
| 6 | Cho CI quyền ghi image lên GHCR | Có | Test hiện cấm, ghi rõ "cần chủ shop OK" |
| 7 | Cất khóa SSH và khóa của CRM trong GitHub | Có, trong environment `may-thu`, chỉ nhánh `main` đọc được | Cần để GitHub tự lên bản |

Khóa và mật khẩu chủ shop tự nhập trên trang GitHub, không dán vào chat.

- **Được:** gộp là lên, không ngừng; các phiên không phải xếp lượt deploy; lùi bằng một nút.
- **Mất:** không còn bước duyệt cuối, bản chạy được nhưng tính sai vẫn lên. Ai đưa được mã vào `main` thì mã đó đọc được khóa
  của máy thử; vì vậy máy thử chỉ dùng khóa thử và dữ liệu giả.
- **Tốn:** tiền một máy và một bucket.
- **Cách khác:** ở lại máy cũ, mỗi lần deploy ngừng 20–53 giây.

### Thế nào là đạt

1. Gọi API liên tục mỗi 0,2 giây trong lúc deploy: 0 lỗi.
2. Gửi webhook tự kiểm liên tục trong lúc deploy: không mất gói nào.
3. Bản mới cố tình hỏng: bản cũ vẫn phục vụ, lệnh deploy báo lỗi.
4. Lùi bản không ngừng, không đụng database.
5. Khởi động lại cả máy: CRM tự lên.
6. Khôi phục được database từ kho ngoài, có bấm giờ.
7. Gộp một pull request nhỏ: bản mới tự lên, Telegram báo, không ai ra lệnh.

---

## Phần kỹ thuật

**Kiến trúc:** `cloudflared` → `kamal-proxy:80` (không mở cổng ra máy) → `crm-console` (mọi đường), `api` (`/api`,
`/health`), `ingest` (host `hooks2`). Mạng Docker `kamal` là nơi lưu lượng internet vào; kho dữ liệu ở mạng
riêng `crm_default`, ba vai trò nối vào cả hai. `worker` thêm `crm_imaging` để tới `imager`. Trình duyệt tải ảnh qua
`s3-cong-khai`, chỉ chuyển cổng S3. Migration chạy bằng dịch vụ `crm-migrate` của compose, gọi từ hook `pre-deploy`.

**Công cụ:** Kamal 2.13.0 (gem, cần Ruby 3: trên GitHub cài bằng action ghim mã, trên Mac `brew install ruby`), Docker Engine ≥ 25 (một container
vào nhiều mạng), GHCR, Caddy 2 phục vụ tệp tĩnh.

### Ràng buộc chung

- Không dịch vụ nào mở cổng ra máy. Cổng vào duy nhất là Cloudflare Tunnel.
- `imager` chỉ ở mạng internal `imaging`.
- Chỉ `crm-migrate` giữ chuỗi kết nối chủ bảng `crm_owner`.
- IP máy chủ, khóa, mật khẩu không vào Git (repo công khai). IP đọc từ biến `CRM_HOST`.
- Image bên thứ ba ghim digest; action GitHub ghim mã commit 40 ký tự.
- Tắt êm 30 giây; container ứng dụng chỉ đọc, `cap_drop ALL`, `no-new-privileges`, không root.
- Docker, test database và e2e chạy trên GitHub, không chạy trên máy Mac.
- Thuê máy, tạo tài khoản, vào máy chủ bằng tay: mỗi việc một OK riêng của chủ shop. Tự lên bản chỉ áp dụng cho máy thử mới;
  máy thử cũ vẫn phải hỏi.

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
2. Mở CRM suốt lúc deploy → luồng báo mới tự nối lại, không phải đăng nhập lại (Task 9).
3. Tải ảnh sản phẩm từ trình duyệt → `S3_ENDPOINT` của api phải là địa chỉ công khai (Task 2, 9).
4. Biến có ở compose mà quên ở Kamal → test đỏ (Task 5).
5. Gõ mã commit chưa có image → dừng trước khi đụng máy chủ (Task 5).
6. Phần máy chủ đang đỏ mà lượt màn hình sau đó xanh → không lên bản (Task 6).

### Tệp

| Tệp | Việc |
|---|---|
| `internal/platform/webhooks/spool.go` | Bỏ qua tệp tạm đã được tiến trình khác nạp |
| `docker/compose.prod.yml`, `compose.prod.env.example` | Thêm phần đang thiếu |
| `docker/compose.kamal.yml` (mới) | Lớp gộp: nhường ba vai trò cho Kamal, dùng mạng `kamal` |
| `docker/console/Dockerfile`, `docker/console/Caddyfile` (mới) | Image màn hình |
| `.github/workflows/len-ban.yml` (mới) | Kiểm điều kiện, dựng image, lên bản, báo Telegram |
| `scripts/ops/xet-len-ban.sh` (mới) | Quyết định có lên hay không, lên phần nào |
| `.github/workflows/ci.yml` | Thêm job thử mã cũ với migration mới |
| `docker/kamal/crm.yml`, `docker/kamal/console.yml`, `docker/kamal/hooks/pre-deploy` (mới) | Cấu hình Kamal |
| `scripts/ops/len-ban.sh`, `scripts/ops/lui-ban.sh` (mới) | Lệnh deploy, lùi |
| `tests/deploy/kamal_test.go` (mới) | Giữ các luật trên |

---

### Task 1: Hai `ingest` dùng chung thư mục tệp tạm

**Tệp:** sửa `internal/platform/webhooks/spool.go`; test `internal/platform/webhooks/spool_test.go`.

**Hiện tại:** `Drain` liệt kê tệp rồi đọc từng tệp. Tiến trình kia xóa trước thì `readEntry` lỗi, `os.Rename` lỗi theo, cả
lượt dừng. Gói không mất nhưng có cảnh báo giả và các tệp sau phải chờ lượt tới.

- [x] Viết `TestSpoolDrain_TwoDrainersSameDir`: ghi 50 tệp, hai `Spool` cùng `Dir` gọi `Drain` song song; đòi cả hai trả
  `err == nil`, `webhook_deliveries` đủ 50 dòng, thư mục rỗng, không có tệp `.corrupt`.
- [ ] Đẩy nhánh, xác nhận test đỏ trên CI.
- [x] Sửa `Drain`: `errors.Is(err, fs.ErrNotExist)` ở bước đọc thì `continue`; ở bước `os.Remove` thì coi như đã xóa.
  `readEntry` phải giữ `%w`. Lỗi khác giữ nguyên hành vi.
- [ ] CI xanh. Commit: `fix(webhook): hai ingest cùng nạp tệp tạm không báo lỗi`.

### Task 2: Bổ sung compose chạy thật

**Tệp:** sửa `docker/compose.prod.yml`, `docker/compose.prod.env.example`; test `tests/deploy/compose_test.go`.

- [x] Viết test:
  - `TestProdCompose_Valkey`: có `valkey-cache`, `valkey-gate`; image ghim digest; `valkey-gate` có volume ở `/data`; có
    `mem_limit`, healthcheck; `crm-api` có `VALKEY_CACHE_URL`, `VALKEY_GATE_URL`, `CACHE_KEY_SECRET`.
  - `TestProdCompose_BucketBootstrap`: `s3-bootstrap` chạy `bootstrap.sh main`, có `CONSOLE_ORIGINS`, `S3_BUCKET_PREFIX`,
    `WEED_MASTER=seaweedfs:9333`; không gọi `offsite`.
  - `TestProdCompose_APIPublicS3Endpoint`: `S3_ENDPOINT` của `crm-api` lấy từ `S3_PUBLIC_ENDPOINT`; của `crm-worker` là
    `http://seaweedfs:8333`. Lý do: api ký đường dẫn cho trình duyệt PUT thẳng vào kho.
  - `TestProdCompose_FieldKeys`: cả ba vai trò có `FIELD_ENC_KEYS`.
- [x] Thêm hai dịch vụ Valkey và `s3-bootstrap` theo `docker/compose.dev.yml` (cùng digest, không mở cổng, mật khẩu từ
  biến, log có giới hạn). Healthcheck Valkey đọc mật khẩu từ biến của container, không viết thẳng.
- [x] Thêm biến còn thiếu. Bắt buộc có giá trị: `FIELD_ENC_KEYS`, `CACHE_KEY_SECRET`, `VALKEY_*`, `S3_PUBLIC_ENDPOINT`. Cho
  phép trống (`${X:-}`): `WEBSITE_ORIGIN`, `SPX_APP_ID`, `SPX_APP_SECRET`, `SPX_BASE_URL`, `INVOICE_FAKE`. Mỗi biến chỉ
  đặt cho vai trò mà `internal/platform/config/config.go` cho đọc.
- [x] Thêm tên biến kèm giá trị giả vào `compose.prod.env.example`, và dòng tương ứng ở bảng khóa của `docs/REBUILD.md`.
- [ ] CI xanh. Commit: `feat(deploy): compose chạy thật đủ Valkey, bucket và khóa`.

### Task 3: Lớp gộp nhường ứng dụng cho Kamal

**Tệp:** tạo `docker/compose.kamal.yml`; test `tests/deploy/kamal_test.go`.

**Tạo ra cho task sau:** mạng `kamal` (external), `crm_default`, `crm_imaging`, volume `crm_spool`, dịch vụ `crm-migrate`.

- [x] Viết `TestKamalCompose_LeavesAppToKamal`: gộp hai tệp thì `crm-ingest`, `crm-api`, `crm-worker` biến mất; mọi dịch
  vụ khác còn; bật `--profile migrate` thì có `crm-migrate`; `cloudflared` chỉ ở `kamal`, không chung mạng với
  kho dữ liệu (`TestKamalCompose_IngressApartFromData`); `imager` chỉ ở `imaging`; không dịch vụ nào có `ports`.
- [x] Viết tệp:

  ```yaml
  services:
    crm-ingest: { profiles: [chay-bang-kamal] }
    crm-api: { profiles: [chay-bang-kamal] }
    crm-worker: { profiles: [chay-bang-kamal] }
    cloudflared: { networks: !override [kamal] }
    s3-cong-khai: { networks: [default, kamal] }   # socat, chỉ cổng 8333 của seaweedfs
  networks:
    kamal: { name: kamal, external: true }
  ```

- [ ] CI xanh. Commit: `feat(deploy): compose nhường ba vai trò cho Kamal`.

### Task 4: Image màn hình và nhãn image

**Tệp:** tạo `docker/console/Dockerfile`, `docker/console/Caddyfile`, sửa `Dockerfile`,
`.dockerignore`, `docs/phu-thuoc.md` (dòng Caddy, Kamal); test `tests/deploy/kamal_test.go`.

- [x] Viết test:
  - `TestKamalImage_ServiceLabel`: `Dockerfile` có `LABEL service=crm`, Dockerfile màn hình có `LABEL service=crm-console`.
    Kamal từ chối image thiếu nhãn này.
- [x] Image màn hình: stage Node (bản theo `NODE_VERSION` của `ci.yml`) chạy `npm ci`, `npm run build`; stage Caddy ghim
  digest, nghe 8080, không root. `.dockerignore` đang loại `console`, `docker`: cho stage này ngữ cảnh riêng bằng
  `docker/console/Dockerfile.dockerignore`, vẫn loại `.env*`, `node_modules`.
- [x] `Caddyfile`: gốc `/srv`; không có tệp thì trả `index.html`; header theo RUNBOOK mục "Màn hình nhân viên", tên miền
  ảnh của CSP lấy từ biến `FILES_ORIGIN`; `index.html` gửi `no-cache`, `assets/*` gửi `immutable`; `GET /up` trả 200.
  Thiếu tệp trong `assets/` phải trả 404, không trả `index.html`.
- [x] `scripts/ops/image-check-console.sh`: chạy image rồi đòi `/up` 200; `/don-hang` 200 kèm `no-cache`;
  `/assets/khong-co.js` 404; `gitleaks dir` trên `dist` sạch.
- [ ] CI xanh. Commit: `feat(deploy): image màn hình chạy riêng`.

### Task 5: Cấu hình Kamal và hai lệnh

**Tệp:** tạo `docker/kamal/crm.yml`, `docker/kamal/console.yml`, `docker/kamal/hooks/pre-deploy`, `scripts/ops/len-ban.sh`,
`scripts/ops/lui-ban.sh`; test `tests/deploy/kamal_test.go`.

- [x] Viết test (thay `<%= … %>` bằng giá trị giả rồi đọc YAML):
  - `TestKamalConfig_ProxyRules`: đủ sáu dòng của bảng "Mặc định của Kamal phải đổi"; `publish: false` có ở cả hai tệp.
  - `TestKamalConfig_Hardening`: mỗi vai trò có `read-only`, `tmpfs /tmp`, `cap-drop ALL`, `no-new-privileges`, trần bộ
    nhớ bằng compose, `GOMEMLIMIT` 90%.
  - `TestKamalConfig_EnvMatchesCompose`: tập tên biến (`clear` cộng `secret`) của từng vai trò bằng đúng tập của dịch vụ
    cùng tên trong compose; không vai trò nào có `DATABASE_OWNER_URL`.
  - `TestKamalConfig_NoHostInRepo`: không có địa chỉ IP trong `docker/kamal/`.
  - `TestKamalHook_SkipsRollback`: `KAMAL_COMMAND=rollback` thì hook thoát 0 và không gọi `ssh` (đặt `ssh` giả trong `PATH`);
    `deploy` thì gọi đúng một lần; `ssh` lỗi thì hook lỗi.
  - `TestLenBan_MissingImage`: image chưa có thì thoát khác 0 và không gọi `kamal`.
- [x] `crm.yml`, phần quyết định (biến môi trường chép theo compose):

  ```yaml
  service: crm
  image: quyenld37/crm
  minimum_version: 2.13.0
  primary_role: worker
  retain_containers: 9 # 3 bản × 3 vai trò, Kamal đếm chung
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
      options: { network: [crm_default, crm_imaging] }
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
- [x] `console.yml`: `service: crm-console`, một vai trò `web`, cùng host với api, không `path_prefix`, `app_port: 8080`,
  healthcheck `/up`, biến `FILES_ORIGIN`; cũng phải có `proxy.run.publish: false`
  (lệnh deploy màn hình có thể tự bật lại proxy); không dùng hook migrate (`hooks_path` trỏ thư mục rỗng `docker/kamal/hooks-console`).
- [x] `pre-deploy`: qua một kết nối `ssh` tới `$KAMAL_HOSTS`: `pg_dump -Fc` vào `/srv/crm/sao-luu/` (quyền 600, giữ 5 bản),
  rồi `CRM_IMAGE=ghcr.io/quyenld37/crm:$KAMAL_VERSION docker compose … run --rm crm-migrate`. Lỗi ở bước nào thì thoát
  khác 0; lúc này bản cũ vẫn đang phục vụ.
- [x] `len-ban.sh <sha> [het|may-chu|man-hinh]`, mặc định `het`: kiểm sha đủ 40 ký tự, kiểm image có trên GHCR
  (`docker buildx imagetools inspect`), rồi `kamal deploy -P --version=<sha> -c …`, máy chủ trước, màn hình sau.
- [x] `lui-ban.sh <sha> [het|may-chu|man-hinh]`: `kamal rollback <sha> -c …`, màn hình trước, máy chủ sau. In rõ: database
  không lùi. Cả hai lệnh dùng được từ GitHub và từ Mac.
- [x] Trên máy Mac, không nối máy chủ: `kamal config -c docker/kamal/crm.yml --version=<sha>` đọc được với biến giả.
- [ ] CI xanh. Commit: `feat(deploy): cấu hình Kamal, lệnh lên bản và lùi bản`.

### Task 6: Tự lên bản sau khi gộp

**Tệp:** tạo `.github/workflows/len-ban.yml`, `scripts/ops/xet-len-ban.sh`; test `tests/deploy/len_ban_test.go`.

**Dùng:** `len-ban.sh`, `lui-ban.sh` (Task 5), `image-check-console.sh` (Task 4).
**Tạo ra:** `ghcr.io/quyenld37/crm:<sha>`, `crm-console:<sha>` (sha 40 ký tự); bấm tay với `viec=ha-tang` thì dựng
`crm-postgres`, `crm-imager`.

- [x] Viết test cho `xet-len-ban.sh <sha> <bản máy chủ đang chạy> <bản màn hình đang chạy>`, dùng repo git tạm và `gh` giả trong
  `PATH`. Script in `may_chu=true|false`, `man_hinh=true|false`, `ly_do=…`:

  | Test | Dựng | Đòi |
  |---|---|---|
  | `TestXet_DocsOnly` | chỉ đổi `docs/`, `.md` | cả hai `false` |
  | `TestXet_ConsoleOnly` | chỉ đổi `console/` | chỉ `man_hinh=true` |
  | `TestXet_BackendRedThenConsoleGreen` | commit máy chủ có CI đỏ, commit màn hình sau xanh | cả hai `false`, `ly_do` nêu commit đỏ |
  | `TestXet_BackendRedThenFixed` | commit đỏ, rồi commit máy chủ xanh | `may_chu=true` |
  | `TestXet_OlderThanRunning` | sha là tổ tiên của bản đang chạy | cả hai `false` |
  | `TestXet_MigrationNeedsHand` | migration mới có dòng `-- len-tay:` | cả hai `false` |
  | `TestXet_InfraChanged` | đổi `docker/compose.prod.yml` kèm mã | `may_chu=true`, có `nhac_ha_tang=true` |
  | `TestXet_UnknownRunning` | không đọc được bản đang chạy | thoát khác 0 |

- [x] Viết `xet-len-ban.sh`. Luật CI: trong các commit theo nhánh chính từ bản đang chạy tới `sha`, lấy commit **gần nhất** mà
  lượt CI có chạy nhóm máy chủ (`pr-test` không bị bỏ qua); lượt đó phải xanh. Làm tương tự với `pr-console`. Lượt của
  chính `sha` cũng phải xanh. Lượt bấm tay `toan-bo` xanh trên `sha` thay được cho nhóm máy chủ.
- [x] Viết `TestLenBanWorkflow_Rules`: chạy khi `workflow_run` của `ci` xong trên `main` và khi bấm tay (`viec`: `len`, `lui`,
  `ha-tang`; `sha`); chỉ nhận lượt `push` thành công; `secrets.` chỉ có ở job mang `environment: may-thu`; job dựng image
  không đọc secret; chỉ job dựng có `packages: write`; action ghim mã commit; nhóm `concurrency` chung một tên,
  `cancel-in-progress: false`; lượt tự động chỉ chạy khi biến repo `TU_DONG_LEN` bằng `bat`.
- [x] Viết workflow, các job nối tiếp: `xet` (đọc bản đang chạy bằng `kamal app version -q`, gọi `xet-len-ban.sh`) → `dung`
  (`make image-check` với nhãn `ghcr.io/quyenld37/crm:<sha>`, image màn hình và `image-check-console.sh`, rồi đẩy; bỏ qua phần không đổi) →
  `len` (gọi `len-ban.sh`, rồi đòi `/health/deep` 200 trong 3 phút) → `bao` (Telegram, chạy cả khi job trước lỗi).
  - `xet` cũng cần SSH nên cũng mang `environment: may-thu`.
  - Đăng nhập GHCR bằng `github.token`, không cần tạo token riêng.
  - `len-ban.sh` lỗi giữa chừng: tự chạy `lui-ban.sh` về bản máy chủ cũ, vì `worker` lên trước nên có thể đã là bản mới. Lùi
    cũng lỗi thì báo Telegram kênh gấp.
  - `/health/deep` hỏng: chỉ báo, không tự lùi, vì hàng đợi trễ cũng làm nó đỏ.
  - Tin Telegram: bản nào, phần nào, thành công hay lý do dừng, đường dẫn lượt chạy. Không có dữ liệu khách.
  - Lùi bằng nút thì tin báo nhắc tắt `TU_DONG_LEN`, nếu không lần gộp sau sẽ đưa lỗi lên lại.
- [x] `TestCI_TriggersAndLeastPermission`, `TestCI_NoSecrets` chỉ giữ luật cho `ci.yml`: không nới. Sửa câu chú thích "cần OK
  riêng của chủ shop" ở đầu `ci.yml`, ghi ngày chốt.
- [x] Gộp khi `TU_DONG_LEN` chưa đặt: workflow nằm yên, không lên đâu cả.
- [ ] CI xanh. Commit: `feat(deploy): tự lên bản sau khi gộp`.

### Task 7: CI thử mã cũ với migration mới

Lý do làm ngay thay vì để sau: migration chạy lúc bản cũ còn phục vụ, mà không ai xem trước khi lên.

**Tệp:** sửa `.github/workflows/ci.yml`; test `tests/deploy/ci_test.go`.

- [x] Viết `TestCI_OldCodeOnNewSchema`: có job `pr-migration-cu`, chạy khi phần đổi có `migrations/*.sql`, nằm trong `needs` của
  `pr-xong`.
- [x] `pr-changes` thêm output `migration`. Job lấy mã của nhánh gốc, chép đè `migrations/` của pull request, chạy
  `go test ./internal/{modules,platform,httpapi}/...` chia phần như `pr-test`, song song với nó.
- [x] Migration có dòng `-- len-tay: <lý do>` ở đầu thì job bỏ qua, và `xet-len-ban.sh` không tự lên. Không có dòng này mà mã
  cũ hỏng thì job đỏ.
- [x] Chạy thử trên hai migration thật: `0854` (đã ghi là không chạy được cùng bản cũ) phải đỏ, `0919` phải xanh. Test nào đỏ
  chỉ vì so danh sách migration thì loại khỏi job này, ghi tên ra.
  Kết quả 01/01/2027, từ hai lần gộp thật (#228, #450): `0854` đỏ vì bản cũ mất khóa `ON CONFLICT` (SQLSTATE 42P10,
  `TestWebIntake_*`, `TestSaveLooks_*`, `TestWebShippingQuote`…); `0919` xanh cả 4 phần, không test nào phải loại.
- [x] Ghi thời gian thật của job. Lâu hơn `pr-test` thì báo chủ shop trước khi gộp, vì nó làm pull request có migration chờ lâu hơn.
  Đo 01/01/2027: chia 4 phần mất 13 phút, chia 6 phần mất 8 phút 52 giây, ngắn hơn `pr-test` (11 phút).
- [x] Cập nhật `.claude/rules/migrations.md`: cách chia đổi tên hay xóa cột thành hai lần lên bản, và khi nào ghi `-- len-tay:`.
- [ ] CI xanh. Commit: `ci: thử mã cũ với migration mới`.

Task 1 tới 7 chạm vùng rủi ro và tệp deploy: chạy agent `reviewer` một lần trên cả nhánh trước khi mở pull request.

### Task 8: Dựng máy (mỗi bước cần OK riêng của chủ shop)

- [ ] Chủ shop thuê máy, thêm khóa SSH, tạo bucket kho ngoài, tạo Cloudflare Tunnel.
- [ ] Máy: cập nhật tự động bản vá, NTP, Docker ≥ 25, tường lửa chặn mọi cổng vào trừ SSH; SSH chỉ nhận khóa
  (GitHub đổi IP liên tục nên không giới hạn SSH theo IP được). Khóa SSH của GitHub là khóa riêng, thu hồi được độc lập.
- [ ] Tạo `/srv/crm`: hai tệp compose, thư mục `docker/valkey` và `docker/seaweedfs/bootstrap.sh`, `crm.env` quyền 600 do
  chủ shop nhập khóa. `CRM_ENV=staging`, `STAFF_AUTH=password`,
  `COMPOSE_FILE=compose.prod.yml:compose.prod.no-filesync.yml:compose.kamal.yml`.
- [ ] GitHub, environment `may-thu`, chỉ nhánh `main`: chủ shop nhập `KAMAL_SECRETS` (cả tệp), `DEPLOY_SSH_KEY`,
  `DEPLOY_KNOWN_HOSTS`, `CRM_HOST`, `HEALTH_TOKEN`, khóa Telegram. Bản dự phòng ở `~/.config/elimaz-crm/` trên Mac, quyền 600.
- [ ] `docker network create kamal`, bật `postgres`, tạo role theo RUNBOOK "Dựng PostgreSQL lần đầu", rồi bật phần còn lại.
- [ ] Tunnel: `crm2` và `hooks2` → `http://kamal-proxy:80`; `files2` → `http://s3-cong-khai:8333`. Tệp danh tính SeaweedFS có
  khối `anonymous` chỉ `Read:crm-public`.
- [ ] `kamal server bootstrap`, bấm tay `viec=ha-tang` rồi `viec=len`. Nạp dữ liệu giả bằng `crm seed-staging` qua `crm-migrate`, đặt mật khẩu
  bằng `crm identity set-password`.
- [ ] Cài cron sao lưu theo RUNBOOK. Cài Beszel và bộ kiểm từ ngoài gọi `/health/deep` mỗi phút, báo Telegram.

### Task 9: Diễn tập và nghiệm thu

Ghi số đo thật vào bảng ở cuối mục này.

- [ ] **Deploy không ngừng:** vòng `curl` mỗi 0,2 giây tới `/health/ready` và `/`, cộng webhook selftest mỗi giây, suốt
  `len-ban.sh`. Đạt: 0 mã khác 2xx; số gói gửi bằng số dòng nhận.
- [ ] **Người dùng thật:** mở CRM trong Chrome suốt lần deploy: không bị đăng xuất, luồng báo mới tự nối lại, tải được ảnh
  sản phẩm và ảnh hiện ra.
- [ ] **Bản hỏng:** tạo image thử trên nhánh riêng có `/health/ready` luôn 503. Đạt: lệnh lỗi sau tối đa 60 giây, bản cũ
  vẫn phục vụ. Biết trước: `worker` lên trước nên bản mới của `worker` có thể đã chạy; workflow phải tự đưa `worker` về bản cũ.
- [ ] **Lùi bản:** qua một bản có migration mới. Đạt: 0 lỗi, database giữ nguyên.
- [ ] **Hai lần gộp sát nhau:** hai lượt chạy lần lượt, bản cuối cùng là bản mới hơn.
- [ ] **Đứt giữa chừng:** hủy lượt GitHub lúc đang lên bản. Đạt: bản cũ hoặc bản mới vẫn phục vụ; gỡ khóa bằng
  `kamal lock release` rồi chạy lại được.
- [ ] **Bật tự lên bản:** các bài trên đạt thì đặt `TU_DONG_LEN=bat`, gộp một pull request nhỏ. Đạt: tự lên, Telegram báo; ghi
  thời gian từ lúc gộp tới lúc lên xong.
- [ ] **Đường dự phòng:** tắt tự lên, chạy `len-ban.sh` một lần từ Mac.
- [ ] **Khởi động lại máy:** đo tới khi `/health/deep` 200.
- [ ] **Khôi phục:** chạy `base-backup.sh` rồi `weekly-verify.sh` trong container `postgres`: tải bản sao lưu từ kho ngoài thật
  vào cụm tạm, so số dòng; bấm giờ. Không dùng `restore-drill.sh`: script đó dùng kho giả trên máy dev.
- [ ] **Kết nối database:** đo đỉnh lúc hai bản chồng nhau. Tính trước: 36 × 2 = 72, trần 100. Cảnh báo `pg-connections`
  có kêu nhầm thì ghi lại, chưa sửa ngưỡng.

| Bài | Ngày | Kết quả | Số đo |
|---|---|---|---|
| (chưa chạy) | | | |

### Task 10: Tài liệu

- [ ] `docs/adr/0057-kamal.md`: chọn Kamal, vì sao không Coolify (không cuốn chiếu cho Compose), không Kubernetes, khi nào
  xem lại.
- [ ] RUNBOOK "Deploy, lùi bản": hai lệnh thật kèm kết quả đã chạy, cách gỡ khóa deploy treo (`kamal lock release`), việc
  phải làm khi migration không chạy được cùng bản cũ (chọn giờ vắng, báo trước).
- [ ] `docs/REBUILD.md`: thay bước 5 bằng `len-ban.sh`.
- [ ] `CLAUDE.md` của CRM, làm cùng lúc bật `TU_DONG_LEN`: máy thử mới tự lên bản sau khi gộp, không hỏi; máy cũ và máy bán thật
  vẫn hỏi; đang lỗi thì tắt `TU_DONG_LEN` trước rồi mới lùi.

### Đường lui

- Dừng tự lên bản: đổi `TU_DONG_LEN` sang giá trị khác `bat`.
- Trước Task 8: chỉ là mã trong repo, máy thử cũ không đổi.
- Sau Task 8: tắt máy mới, xóa ba tên miền thử. Máy cũ vẫn chạy bằng cách cũ.

### Chưa kiểm được lúc viết

- Cấu hình Kamal mới đối chiếu với mã nguồn 2.13.0, chưa chạy. Chỗ đáng ngờ nhất: `worker` vào hai mạng và hai `service`
  chung một host qua proxy. Hỏng thì dừng ở Task 8, báo chủ shop.
- Thời gian CI dựng image, thời gian một lần deploy, giá máy.

### Trước khi bán thật

Thêm máy dự phòng, bật filesync, chuyển web bán hàng sang cùng cách. Lên bản phải chờ chủ shop bấm duyệt trên GitHub và tránh giờ
đông khách (11:30–13:30, 19:30–21:30). Viết plan riêng.
