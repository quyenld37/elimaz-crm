# Sổ tay vận hành CRM

Tệp này lớn dần theo từng task; Task 23 soát lại toàn bộ.

## Màn hình nhân viên (`crm-console`, Task 17)

- Dựng: `cd console && npm ci && npm run build` → tệp tĩnh trong `console/dist`. Container `crm-console` chỉ phục vụ
  tệp tĩnh, không chạy mã phía máy chủ (ADR-34). Trước khi phát hành: `gitleaks dir --no-banner --redact console/dist`
  không thấy gì (`make console-check` đã chạy).
- API và màn hình cùng một nguồn gốc (origin): `/api/*` và `/health/*` chuyển tới `api`, mọi đường khác trả tệp tĩnh;
  đường không có tệp trả `index.html` (ứng dụng một trang).
- Header đề xuất cho mọi câu trả lời của `crm-console`:

  ```
  Content-Security-Policy: default-src 'self'; connect-src 'self' https://<tên miền ảnh>; img-src 'self' data: blob: https://<tên miền ảnh>; media-src 'self' blob: https://<tên miền ảnh>; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: same-origin
  ```

  `connect-src`: `'self'` cho client sinh và luồng `/api/v1/stream` (cùng nguồn gốc); tên miền ảnh cho trình duyệt `PUT` tệp
  thẳng lên kho; `img-src blob:` cho ảnh xem trước lúc chưa tải xong; `media-src` cho video, ghi âm
  trong hộp chat (chủ shop duyệt cả ba 01/01/2027). `<tên miền ảnh>` là
  gốc của `FILES_PUBLIC_BASE_URL` (không kèm đường dẫn), không dùng `*`. `style-src 'unsafe-inline'` (chủ shop duyệt
  26/12/2026): khung mẫu in, phiếu in viết kiểu ngay trong trang; thiếu thì phiếu in mất kiểu. Không thêm
  `'unsafe-inline'` vào `script-src` hay `default-src`: mã nội tuyến vẫn phải bị chặn.
- `index.html` gửi kèm `Cache-Control: no-cache`; tệp trong `assets/` có mã băm trong tên, gửi
  `Cache-Control: public, max-age=31536000, immutable`.
- Luồng `/api/v1/stream` phải đi qua HTTP/2 suốt đường và không bị cổng vào giữ lại (buffering) (spec 04 mục 6).
- Dev: `cd console && CRM_VITE_PORT=<cổng> npx vite` (mặc định 4192, chuyển `/api`, `/health` sang `CRM_API_URL`,
  mặc định `http://127.0.0.1:4197`). Không dùng 4175, 4176, 4180, 4181.
- Cổng máy của api dev là 4197 (`CRM_API_PORT`, Task 669), không phải 4190: 4190 nằm trong danh sách "bad ports" của
  chuẩn fetch (ManageSieve) nên trình duyệt và `fetch` của Node (website gọi CRM khi chạy e2e) từ chối gọi tới. Trong
  container api vẫn nghe 4190 (`PORT`, `crm-api:4190` ở compose prod và tunnel); chỉ cổng ánh ra máy đổi.

## Migration (`crm migrate`, Task 3, Task 318)

- `crm migrate` giữ `pg_advisory_lock(727001)` suốt lần chạy: hai tiến trình migrate cùng lúc chạy lần lượt, mỗi tệp
  áp dụng đúng một lần.
- Trước khi chạy, mọi tệp đã áp dụng được so sha256 với `platform.migration_checksums`; tệp bị sửa hay bị mất thì
  từ chối cả lần chạy và nêu tên tệp. Cách sửa: trả tệp về đúng bản đã áp dụng, thay đổi đặt trong tệp mới.
- Tệp sắp chạy có lệnh thu hẹp (`DROP`, `RENAME`, đổi kiểu, `SET NOT NULL`) thiếu dòng `-- contract:` thì từ chối.
- **Số đến lệch thứ tự** (Task 318): tệp có số nhỏ hơn số lớn nhất đã áp dụng (ví dụ `0010` gộp sau `0012`, `0114`
  sau `0124`, do các làn làm song song) vẫn chạy: goose chạy các tệp lệch số trước (theo số tăng dần), rồi tới tệp
  mới. Bảng `platform.goose_db_version` vì thế ghi theo thứ tự chạy, không theo số. Checksum và luật `-- contract:`
  vẫn kiểm cả tệp lệch số.
- Luật gộp không đổi: trong một mốc vẫn gộp theo thứ tự số khi được; lệch thì vẫn chạy, không đổi số của migration
  đã gộp. Tệp đến sau không được giả định tệp số lớn hơn chưa chạy (ví dụ không tạo lại bảng mà tệp số lớn đã tạo).

## Image và compose máy chủ (Task 21)

- Image chính: `docker build -t crm:<commit> .` (CI dựng, ghim theo digest; ADR-43 không dựng trên máy chạy thật).
  Tệp chạy Go tĩnh trên distroless, chạy bằng uid 65532, không shell; kiểm sức khỏe bằng `/crm healthcheck`.
  Image PostgreSQL: `docker build --build-context backup=scripts/backup -t crm-postgres:<commit> docker/postgres`
  (mang sẵn `/opt/crm-backup/{base-backup.sh,weekly-verify.sh}`).
- Compose máy chủ: `docker/compose.prod.yml`; tên biến ở `docker/compose.prod.env.example`, tệp giá trị thật nằm ngoài
  repo. Không dịch vụ nào mở cổng ra máy: lưu lượng vào chỉ qua `cloudflared` (Cloudflare Tunnel). Nhờ vậy
  `cf-connecting-ip` mà `ingest` đọc không giả được bằng cách gọi thẳng IP của máy. **Không thêm `ports:`** cho
  `crm-ingest`, `crm-api` (`tests/deploy` đỏ). Đổi nền tảng (ví dụ Traefik thay tunnel) thì máy phải có tường lửa chỉ
  nhận dải IP của Cloudflare trước khi mở cổng.
- `imager` chỉ ở mạng `imaging` (internal): không ra internet, không tới PostgreSQL (ADR-45).
- Ba vai trò có `stop_grace_period: 30s` (worker cần 25 s tắt êm; ít hơn thì Docker giết giữa chừng, việc dở chờ
  hết giữ chỗ 90 s mới chạy lại). Giới hạn bộ nhớ ingest 256 MiB, api 512 MiB, worker 512 MiB, `GOMEMLIMIT` 90%
  (chưa đo; chỉnh theo Task 22 và bản thử).
- Chạy: `docker compose -f docker/compose.prod.yml --env-file <tệp> --profile migrate run --rm crm-migrate`, rồi
  `up -d --wait crm-worker`, rồi `crm-api`; `crm-ingest` chỉ khi mã của nó đổi. Chưa có kho ngoài: dùng `COMPOSE_FILE`
  có `compose.prod.no-filesync.yml` thay cho `-f` (mục "Chép tệp sang kho ngoài").
- Dev: `make image && make app-up` chạy ba vai trò từ image trên compose dev (profile `app`); `make image-check` kiểm
  cả đường (health 200, `healthy`, uid khác 0, không `.env*` trong image).

## Dựng PostgreSQL lần đầu trên máy chủ (Task 21; việc treo từ Task 4, Task 19)

Làm bằng `postgres` (superuser) **trước lần `crm migrate` đầu tiên**, trên database `crm` rỗng. Mật khẩu sinh mới,
chỉ nằm trong tệp biến của máy chủ:

```sql
CREATE ROLE crm_owner LOGIN PASSWORD '<mới>';
CREATE ROLE crm_app LOGIN NOBYPASSRLS PASSWORD '<mới>';
CREATE ROLE crm_search NOLOGIN BYPASSRLS;
-- Container chép tệp sang kho ngoài (Task M1-45): migration 0126 cấp INSERT vào platform.file_sync_runs, không gì khác.
-- Thiếu role thì migrate dừng ở 0126 (role "crm_filesync" does not exist): tạo role rồi chạy lại migrate.
CREATE ROLE crm_filesync LOGIN NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD '<mới>';
GRANT crm_search TO crm_owner;
-- Migration 0010 chạy GRANT pg_monitor TO crm_app: thiếu dòng này thì migrate lỗi permission denied.
GRANT pg_monitor TO crm_owner WITH ADMIN OPTION;
GRANT CONNECT, CREATE ON DATABASE crm TO crm_owner;
GRANT CONNECT ON DATABASE crm TO crm_app;
GRANT CONNECT ON DATABASE crm TO crm_filesync;
\connect crm
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
```

Bản dev (`docker/postgres/init/01-roles.sql`) và bản diễn tập (`init-drill/01-roles.sql`) làm đúng các bước này.
Cụm đã dựng trước Task M1-45 (máy chủ đã chạy, volume dev cũ) chạy thêm bằng `postgres`, trước khi migrate tới 0126:
`CREATE ROLE crm_filesync LOGIN NOBYPASSRLS CONNECTION LIMIT 1 PASSWORD '<mới>'; GRANT CONNECT ON DATABASE crm TO
crm_filesync;` (database thử của `internal/testkit` tự tạo role này, mật khẩu dev `crm_filesync_dev`).

## Ảnh công khai đọc ẩn danh (Task 669; spec 04 mục 16)

- Đường dẫn ảnh sản phẩm trả cho console và website là `FILES_PUBLIC_BASE_URL` + `/` + khóa (`docs/views.md`,
  `platform.file_variants_v`). Trình duyệt tải ảnh **không có chữ ký**, nên kho chính phải cho GET ẩn danh đúng bucket
  `<S3_BUCKET_PREFIX>public` và không gì khác.
- Dev: `docker/seaweedfs/s3.json` có danh tính `anonymous` chỉ với `Read:crm-public` (không `List`, không ghi, không
  bucket khác); `FILES_PUBLIC_BASE_URL` của compose dev là `http://127.0.0.1:<CRM_S3_PORT>/crm-public`. Kiểm:
  `tests/deploy` `TestSeaweedIdentities_AnonymousOnlyReadsPublic` (tĩnh), `internal/platform/files`
  `TestPublicBucket_AnonymousReadOnly` (SeaweedFS thật: ảnh công khai 200, bucket riêng tư, liệt kê, ghi → 403).
  Kho dev đang chạy phải khởi động lại `seaweedfs` để đọc lại tệp danh tính.
- Máy chủ (chưa làm, cần OK của chủ shop): (1) tệp danh tính `CRM_SEAWEEDFS_S3_CONFIG` thêm đúng khối
  `{"name": "anonymous", "actions": ["Read:<tiền tố>public"]}` rồi khởi động lại `seaweedfs`; (2) một tên miền ảnh
  riêng (khác gốc console, `meta.go` đòi) qua Cloudflare tới `seaweedfs:8333` (tuyến tunnel riêng, chỉ GET/HEAD đường
  `/<tiền tố>public/*`), đệm vĩnh viễn (khóa theo mã băm); (3) `FILES_PUBLIC_BASE_URL=https://<tên miền ảnh>/<tiền tố>public`.
  Thiếu một trong ba thì ảnh trên website và console không tải được (403 hoặc không tới được).

## Chép tệp sang kho ngoài mỗi giờ, đối chiếu mỗi ngày (Task M1-45, ADR-36)

- Container `filesync` (`docker/filesync/Dockerfile`, script ở `scripts/filesync/`): khi khởi động chép một lượt, rồi
  mỗi `FILESYNC_INTERVAL_S` giây (mặc định 3600) chép ba bucket `public`, `originals`, `private` (tên thật
  `<S3_BUCKET_PREFIX>public`…, mặc định `crm-public`, `crm-originals`, `crm-private`) sang kho ngoài bằng
  `rclone copy --immutable --checksum` (chỉ thêm: không bao giờ `sync`, `move`, `delete`); `crm-tmp` không chép.
  `crm-originals`, `crm-private` đi qua rclone crypt (tên và nội dung mã hóa trước khi rời máy); `crm-public` không mã hóa.
  Từ 03:30 giờ Việt Nam, mỗi ngày một lần, đếm số tệp và dung lượng hai phía. Mỗi bucket mỗi lượt một dòng
  `platform.file_sync_runs` (`kind` = `copy` / `reconcile`, `bucket` = tên logic `public` / `originals` / `private`, không
  có tiền tố (Task 410), `ok`, `objects`, `bytes`, `detail`); cả ba bucket chép tốt
  thì gọi `FILESYNC_HEARTBEAT_URL` (rỗng: bỏ).
- Danh tính: kho chính bằng `crm-filesync` (chỉ đọc, liệt kê), kho ngoài bằng một khóa chỉ ghi thêm (không xóa);
  database bằng role `crm_filesync` (chỉ `INSERT` một bảng, tối đa 1 kết nối). Container không có khóa của `crm-app`.
- Máy chủ: dịch vụ `filesync` của `docker/compose.prod.yml` chạy cùng `up -d` (image `CRM_FILESYNC_IMAGE` ghim digest,
  volume `filesync-state` giữ mốc lần chép tốt cuối; Task 410). Compose đòi đủ mọi biến `${…:?}` của cả tệp trước khi
  chạy bất kỳ dịch vụ nào, nên chưa có tài khoản kho ngoài thì: điền **giá trị giữ chỗ** (không phải khóa thật) cho
  `CRM_FILESYNC_IMAGE`, `FILESYNC_*`, `RCLONE_CRYPT_PASSWORD*` trong tệp biến, và đặt trong môi trường của máy chủ
  `COMPOSE_FILE=docker/compose.prod.yml:docker/compose.prod.no-filesync.yml` để **mọi** lệnh compose (deploy, lùi bản)
  đều gộp tệp đường lui: `filesync` bị loại khỏi project (không kéo image, không chạy), worker `FILESYNC_EXPECTED=false`
  (`tests/deploy` `TestProdCompose_NoFilesyncOverride`). Khi đó các lệnh dưới bỏ `-f docker/compose.prod.yml`. Có kho
  ngoài thì điền giá trị thật, bỏ `COMPOSE_FILE`, `up -d --wait`, kiểm `file-sync-age` hết cảnh báo.
- Đặt `S3_BUCKET_PREFIX` khác `crm-` thì quyền theo bucket trong tệp danh tính SeaweedFS của máy chủ
  (`CRM_SEAWEEDFS_S3_CONFIG`: `Read:crm-public`… của `crm-app`, `crm-filesync`) phải đổi theo cùng tiền tố, rồi chạy
  `bootstrap.sh main` với cùng `S3_BUCKET_PREFIX`.
- Biến (giá trị chỉ ở tệp biến của máy chủ): `FILESYNC_DATABASE_URL`; `FILESYNC_SRC_ENDPOINT`, `…_ACCESS_KEY_ID`,
  `…_SECRET_ACCESS_KEY`, `FILESYNC_SRC_REGION`, `FILESYNC_SRC_BUCKET_PREFIX` (mặc định `crm-`; compose production lấy
  từ `S3_BUCKET_PREFIX`, cùng biến với ứng dụng, nên hai bên không lệch); `FILESYNC_DST_ENDPOINT`, `…_ACCESS_KEY_ID`, `…_SECRET_ACCESS_KEY`,
  `FILESYNC_DST_REGION`, `FILESYNC_DST_PROVIDER` (mặc định `Other`), `FILESYNC_DST_BUCKET_PREFIX` (mặc định `crm-`;
  tên bucket kho ngoài = tiền tố + `public` / `originals` / `private`: tên bucket Backblaze B2 là duy nhất toàn cầu nên
  thường phải đặt tiền tố riêng); `RCLONE_CRYPT_PASSWORD`, `RCLONE_CRYPT_PASSWORD2` (≥ 32 ký tự, chủ shop giữ trong
  trình quản lý mật khẩu: **mất hai mật khẩu này là mất bản sao của ảnh gốc và tệp riêng tư**); `FILESYNC_HEARTBEAT_URL`.
  Worker đặt `FILESYNC_EXPECTED=true` để bật ba cảnh báo dưới.
- Chạy tay: một lượt `docker compose --profile filesync run --rm filesync --once`; đối chiếu
  `docker compose --profile filesync run --rm --entrypoint /opt/filesync/reconcile.sh filesync`; xem tệp đã giải mã ở
  kho ngoài `… --entrypoint /opt/filesync/ls-offsite.sh filesync private <tiền tố>` (tên bucket logic). Xem kết quả:
  `SELECT kind, bucket, ok, finished_at, objects, bytes, detail FROM platform.file_sync_runs ORDER BY finished_at DESC LIMIT 20;`
- Cảnh báo (bật bằng `FILESYNC_EXPECTED=true` ở worker; `/health/deep` có `lastFileSyncAgeM` = tuổi lần chép tốt cũ
  nhất trong ba bucket, vắng khi còn bucket chưa chép lần nào):
  - `file-sync-age` (urgent): lần chép tốt gần nhất của một bucket quá 90 phút, hay chưa có. Nghĩa: tệp mới chỉ có một
    bản, kho chính hỏng là mất. Việc: `docker compose ps filesync` (chết thì khởi động lại), log của container, rồi
    `detail` của dòng `copy` mới nhất; chạy `run.sh --once` bằng tay; kiểm khóa và chỗ trống của kho ngoài.
  - `file-sync-failed` (normal): lần chép gần nhất của một bucket lỗi. Đọc `detail` (lỗi đầu tiên của rclone).
    `immutable file modified` = một tệp ở kho ngoài khác bản ở kho chính (kho chính bị sửa đè, hoặc kho ngoài bị ghi đè):
    **không xóa hay ghi đè bản ở kho ngoài**; so hai bản (tải về, so sha256), tìm nguyên nhân, báo chủ shop. Lỗi mạng,
    khóa sai: sửa rồi chạy `--once`.
  - `file-sync-mismatch` (normal): lần đối chiếu gần nhất thấy kho ngoài ít tệp hơn kho chính (trừ tệp mới hơn lần chép
    tốt cuối). Đọc `detail` (số tệp hai phía); chạy `--once` rồi `reconcile.sh`; còn lệch thì liệt kê hai phía
    (`rclone lsf`) tìm tệp thiếu, kiểm có ai xóa ở kho ngoài (nhật ký của nhà cung cấp). Kho ngoài nhiều hơn là bình thường.
- **Chưa chạy với kho thật** (Step 6 của Task M1-45, cần chủ shop tạo tài khoản kho ngoài và hai mật khẩu crypt): khi có,
  cấu hình trên staging, chạy một lượt, chép một tệp riêng tư về và đọc được bằng mật khẩu, ghi kết quả vào đây.

## Đổi địa chỉ CRM: chạy lại `s3-bootstrap`

Đổi `CONSOLE_ORIGINS` trong `.env` thì phải tạo lại `s3-bootstrap`, vì container này đặt luật CORS của `crm-tmp`. Bỏ qua
thì màn hình báo "Tải lên chưa trọn, chọn lại ảnh". Script chỉ đặt lại quyền, hạn lưu, CORS; không xóa tệp.

```sh
# trên máy chủ dev, trong /opt/elimaz-crm-thu
./dc.sh up -d --no-deps --wait --wait-timeout 90 s3-bootstrap
docker logs crm-thu-s3-bootstrap-1 | grep -E "CORS|xong"
# in (27/12/2026): bootstrap: CORS crm-tmp: 200 … bootstrap: main xong … bootstrap: offsite xong
```

Kiểm: `curl -X OPTIONS` tới `<địa chỉ kho ảnh>/crm-tmp/x` với `Origin` là địa chỉ CRM và
`Access-Control-Request-Method: PUT` trả 200; `Origin` lạ trả 403. Đường lui: trả `CONSOLE_ORIGINS` về giá trị cũ rồi
chạy lại đúng lệnh trên (chưa chạy thử đường lui).

## Hạn 24 giờ của crm-tmp (R10, Q18; Task 410)

- `crm-tmp` giữ ảnh tải lên chưa xử lý (ảnh riêng tư còn EXIF, GPS). Xóa sau 24 giờ nhờ **lifecycle TTL fast path** của
  SeaweedFS: `bootstrap.sh main` bật (`s3.bucket.lifecycle.fastpath -name crm-tmp -enable`); mỗi đối tượng ghi sau đó có
  `ttlSec 86400` và nằm ở volume `Ttl:1d`, filer và volume server tự xóa. Quy tắc `Expiration Days=1` một mình **không**
  xóa gì: `weed server` không chạy lifecycle worker (đo 19/11/2026, `docs/do-luong/seaweedfs-m1.md`).
- Kiểm trên máy: `echo 's3.bucket.lifecycle.fastpath -name crm-tmp' | weed shell` (trong container `seaweedfs`) phải in
  `fast path: enabled`. Đối tượng ghi **trước** khi bật không có hạn: liệt kê và xóa bằng `crm-admin`
  (`fs.meta.cat /buckets/crm-tmp/<khóa>` có `ttlSec 0`). Dev: `make probe-test` có `TestTmpExpiry_*`.
- Ràng buộc với trần thử lại xử lý ảnh (Task 409, Task 426): `IMAGE_RETRY_MAX_HOURS` (worker) phải **nhỏ hơn** hạn sống
  của `crm-tmp`. Ảnh riêng tư chỉ có bản gốc ở `crm-tmp` (R10), ảnh thường cũng vậy tới khi được chép sang
  `crm-originals`; thử lại sau hạn thì bản gốc đã tự xóa, lượt đó ra `source_missing` dù ảnh hợp lệ. Mặc định **23**
  giờ (dư 1 giờ: trần tính từ lúc tệp vào processing, đường PUT ký sẵn hạn 15 phút). Khai `24` trở lên thì worker
  **từ chối khởi động** (`IMAGE_RETRY_MAX_HOURS=… phải nhỏ hơn hạn sống của crm-tmp (24 giờ)`): hạ giá trị rồi chạy lại.
- Hạn sống có một nguồn Go: `config.TmpObjectTTL` (`internal/platform/config/config.go`); hạn thật do `bootstrap.sh`
  đặt (`<Expiration><Days>`, fast path theo đó). Test `TestTmpObjectTTLMatchesBootstrap` đỏ khi hai nơi lệch: đổi hạn
  thì sửa cả hai cùng lúc, và giữ `IMAGE_RETRY_MAX_HOURS` nhỏ hơn hạn mới.
- Đổi hạn: chỉ đối tượng ghi sau lần đổi theo hạn mới (TTL gắn lúc ghi). Không bao giờ bật fast path cho bucket giữ
  phiên bản (SeaweedFS cũng không áp cho chúng).

## Kho tệp xuất crm-exports (Task 515; kế hoạch M6 G5, Q12)

- Bucket `<S3_BUCKET_PREFIX>exports` (mặc định `crm-exports`) giữ tệp Excel của báo cáo (khóa `reports/<tenant>/…`) và
  danh sách khách có SĐT (khóa `customers/<tenant>/…`). **Không giữ phiên bản, không chép ra kho ngoài** (filesync chỉ
  chép `public`, `originals`, `private`; `crm-filesync` không có quyền gì trên bucket này), **tự xóa theo tiền tố**:
  `reports/` sau 7 ngày, `customers/` sau 1 ngày. Cơ chế như crm-tmp: hai luật S3 `Expiration` lọc theo tiền tố + lifecycle
  TTL fast path, PutObject gắn `ttlSec` theo luật khớp khóa (604800 / 86400), filer và volume server tự xóa.
- Ứng dụng: `crm-app` chỉ Read/Write/List; chính sách bucket từ chối **cả `DeleteObject`** (bucket không phiên bản: xóa
  là mất hẳn, ADR-36), bật phiên bản, đổi luật hết hạn, chính sách, CORS, xóa bucket. Hạn tải phía ứng dụng
  (`REPORT_FILE_TTL` ≤ 168h, `CUSTOMER_EXPORT_TTL` ≤ 24h; worker từ chối khởi động nếu vượt) không bao giờ dài hơn hạn
  kho (`config.ReportExportObjectTTL`, `CustomerExportObjectTTL`; `TestExportObjectTTLMatchesBootstrap` đòi bootstrap.sh
  khớp). Đổi hạn thì sửa cả hai nơi cùng lúc; chỉ tệp ghi sau lần đổi theo hạn mới.
- Kiểm trên máy (trong container `seaweedfs`): `echo 's3.bucket.lifecycle.fastpath -name crm-exports' | weed shell` in
  `fast path: enabled`; `fs.meta.cat /buckets/crm-exports/<khóa>` có `ttlSec` 604800 (reports) hay 86400 (customers).
  Dev: `make probe-test` có `TestExports_*`.
- **Máy thử / máy thật (bước của Task 244, cần chủ shop OK lúc vào máy chủ):**
  1. Tệp danh tính SeaweedFS của máy chủ (`CRM_SEAWEEDFS_S3_CONFIG`, ngoài repo): thêm vào `actions` của `crm-app`
     `"Read:<tiền tố>exports", "Write:<tiền tố>exports", "List:<tiền tố>exports"`; **không** thêm gì cho
     `crm-filesync`. Khởi động lại `seaweedfs` để nạp tệp.
  2. Chạy `bootstrap.sh main <endpoint> <tệp danh tính>` bằng image SeaweedFS ghim, cùng `S3_BUCKET_PREFIX`,
     `WEED_MASTER` như mục "Dựng lại kho tệp" bước 2 (chạy lại nhiều lần không lỗi). Log phải có `tạo …exports: 200`
     (hay 409 nếu đã có), `chính sách …exports`, `hạn theo tiền tố …exports: 200`, `hạn TTL fast path …exports: bật`.
  3. Kiểm: lệnh fast path ở trên; `crm-admin` đọc lại luật (`GetBucketLifecycleConfiguration`: đúng hai luật
     `reports/` 7, `customers/` 1) và giữ phiên bản rỗng; ghi thử một khóa `reports/probe/x` bằng `crm-app`, `fs.meta.cat`
     thấy `ttlSec 604800`, rồi để luật tự xóa (crm-app không xóa được). Chạy migration `0606` trước khi bật tệp xuất
     (hai mục đích `report_export`, `customer_export` trỏ `exports`).
  4. Đường lui: tệp xuất chưa chạy thì không cần làm gì (bucket rỗng); đã có tệp thì để luật hết hạn dọn, không xóa tay.
- Dựng lại kho tệp từ kho ngoài **không** khôi phục tệp xuất (không có bản sao, đúng ý: dữ liệu tạm có SĐT). Người dùng
  xuất lại; dòng `platform.files` cũ hết hạn tải theo `expires_at`.

## Dựng lại kho tệp (Task M1-46, ADR-36; TP08, TP09, TP12)

- **Kho tệp tắt đột ngột** (máy khởi động lại, container chết): khởi động lại SeaweedFS rồi chờ. Tệp đã báo xong
  không mất (diễn tập `docs/do-luong/files-drill-m1.md`); vài giây đầu sau khi healthcheck qua, đọc tệp có thể trả
  500 "volume not found" tới khi volume đăng ký lại; tự hết, không làm gì. Tải lên dở thì nhân viên tải lại.
- **Kho tệp hỏng hẳn** (đĩa hỏng, volume mất): dựng lại từ kho ngoài. Mất các tệp tải lên sau lần chép tốt cuối
  (khoảng một giờ); dữ liệu đơn hàng không ảnh hưởng (database sao lưu đường riêng).
  1. Dừng SeaweedFS chính; giữ nguyên volume hỏng sang một bên nếu còn đọc được (đừng xóa trước khi có bản mới).
  2. Khởi động SeaweedFS với volume rỗng, chạy `bootstrap.sh main …` (bucket, giữ phiên bản, chính sách, hạn crm-tmp, CORS,
     TTL fast path của crm-tmp, bucket crm-exports cùng luật tự xóa) bằng image SeaweedFS, `WEED_MASTER` trỏ tới master (trong chính container `seaweedfs`:
     mặc định `localhost:9333`), `S3_BUCKET_PREFIX` như tệp biến. Xem mục "Hạn 24 giờ của crm-tmp".
  3. Chép ngược bằng danh tính **ghi được** kho chính (crm-admin), cùng hai mật khẩu crypt của lúc chép đi:
     `docker compose --profile filesync run --rm -e FILESYNC_SRC_ACCESS_KEY_ID=<khóa crm-admin> -e
     FILESYNC_SRC_SECRET_ACCESS_KEY=<bí mật crm-admin> --entrypoint /opt/filesync/restore.sh filesync`
     (`rclone copy` ba bucket, chỉ thêm; log mỗi bucket số tệp, dung lượng; thoát 1 khi có bucket lỗi thì chạy lại).
  4. Màn "Tệp bị mất" → "Kiểm lại toàn bộ tệp" (hay `POST /api/v1/platform/files/verify`, quyền
     `platform.files.manage`): lệnh nền `file.verify` hỏi kho từng tệp ready theo lô 500, tệp thiếu ảnh gốc hay biến
     thể thành `lost`. Theo dõi: `SELECT status, count(*) FROM platform.jobs WHERE kind = 'file.verify' GROUP BY 1;`
  5. Danh sách tệp mất (`GET /api/v1/platform/files/lost`, màn "Tệp bị mất") có mã mẫu; nhân viên tải lại đúng ảnh gốc
     (cùng tệp) thì ảnh cũ tự về `ready` (lệnh `file.process` phục hồi); ảnh không còn bản gốc thì xóa khỏi mẫu.
  6. Bật lại container filesync, kiểm `file-sync-age` hết cảnh báo.
- Diễn tập trên máy dev, bộ compose riêng (không bao giờ trên bộ dùng chung): `COMPOSE_PROJECT=<dự án riêng>
  scripts/files/crash-drill.sh` (TP08) và `scripts/files/restore-drill.sh` (TP09, in `FILES RESTORE OK
  restore_seconds=<x> lost=<n>`, ghi `file_sync_runs(kind='restore_drill')`). Ghi kết quả vào
  `docs/do-luong/files-drill-m1.md`.

## Sao lưu theo lịch và kiểm bản sao lưu hằng tuần (Task 21, ADR-37)

- Lịch (giờ Việt Nam; nơi chạy chốt ở bước staging — cron của máy hoặc dịch vụ theo lịch của nền tảng). Với cron của
  máy, chạy dưới người dùng có quyền docker:

  ```
  CRON_TZ=Asia/Ho_Chi_Minh
  0 2 * * *  docker compose -f /srv/crm/compose.prod.yml --env-file /srv/crm/crm.env exec -T -u postgres postgres /opt/crm-backup/base-backup.sh
  0 3 * * 0  docker compose -f /srv/crm/compose.prod.yml --env-file /srv/crm/crm.env exec -T -u postgres postgres /opt/crm-backup/weekly-verify.sh
  ```

  Cron không hiểu `CRON_TZ` (cron gốc của Debian) thì đặt giờ UTC: `0 19 * * *` và `0 20 * * 6` (thứ bảy 20:00 UTC =
  chủ nhật 03:00 giờ Việt Nam). Lệnh thoát khác 0 khi hỏng; cảnh báo vẫn đến từ `backup_runs`, không phụ thuộc thư của cron.
- `base-backup.sh`: `wal-g backup-push`, giữ 14 bản đầy đủ; mọi lần chạy (kể cả thiếu khóa mã hóa) ghi
  `platform.backup_runs(kind='base', ok, duration_seconds)`. Hạn mỗi lệnh WAL-G: `CRM_BACKUP_TIMEOUT` (mặc định 4 giờ).
- `weekly-verify.sh`: tải bản mới nhất vào cụm tạm `/var/lib/postgresql/verify` (cần chỗ trống bằng cỡ database trên
  cùng ổ), dừng ở điểm cuối của bản sao lưu, so số dòng `platform.tenants`, `identity.users`, `identity.audit_logs` với
  database thật (dung sai: số dòng tạo sau lúc bắt đầu bản sao lưu), ghi `backup_runs(kind='restore_verify')`, xóa cụm
  tạm. Hạn: `CRM_VERIFY_FETCH_TIMEOUT` (mặc định 2 giờ), `CRM_VERIFY_READY_TIMEOUT` (1 giờ) — WAL-G treo mãi khi sai
  hoặc thiếu khóa, nên quá hạn được tính là hỏng. Một lượt mỗi lúc (khóa `/var/lib/postgresql/verify.lock`).
  Trước khi tải, script đòi chỗ trống ≥ cỡ database thật + `CRM_VERIFY_MARGIN_BYTES` (mặc định 1 GiB); thiếu thì
  hỏng ngay (`không đủ chỗ trống`) thay vì làm đầy ổ của cụm thật. Việc khi gặp: tăng ổ hoặc đặt `CRM_VERIFY_DIR` sang
  ổ khác (không được trùng hay chứa `PGDATA`).
- Cảnh báo (bật bằng `BACKUP_EXPECTED=true` ở worker):
  - `backup-age` (urgent): không có bản `base` thành công trong 26 giờ. Việc: đọc `detail` dòng `base` mới nhất (bước
    hỏng), chạy lại `base-backup.sh` bằng tay, kiểm khóa S3 và `WALG_LIBSODIUM_KEY`, chỗ trống của kho ngoài.
  - `backup-verify` (urgent): lần `restore_verify` gần nhất `ok = false`. Việc: đọc `detail` (`backup-fetch` = không
    tải/giải mã được; `lệch số dòng` = bản sao lưu thiếu dữ liệu; `đang có lượt khác` = hai lượt chồng nhau, chạy lại);
    chạy `base-backup.sh` tạo bản mới rồi `weekly-verify.sh` bằng tay; chưa đạt thì coi như **không có bản sao lưu dùng
    được**, báo chủ shop ngay.
- Diễn tập trên máy dev: `make verify-drill` (Step 2 của Task 21), `scripts/backup/restore-drill.sh` (bấm giờ, Task 2).

## Chạy lát mỏng: một đơn đi trọn (Task M1-33, Điểm dừng M1-A)

- Test tự động: `go test -race -run TestMotDonDiTron ./tests/e2e/` — ba vai trò thật trong tiến trình test, hãng giả
  `tools/fakecarrier` chạy tiến trình riêng, PostgreSQL thật (database thử riêng). Ba ca: đơn đi trọn (kèm dấu vết nối
  webhook → lệnh `fulfillment.refresh_status` → consumer `cash`), hai đơn tranh chiếc cuối, chạy kịch bản bên dưới.
- Kịch bản tay: `scripts/demo/mot-don-di-tron.sh <base-url>` (cần `bash`, `curl`, `jq`). In 6 bước (tạo mẫu, nhập 5 và
  ghi sổ, lên đơn 2 cái ship 30000, tạo vận đơn, hãng báo `picked_up`, hãng báo `delivered`), thời gian và `available`
  sau mỗi bước. Mỗi lệnh ghi một `Idempotency-Key` mới, nên chạy lại tạo đơn mới (đặt `PRODUCT_CODE` khác nếu trùng mã).
- Biến: `WAREHOUSE_ID`, `CARRIER_ACCOUNT_ID` (bắt buộc), `CRM_ORIGIN` (một giá trị của `CONSOLE_ORIGINS`),
  `FAKECARRIER_URL` (trang `/admin` của hãng giả), và một cách xác thực: `CRM_ACCESS_JWT` (thẻ Access, header
  `Cf-Access-Jwt-Assertion`) hoặc `CF_ACCESS_CLIENT_ID` + `CF_ACCESS_CLIENT_SECRET` (service token chủ shop cấp cho
  staging; đặt trong phiên shell, không ghi vào tệp). Lấy hai mã sau `crm seed-dev` (chủ bảng, `psql`). Bảng có RLS ép
  cả chủ bảng (`FORCE ROW LEVEL SECURITY`), nên phải đặt ngữ cảnh tenant trong transaction, không thì ra 0 dòng:

  ```sql
  BEGIN;
  SELECT set_config('app.tenant_id', (SELECT id::text FROM platform.tenants WHERE name = 'ELIMAZ'), true);
  SELECT w.id AS warehouse_id, a.id AS carrier_account_id
  FROM inventory.warehouses w JOIN fulfillment.carrier_accounts a ON a.warehouse_id = w.id
  WHERE w.code = 'MAIN' AND a.external_account_ref = 'fake-1';
  COMMIT;
  ```

- Hãng giả phải gửi webhook về ingest: chạy `tools/fakecarrier` với `FAKECARRIER_WEBHOOK_URL=<ingest>/hooks/fake`
  (hãng giả tự thêm `/<route_key>` của tài khoản; từ Task M3-10 ingest chỉ nhận đường có route_key) và cùng `FAKECARRIER_WEBHOOK_SECRET` với `ingest`, `worker`; `worker`, `ingest` cần `FAKECARRIER_URL` (CRM_ENV khác
  production).
- **Trên compose dev, một lệnh (Task 395):** `make db-up`, `make image`, rồi `make demo-mot-don` (phiên song song: thêm
  `COMPOSE_PROJECT=crm-tNN` và các cổng `CRM_API_PORT`, `CRM_INGEST_PORT`, `CRM_FAKECARRIER_PORT`, `CRM_DEVACCESS_PORT`).
  Lệnh `scripts/demo/mot-don-compose.sh` sinh khóa webhook hãng giả mới (`openssl rand -hex 32`, chỉ trong biến môi
  trường `CRM_FAKECARRIER_SECRET` của lần chạy, không ghi tệp), bật `devaccess` và `fakecarrier`, migrate, `seed-dev`
  (`chu-shop@elimaz.dev`, đổi bằng `DEMO_EMAIL`), dựng lại `crm-ingest`, `crm-api`, `crm-worker` cùng khóa đó, lấy hai
  mã bằng câu SQL trên và thẻ từ `devaccess`, chạy 6 bước, rồi in sổ COD, tổng sổ COD, tồn của đơn.
  - `devaccess` (`tools/devaccess`, chỉ compose dev): máy chủ thẻ Cloudflare Access giả. Bộ khóa HTTPS ở
    `devaccess:8443` chỉ trong mạng compose; `crm-api` đặt `ACCESS_TEAM_DOMAIN=devaccess:8443` và tin chứng chỉ tự ký
    qua `SSL_CERT_DIR` (volume `devaccess-ca` chỉ đọc). Lấy thẻ tay: `curl "http://127.0.0.1:4195/token?email=<email>"`
    (cổng chỉ mở 127.0.0.1; thẻ hạn 1 giờ, có MFA). Khóa, chứng chỉ giữ trong volume `devaccess-data` của dự án compose.
  - Hãng giả giữ kiện trong volume `fakecarrier-data` (mã hãng tăng tiếp qua các lần chạy, không trùng mã vận đơn cũ).
    Xóa volume này mà giữ database thì mã hãng quay về `FC00000001` và trùng. Làm lại từ đầu: xóa cả dự án kèm các profile
    (`make db-reset` không kèm profile nên có thể bỏ sót volume của hãng giả, `devaccess`):
    `docker compose -p <dự án> -f docker/compose.dev.yml --profile app --profile fakecarrier --profile devaccess down -v`.
  - `make app-up` (không có `CRM_FAKECARRIER_SECRET`): ingest, worker không nối hãng giả, như trước; vận đơn mới kẹt
    `creating`.
  - Trang `/admin` của hãng giả và cổng phát thẻ chỉ mở `127.0.0.1`; production không có hai dịch vụ này
    (`tests/deploy`).
- Sổ COD chưa có API (M3): đọc bằng SQL trong cùng kiểu transaction trên (sau `set_config('app.tenant_id', …)`) —
  `SELECT account, balance FROM cash.cod_balances_v WHERE shipment_id = '<id>'`. Sau `delivered`: `carrier_holding`
  bằng COD, `to_collect` 0; tổng mọi dòng `cash.cod_ledger_entries` bằng 0.
- Phần giả: hãng vận chuyển (`tools/fakecarrier`, chỉ ngoài production). Hãng thật, đối soát COD, hoàn hàng thuộc M3;
  màn hình đơn, kho thuộc M2 và Phần C của M1.
- Kết quả trên máy dev (18/11/2026, test e2e): mỗi bước sau commit dưới 0,3 s (tạo vận đơn → `awaiting_pickup` ~0,2 s,
  `picked_up` → `shipping` và sổ COD ~0,25 s, `delivered` → đơn `delivered` và sổ COD ~0,2 s). Compose dev (18/11/2026,
  `make demo-mot-don`, Task 395): đủ 6 bước, tạo vận đơn → `awaiting_pickup` ~0,4 s, `picked_up` → `shipping` ~0,5 s,
  `delivered` → đơn `delivered` ~0,5 s; sổ COD `carrier_holding 530000`, `to_collect 0`, `sales_clearing −530000`, tổng 0;
  tồn còn 3, giữ 0, đang giao 0. Staging: chưa chạy (cần chủ shop OK và service token).

## Đơn, khách, mã giảm giá (M2; Task M2-32)

Mọi câu dưới đây chạy bằng `psql` với role chủ bảng trong một transaction có `SET LOCAL app.tenant_id = '<mã tenant>'`
(RLS áp cả cho chủ bảng: thiếu dòng này thì ra 0 dòng mà không lỗi). Chỉ đọc; sửa dữ liệu đi qua API hay task riêng.

**Đơn kẹt `cancel_requested`.** Đơn đã gửi hãng mà nhân viên hủy thì chờ hãng trả lời (TD03); chỉ đường của hãng
(`OnShipmentCancelConfirmed` → `cancelled`, `OnShipmentCancelRejected` → `confirmed`) đưa đơn ra khỏi trạng thái này,
nút Hủy trả `invalid_transition`. Tìm đơn chờ quá 24 giờ:

```sql
SELECT id, code, current_shipment_id, updated_at FROM ord.orders
WHERE status = 'cancel_requested' AND updated_at < now() - interval '24 hours' ORDER BY updated_at;
```

Đơn có `current_shipment_id`: xem vận đơn đó ở `fulfillment.shipments` và lệnh hủy gửi hãng (`platform.commands`, M3);
lệnh `in_doubt` thì hỏi hãng rồi xử lý theo mục "Đọc cảnh báo". Đơn **không** còn vận đơn hiện hành mà vẫn
`cancel_requested` là lỗi dữ liệu (review độc lập M2, B-02, task bù 431): không sửa tay, báo người làm task.

**Đơn nháp không tự hủy.** Lịch `order.expire_drafts` chạy mỗi 60 giây cho từng tenant, mỗi lượt tối đa một lô đơn:

```sql
SELECT name, next_run_at, last_enqueued_at FROM platform.schedules WHERE name = 'order.expire_drafts';
SELECT status, count(*), max(finished_at) FROM platform.jobs WHERE kind = 'order.expire_drafts'
  AND created_at > now() - interval '1 hour' GROUP BY status;
SELECT count(*) FROM ord.orders WHERE status = 'draft' AND draft_expires_at < now() - interval '5 minutes';
```

`last_enqueued_at` cũ hơn vài phút: tiến trình `worker` không chạy hay không nhận lịch (xem "Đọc cảnh báo"). Việc
`dead`: đọc lỗi trong `platform.jobs.last_error`, thử lại qua `POST /api/v1/platform/jobs/{id}/retry`.

**Lệch `used_count` của mã.** `used_count` phải bằng số lượt đang hiệu lực (`coupon_redemptions.status = 'active'`);
lượt mỗi khách (`coupon_customer_uses.used`) bằng số lượt đang hiệu lực của khách đó. Câu đối chiếu (0 dòng là đúng):

```sql
SELECT c.id, c.code, c.used_count, count(r.id) FILTER (WHERE r.status = 'active') AS active
FROM promotion.coupons c LEFT JOIN promotion.coupon_redemptions r ON r.coupon_id = c.id
GROUP BY c.id HAVING c.used_count <> count(r.id) FILTER (WHERE r.status = 'active');

SELECT u.coupon_id, u.customer_id, u.used, count(r.id) FILTER (WHERE r.status = 'active') AS active
FROM promotion.coupon_customer_uses u LEFT JOIN promotion.coupon_redemptions r
  ON r.coupon_id = u.coupon_id AND r.customer_id = u.customer_id
GROUP BY u.coupon_id, u.customer_id, u.used HAVING u.used <> count(r.id) FILTER (WHERE r.status = 'active');
```

Có dòng lệch: không `UPDATE` tay (crm_app chỉ được đổi qua `Redeem`/`Release`); ghi lại mã, giờ, các đơn liên quan và
mở task sửa. Lưu ý: sau khi gộp khách, lượt mỗi khách đang tính theo hồ sơ gốc lúc dùng (review độc lập M2, A-02, task
bù 430) nên câu thứ hai có thể lệch theo nhóm mà không phải lỗi đếm.

**Hoàn tác gộp bị chặn.** `merge_not_latest`: nhóm đã có lần gộp mới hơn — hoàn tác lần mới nhất trước, theo thứ tự
ngược. `merge_window_expired`: quá 30 ngày, không hoàn tác được; tách hồ sơ là việc tay của chủ shop (chuyển đơn sai về
hồ sơ đúng không có ở M2). Xem chuỗi gộp của một hồ sơ:

```sql
SELECT id, survivor_id, merged_id, cardinality(moved_ids) AS so_ho_so, matched_by, created_at, undone_at
FROM customer.customer_merges WHERE survivor_id = '<mã>' OR merged_id = '<mã>' ORDER BY created_at DESC;
```

**Chỉ số khách sai** (số đơn, tổng chi, tỷ lệ hoàn). Chỉ số luôn tính lại toàn bộ từ `ord.orders_v`, `ord.returns_v`
của mọi hồ sơ trong nhóm (consumer `customer_stats`), nên sai thường do việc của consumer chưa chạy hay chết:

```sql
SELECT status, count(*), max(finished_at) FROM platform.jobs WHERE kind = 'event.customer_stats'
  AND created_at > now() - interval '1 day' GROUP BY status;
```

Việc `dead` của đúng khách: thử lại qua `POST /api/v1/platform/jobs/{id}/retry` (tính lại cho gốc hiện tại). Không có
việc lỗi mà số vẫn sai (Task 434): chạy lệnh vận hành trong container worker (dùng DATABASE_URL = `crm_app` của
container, RLS vẫn áp; mã là của hồ sơ gốc hay hồ sơ con, tenant tự tìm):

```sh
docker compose -f /srv/crm/compose.prod.yml --env-file /srv/crm/crm.env exec -T crm-worker \
  /crm recompute-customer-stats <mã khách>
# tenant <mã>, gốc <mã>: 3 đơn, 2 đã giao, 1 hoàn qua hãng, tổng chi 740000 đồng, tỷ lệ hoàn 3333/10000, đơn cuối …
```

Lệnh làm đúng hai bước của consumer `customer_stats` trong một transaction: tính lại chỉ số cả nhóm từ đơn, phiếu (gốc
`lead` có đơn sang `customer`), rồi áp quy tắc nhãn; chạy lại bao nhiêu lần cũng cho cùng số. Mã thoát 0 xong; 1 khi
khách không có ở tenant nào hay database lỗi (chạy lại); 2 khi thiếu mã hay mã sai dạng.

**Ngày mua của khách cũ (KH-1, migration 0809).** Migration chỉ thêm hai cột `first_purchase_at`, `last_purchase_at`
(rỗng). Sau khi triển khai bản có 0809, chạy một lần để khách cũ có ngày mua:

```sh
docker compose -f /srv/crm/compose.prod.yml --env-file /srv/crm/crm.env exec -T crm-worker \
  /crm recompute-all-customer-stats
# đã tính lại <số> khách
```

Lệnh duyệt mọi khách gốc của mọi tenant, mỗi khách một transaction: tính lại chỉ số từ đơn, phiếu rồi áp quy tắc nhãn
(như `recompute-customer-stats`, gồm cả khách đã xóa mềm: cũng được gắn, gỡ nhãn theo quy tắc). Không tăng `version`
khách, trừ một ngoại lệ: gốc còn `lead` mà nhóm đã có đơn thì được đổi sang `customer`, có tăng `version` và ghi audit.
Không gửi báo hiệu màn. Lệnh này chưa chạy tay (máy dev không chạy database); bằng chứng là `TestBackfillPurchaseDates`
trên CI. Mã thoát 0 xong; 1 khi database lỗi: khách đã xong giữ nguyên, chạy lại cả lệnh. Đường lui: lệnh chỉ ghi lại số suy ra từ đơn, phiếu nên không có gì phải
hoàn; hai cột mới không ảnh hưởng bản cũ, lùi bản ứng dụng được mà không cần lùi migration.

Chạy lại lệnh này một lần sau bản sửa tổng tiền của đơn giao một phần (30/12/2026): khách có đơn giao một phần từ trước
giữ số cũ, tính cả món không nhận, tới khi có sự kiện đơn mới.

**Giá vốn của hàng đã nhập từ trước (KHO-2).** Từ bản có KHO-2, mỗi phiếu nhập ghi sổ tự tính Giá vốn. Phiếu nhập ghi sổ
trước đó chưa được tính: ngay sau khi triển khai, chạy một lần:

```sh
docker compose -f /srv/crm/compose.prod.yml --env-file /srv/crm/crm.env exec -T crm-worker \
  /crm recompute-variant-costs
# đã tính lại giá vốn của <số> mã
```

Lệnh duyệt mọi mã đã có trong phiếu nhập ghi sổ, ở mọi tenant, mỗi lô 50 mã một transaction: đọc sổ tồn và dòng phiếu
theo thứ tự đã xảy ra rồi ghi lại Giá vốn (phiếu đã sửa tính theo số hiện tại, phiếu đã xóa bỏ qua; KHO-5).
Trong lúc một lô chạy, bán và ghi sổ các mã của lô đó phải chờ; các mã khác không chờ. Chạy lại bao nhiêu lần cũng cho cùng số, kể cả khi đã có phiếu mới. Nên chạy trước phiếu nhập kế tiếp: chưa
chạy thì lần nhập đó lấy giá phiếu làm Giá vốn (chạy lệnh sau vẫn ra số đúng). Mã chưa lần nào nhập có giá vẫn trống Giá
vốn; Lợi nhuận ở Tổng quan đếm chúng là dòng thiếu giá vốn. Mã thoát 0 xong; 1 khi database lỗi: lô đã xong giữ
nguyên, chạy lại cả lệnh.

Đã chạy thử 26/12/2026 trên GitHub (run 51827428476), image thật, dữ liệu giả, đúng câu `exec` ở trên: `đã tính lại giá vốn
của 125 mã`, mã thoát 0, 226 ms, trùng số máy chủ tự tính lúc nhập (có phiếu đã sửa, đã xóa, không giá). Chạy lần hai không
ghi lại dòng nào; tồn, sổ, phiếu, Giá nhập không đổi; database ngừng thì mã thoát 1, bật lại chạy được. Chưa đo trên số mã
như dữ liệu thật.

Đường lui: lệnh chỉ ghi số suy ra từ sổ, không đổi tồn, phiếu hay Giá nhập, nên không có gì phải hoàn. Lùi bản ứng
dụng được mà không cần lùi migration (KHO-2 không có migration); bản cũ không tính Giá vốn, nên khi lên lại bản mới thì
chạy lệnh này lần nữa.

**Pha thu hẹp sau khi bản M2 chạy ổn trên staging (Q30).** Lớp bọc M1 `customer.Create(ctx, tx, fullName)` (gọi
`CreateCustomer` với nguồn `staff`, người làm `system`) còn để giữ chữ ký M1; khi `grep -rn "customer.Create(" internal
cmd` không còn chỗ gọi ngoài test thì xóa trong một task thu hẹp (cùng test của nó). Mã đơn và mã phiếu trả dùng
sequence (`ord.order_code_seq`, `ord.return_code_seq`), không có bảng bộ đếm phải xóa (R2).

## Flash sale: Valkey ngừng, đóng đợt khẩn cấp, số liệu lệch (Task M5-37; FS10, FS11, FS12, HT27)

Kết quả thử hỏng giữa tải: `docs/do-luong/thu-tai-m5.md` (chạy lại: `loadtest/m5_run.sh chaos` trên máy có compose dev
riêng; không bao giờ trên bộ chung `crm-shared`. GitHub hiện không có job chạy tải).

- **Valkey ngừng hay bị xóa sạch** (`valkey-cache` hay `valkey-gate`): không cần làm gì. Cầu dao mở, `api` chạy dự phòng
  (chậm hơn, không sai: số suất do PostgreSQL giữ), cờ và bộ đếm dựng lại từ PostgreSQL khi Valkey trở lại. Chỉ theo dõi
  cảnh báo `valkey-down:cache|gate` (mở quá 2 phút). Quá 30 phút vẫn còn: khởi động lại container
  (`docker compose -p <dự án> --profile valkey up -d valkey-gate valkey-cache`), không xóa volume `valkey-gate`.
- **Đóng đợt khẩn cấp** (bán nhầm giá, lỗi dữ liệu): màn Flash sale → Đóng đợt (nhân viên có `promotion.flash.manage`), hoặc
  `POST /api/v1/flash-sales/{id}/close`. Suất còn trống trả về tồn; người đang giữ suất vẫn hoàn tất được tới hết hạn giữ.
  Đợt đã đóng không mở lại: tạo đợt mới.
- **`crm verify-flash --sale <id>` báo lệch** (đã bán + đang giữ + còn lại ≠ số suất, hay suất `held` không có đơn): dừng, KHÔNG sửa
  tay số dư. Đóng đợt (bước trên), chờ hết hạn giữ (tối đa số phút giữ của đợt), chạy lại `verify-flash`; còn lệch thì
  giữ nguyên dữ liệu, gửi kết quả `verify-flash` kèm giờ cho người viết mã. Ghi vào "Mẫu bản ghi sau sự cố".
- **Đổi số của bộ điều tiết** (cổng nhận vào): biến môi trường của vai trò `api` rồi khởi động lại `api`:
  `FLASH_ADMIT_PER_SECOND` (100 vé/giây một món), `FLASH_ADMIT_GLOBAL_PER_SECOND` (300 cả shop), `FLASH_MAX_INFLIGHT` (64 lượt
  đang xử lý); giới hạn khóa dịch vụ `RATE_LIMITS_JSON` (`web_key`, số khuyến nghị ở `thu-tai-m5.md`). Tăng vé/giây thì tăng
  `FLASH_MAX_INFLIGHT` theo và xem `tx_retry` trong `thu-tai-m5.md` trước; đổi xong thử một đợt nhỏ.
- **PostgreSQL ngừng giữa đợt**: `api` trả 503 `retry_later` kèm `Retry-After: 1` cho mọi lượt mua, đọc của website
  (Task 529; số đo `thu-tai-m5.md` Lần 3, run 46158491123: 0 lỗi khác trên 126.830 yêu cầu), website hiện "tạm ngưng";
  không có dòng `error_events` hay log lỗi cho từng yêu cầu (cảnh báo do bộ kiểm từ ngoài, `health/ready`). Bật lại
  PostgreSQL, rồi chạy `crm verify-flash --sale <id>` cho đợt đang mở và kiểm không đơn trùng; đợt bán tiếp, không cần
  đóng. Nếu thấy 500 `internal` hàng loạt lúc database ngừng: lỗi nối chưa được phân loại (`db.Unavailable`), gửi
  `request_id` mẫu cho người viết mã.
- **`api` chết giữa đợt**: compose khởi động lại; đơn đang tạo dở lùi trọn; chạy `verify-flash` cho đợt đang mở.

## Chạy dev ba vai trò (Task 3, Task 21; soát lại ở Task 23)

- `make db-up` dựng PostgreSQL 18, Jaeger, SeaweedFS (kho chính, kho ngoài giả). Phiên song song: đặt
  `COMPOSE_PROJECT=crm-tNN` và cổng riêng (`CRM_PG_PORT`, `CRM_JAEGER_UI_PORT`, `CRM_OTLP_PORT`, `CRM_S3_PORT`,
  `CRM_S3_OFFSITE_PORT`); không dùng 4175, 4176, 4180, 4181.
- Chạy từ mã nguồn (nhanh khi sửa): mỗi vai trò một cửa sổ, cùng biến của `docker/compose.dev.yml` (`x-crm-env`):
  `CRM_ROLE=migrate go run ./cmd/crm`, rồi `go run ./cmd/crm seed-dev <email>` (CRM_ROLE=migrate; dựng tenant ELIMAZ,
  chủ shop, định tuyến email; chạy lại không tạo trùng), rồi `CRM_ROLE=worker`, `CRM_ROLE=api`, `CRM_ROLE=ingest`.
- Chạy từ image: `make image && make app-up` (image `crm:<dự án compose>`, ghi đè bằng `CRM_IMAGE`; phiên song song
  không ghi đè image của nhau). `make app-down` gỡ ba vai trò, giữ database. `make image-check` kiểm cả đường.
- Kịch bản đi trọn: `make demo-mot-don` (mục "Chạy lát mỏng" ở trên).

## Danh mục mẫu cho e2e website (`crm seed-web-fixture`, Task 218)

Bộ e2e của website ở nguồn CRM (`apps/storefront-crm`, `playwright.crm.config.ts`) cần đúng danh mục fixture của
website trong CRM, đúng id (UUID v5 của id fixture, website tự tính). Chỉ dev, test, staging: `CRM_ENV=production` →
thoát 2, không đọc tệp, không mở database.

```
# 1. Website xuất tệp (chỉ ghi tệp, không gọi gì)
cd apps/storefront-crm && npx jiti scripts/export-fixture-for-crm.ts --out /tmp/elimaz-fixture.json
# 2. CRM đã migrate và seed-dev (nhân viên có email ở tenant cần seed); chạy bằng chủ bảng. Biến bắt buộc như vai trò
#    migrate: CRM_ENV (dev|test|staging), DATABASE_URL, DATABASE_OWNER_URL (cùng biến của docker/compose.dev.yml)
CRM_ROLE=migrate go run ./cmd/crm seed-web-fixture --file /tmp/elimaz-fixture.json --staff-email <email nhân viên>
# in (lần đầu, tệp mẫu 27/11): seed-web-fixture: tenant <mã>; tạo admin_unit 4, attribute 7, attribute_value 11,
#   category 6, coupon 1, product 9, variant 39; sửa stock 38; ảnh chưa seed: 19
# chạy lại cùng tệp: seed-web-fixture: tenant <mã>; tạo 0; sửa 0; ảnh chưa seed: 19
```

- Ghi một transaction qua public API (danh mục, thuộc tính, mẫu, biến thể, phân loại, mã giảm, tồn, địa giới thử);
  lỗi giữa chừng → không ghi gì. Người làm của audit là nhân viên `--staff-email`; tenant là tenant của nhân viên đó;
  mẫu thuộc người bán mặc định của tenant (người bán đường web dùng), `seller.id` của tệp chỉ để kiểm.
- Chạy lại cùng tệp: `tạo 0; sửa 0`. Tệp đã sửa giá, tồn (ca WB02): sửa đúng phần đổi, phát `price.changed`,
  `stock.changed` như nhân viên sửa. Tồn đặt **tuyệt đối**: số có thể bán ở kho MAIN = `stock` của tệp (phiếu điều
  chỉnh "seed-web-fixture"); giữ hàng của đơn cũ không bị nhả. Mã giảm còn đúng `usageLimit` lượt sau mỗi lần seed
  (số lượt tối đa = `usageLimit` + số đã dùng).
- Thoát 2: production, sai cách gọi, không phải `CRM_ROLE=migrate`, tệp sai (version ≠ 1, id không phải UUID v5 dưới
  `namespace`, tham chiếu lạ, sku/mã trùng, giá ≤ 0, tồn âm…). Thoát 1: lỗi database, mã địa giới thử trùng đơn vị đã
  có khác tên (`customer: mã đơn vị hành chính đã có…`), dữ liệu cùng id đã khác ở chỗ không sửa được (mã mẫu) → dùng
  database mới.
- Bộ đệm địa giới của web giữ 1 ngày: seed trước khi bật `api`, hoặc xóa khóa địa giới ở `valkey-cache` của máy e2e.
- Ngày tạo của mẫu mới = 2026-01-01 00:00 UTC + `position` giây (sắp xếp «Mới nhất» theo tệp; Task 511). Mẫu đã có
  từ lần seed trước giữ ngày tạo cũ (catalog không sửa ngày tạo): cần đúng thứ tự thì dùng database mới.
- Hãng giao hàng trên web cho checkout e2e (Task 511): thêm `--web-carrier "Hãng giao hàng A"` (tùy chọn
  `--web-carrier-fee 30000`, mặc định 30000, 0–500000). Lệnh bật tài khoản hãng giả `web-e2e` (adapter `fake`) ở kho
  MAIN đúng tên, hiện trên web, là ưu tiên, phí dự phòng = phí; ghi mã địa giới thử của tệp cho hãng giả (mã hãng =
  mã CRM). In thêm `sửa carrier_account 1, carrier_location 4, web_carrier_settings 1` lần đầu; chạy lại 0. Để báo
  phí đúng 30.000 kèm tên hãng: chạy `tools/fakecarrier` với `FAKECARRIER_QUOTE_FEE=30000` và đặt `FAKECARRIER_URL`
  cho `api` (và `worker`); hãng giả không chạy thì web chỉ có phí ước tính 30.000 không tên hãng.
- Nhiều hãng (Task 669; price-review của website chọn "Hãng giao hàng B"): lặp cờ, `--web-carrier "Hãng giao hàng A"
  --web-carrier "Hãng giao hàng B"` (tối đa 5, không trùng tên). Hãng đầu như trên (ưu tiên, phí dự phòng, tài khoản
  `web-e2e`); hãng sau là tài khoản hãng giả riêng `web-e2e-2`, `web-e2e-3`… hiện trên web, không ưu tiên. Thêm B vào
  database đã seed chỉ A: in `sửa carrier_account 1`. Hãng giả báo cùng một phí cố định cho mọi tài khoản
  (`FAKECARRIER_QUOTE_FEE`), nên B cũng 30.000 (fixture website ghi 45.000; test price-review không kiểm phí của B).
  Bỏ một hãng khỏi cờ không ẩn tài khoản đó (seed chỉ thêm, sửa): cần ẩn thì tắt ở màn "Hãng trên website".
- Chưa làm (tệp task 218, 511): ảnh sản phẩm (cần kho tệp và worker xử lý ảnh); giữ thứ tự biến thể của fixture (CRM
  chưa có thứ tự biến thể do nhân viên đặt; web và màn hình nhân viên cùng xếp theo thứ tự tạo).

## Cập nhật danh mục tỉnh, xã khi địa giới đổi

Danh mục nằm trong bảng `customer.admin_units`, chỉ migration ghi. Nguồn: dịch vụ công khai của Cục Thống kê
`https://danhmuchanhchinh.nso.gov.vn/DMDVHC.asmx`, hai lệnh `DanhMucTinh` và `DanhMucPhuongXa`, tham số `DenNgay` dạng
`ngày/tháng/năm`. Tệp đang dùng: `data/admin-units/2026-12-27.csv` (34 tỉnh, 3.321 xã).

1. Lấy hai danh sách ở ngày cần, lập tệp `data/admin-units/<ngày>.csv` cột `code,level,parent_code,name`. Mã giữ đủ số 0
   ở đầu; gộp khoảng trắng và dấu xuống dòng thừa trong tên; nháy cong đổi thành nháy thẳng.
2. So tệp mới với tệp cũ (`git diff --no-index`): mỗi dòng khác phải có nghị quyết tương ứng.
3. Sinh migration số mới, `-source` khác mọi lần trước (mã của nguồn cũ không còn trong tệp sẽ thành ngừng dùng):

```
go run ./tools/adminunits -in data/admin-units/2026-12-27.csv -out migrations/<số mới>_admin_units_data.sql \
  -source "Cục Thống kê, danhmuchanhchinh.nso.gov.vn, 27/12/2026" -effective-from 2026-12-27
# in: 34 tỉnh, 3321 xã
```

4. Sau deploy: sinh lại tệp địa chỉ SPX tự lập nếu đang dùng (`docs/carriers/spx.md`, mục "Địa chỉ và địa giới"), rồi
   đồng bộ lại địa giới của từng hãng vận chuyển (Cài đặt → Đơn hàng và vận chuyển) và xem danh sách chưa khớp. Bộ đệm địa giới của web giữ
   1 ngày.

5. Địa chỉ cũ: `customer.old_admin_units` (địa giới trước 01/07/2025, không đổi nữa) và `customer.admin_unit_successors`
   (xã cũ → xã hiện hành). Xã hiện hành nào bị thay thì thêm vào cùng migration các dòng xã cũ → xã thay nó; thiếu thì
   nhân viên chọn xã cũ đó không thấy xã mới. `TestOldAdminUnitsData` báo khi có xã hiện hành chưa có xã cũ nào.
   Tệp đang dùng: `data/admin-units/cu-2025-06-30.csv`, dựng từ bảng chuyển đổi 01/07/2025 ở repo công khai
   `sunshine-tech/VietnamProvinces` (tệp `BangChuyendoiĐVHCmoi_cu_khong_merge.csv`), đã sửa 3 mã xã gõ trùng (Đặng Xá
   00556, Mỹ Hưng 01651, Phú Thịnh 02482), 2 dòng ghi sai tỉnh (Tân An, Hà Tiên), thêm 5 huyện đảo không có xã.

Xã ngừng dùng vẫn ở trong bảng để đơn, khách cũ hiện tên; lưu địa chỉ mới bằng mã đó bị từ chối. Đường lui: sinh
migration mới từ tệp CSV cũ.

## Nhập dữ liệu website đêm mở (`crm import-website-data`, Task 467)

Nhập một lần dữ liệu admin cũ của website (chiến dịch giảm giá, banner trang chủ kèm ảnh, bộ phối, góp ý, cài đặt quà
sinh nhật, tạm dừng nhận đơn web, hãng trên web) vào một tenant CRM. Đầu vào là thư mục `admin-export-<giờ>/` do
website xuất (`node scripts/export-admin-data-for-crm.ts --out-dir <thư mục ngoài repo>`, Task 466; data.json
`version` 1). Không đọc Nhanh, không gọi website. **Hồ sơ sinh nhật không nhập ở đây** (website
`scripts/import-birthdays-to-crm.ts`); `unmatched.json` chỉ được đếm, không nhập.

1. Chép thư mục xuất lên máy chủ (thư mục 0700: có SĐT, nội dung góp ý), gắn vào container worker chỉ đọc.
2. Chạy khô (cùng đường trong một transaction rồi lùi; không tải ảnh, chỉ kiểm tệp ảnh tại máy):

```sh
docker compose -f /srv/crm/compose.prod.yml --env-file /srv/crm/crm.env exec -T crm-worker \
  /crm import-website-data --dir /import/admin-export-<giờ> --tenant <mã tenant UUID> --dry-run
# import-website-data: CHẠY KHÔ (đã lùi, không ghi gì), tenant <mã>
# loại                   thêm  bỏ qua   lỗi
# góp ý                    20       0     0
# …
# - chiến dịch: <mã> đang bật trên website → nhập ở tạm dừng: xem trước rồi bật lại
```

3. Đọc từng dòng «lỗi»: mẫu chưa có trong CRM, danh mục không khớp đúng một danh mục theo đường tên, ảnh banner hỏng,
   ảnh bộ phối là ảnh riêng SKU, hãng không có tài khoản đang hoạt động… Sửa dữ liệu CRM (hay xuất lại ở website) rồi
   chạy khô lại tới khi chỉ còn lỗi đã chấp nhận.
4. Chạy thật: thay `--dry-run` bằng `--apply` (tuỳ chọn `--image-wait 3m`). Phải chạy trong container **worker**
   (`CRM_ROLE=worker`: có S3_*; vai trò khác thoát 2 «--apply cần kho tệp»), và tiến trình worker phải đang chạy để
   xử lý ảnh banner (`file.process`). Mỗi loại một transaction (thứ tự khóa ADR-46); một bản ghi lỗi không làm hỏng
   bản ghi khác; ảnh banner hỏng chỉ làm banner đó lỗi.
5. Chạy lại bao nhiêu lần cũng được: khóa là `id` của website (chiến dịch, banner, bộ phối, góp ý); cài đặt so giá trị
   trước khi ghi; nhân viên CRM đã lưu khác thì giữ của CRM. Lần hai in toàn «bỏ qua», 0 thêm.

Mã thoát: 0 xong không lỗi; 1 có bản ghi lỗi (xem bảng) hay database lỗi; 2 sai cờ, thư mục, `version` lạ, tenant
không có, `--apply` không có kho tệp. Bảng và log chỉ có số, mã, lý do (không SĐT, tên, nội dung góp ý). Chiến dịch
đang bật trên website nhập ở **tạm dừng** (chủ shop OK 27/11): nhân viên xem trước rồi bật lại trên màn Chiến dịch.
Không chuyển yêu cầu đơn cũ, nhật ký cũ. Đường lui: dữ liệu đã nhập là dữ liệu thường của CRM (sửa, xóa trên màn hình;
audit `actor_type = 'system'`, `actor_id` là mã cố định của `import-website-data`). Chạy thật trên máy chủ: M7 (chưa
chạy; Task 467 chỉ chạy khô trên database thử riêng, xem `docs/tasks/task-467.md`).

## Sổ tay đêm mở cho website (Task M5-38; chạy ở M7, mỗi bước một OK riêng của chủ shop)

Website (`apps/storefront`, nhánh `crm/m5`; gỡ Nhanh ở nhánh `crm/remove-nhanh`, Task 222) chuyển từ Nhanh sang CRM.
Mọi bước chạy theo thứ tự, **mỗi bước cần OK riêng** trong chat; chưa ai chạy thật trên production (M5 chỉ chạy trên
máy dev và bản thử). Bước 2–5 nằm trong bước 2–3 của sổ đêm mở M7 (kế hoạch M7, M7-25, M7-31); flash sale (đợt 2 của
M5) không thuộc đêm mở. Tệp nào có SĐT (mã quà, dữ liệu admin): để ngoài repo, quyền 0600/0700, xóa sau khi nhập,
không dán vào chat.

| # | Việc | Lệnh / nơi làm | Kiểm xong | Đường lùi |
|---|---|---|---|---|
| 1 | Tạo khóa dịch vụ thật của website | Màn "Khóa cho website" trên CRM production (quyền `web.*` cần dùng, CIDR = IP máy website). Khóa hiện **một lần**: chủ shop tự dán vào `CRM_SERVICE_KEY` của website trên Coolify (Claude không xem, không dán). `crm service-key` chỉ chạy dev/test/staging | Website gọi `GET /api/v1/web/catalog/products` được 200; khóa sai → 401 | Thu hồi khóa trên màn (hết hiệu lực ≤ 5 s), tạo khóa mới |
| 2 | Chuyển mã quà sinh nhật còn hạn | Trên máy website: `node scripts/export-birthday-codes.ts > /safe/birthday-codes.json` → `CRM_API_URL=… CRM_SERVICE_KEY=… node scripts/import-birthday-codes-to-crm.ts --dry-run /safe/birthday-codes.json` → đọc số lô, xung đột → cùng lệnh `--apply` | `--apply` lần hai: mọi mã «bỏ qua», 0 xung đột; một mã thử dùng được trên CRM | Mã đã nhập là mã thường của CRM: tắt trên màn Mã giảm giá; chạy lại vô hại |
| 3 | Đổi mã Nhanh sang mã CRM trong dữ liệu riêng của website (yêu thích, đánh giá) | `CRM_API_URL=… CRM_SERVICE_KEY=… node scripts/crm-id-map.ts --out /safe/crm-id-map.json` (in mọi dòng Nhanh không khớp) → **dừng website** → `node scripts/apply-crm-id-map.ts --dry-run --map /safe/crm-id-map.json` → `--apply` (tự chép `engagement.sqlite.bak-crm-id-map-<giờ>`) | Chạy lại `--dry-run`: 0 dòng đổi; số «SKU missing» đã được chấp nhận | Dừng website, đặt bản `.bak-crm-id-map-<giờ>` vào chỗ `engagement.sqlite` |
| 4 | Deploy website nguồn CRM | Cherry-pick đúng các commit đã duyệt của `crm/m5` lên `origin/main` (luật deploy của website), `COMMERCE_SOURCE=crm` trên Coolify; tên miền `web-api.<tên miền>` (Cloudflare, WAF chỉ IP máy website, không Access; cổng gốc của `crm-api` không gọi được từ ngoài Cloudflare, vì CIDR của khóa đọc IP từ `Cf-Connecting-Ip`) | Live: danh mục, giá, tồn khớp CRM; **một đơn thử** hiện ở CRM trạng thái "Mới", nguồn Website; trang tra đơn hiện đúng trạng thái; hủy đơn thử | Deploy lại bản trước trên Coolify (`COMMERCE_SOURCE=nhanh` còn chạy tới khi bước 6 xong); đơn đã vào CRM giữ lại, nhân viên xử lý tay |
| 5 | Chuyển dữ liệu admin (Task 450) | Đóng băng admin (nhân viên không sửa từ giờ chốt) → website `node scripts/export-admin-data-for-crm.ts --out-dir /safe/…` (M5-54) → `crm import-website-data --dry-run` (mục "Nhập dữ liệu website đêm mở" ở trên; song song bước 2 của sổ đêm mở M7) → `--apply` (bước 3 của sổ M7) | Bảng `--apply` lần hai toàn «bỏ qua»; nhân viên xem trước rồi bật lại từng chiến dịch (nhập ở tạm dừng); banner, bộ phối hiện đúng trên website thử | Dữ liệu nhập là dữ liệu thường của CRM (sửa, xóa trên màn); admin vẫn mở **chỉ để xem** làm đường lùi tới bước 7 của sổ M7 (mở bán), rồi mới tắt admin |
| 6 | Gỡ Nhanh khỏi website | Deploy nhánh `crm/remove-nhanh` (M5-39, Task 222) khi bước 1–5 ổn ít nhất một ngày bán; cherry-pick đúng commit đã duyệt | `COMMERCE_SOURCE` chỉ còn `crm`/`fixture`; đơn cũ nguồn `nhanh` vẫn xem được | Deploy lại bản của bước 4 |

Trước đêm mở phải xong (chờ server thử của hệ mới, `docs/nghiem-thu/m5.md`): bước 1–4 chạy một lần trên bản thử với
khóa dịch vụ bản thử; nhân viên chạy các ca V của M5 trên bản thử.

## Đọc cảnh báo và việc phải làm (Task 19, Task 20)

Cảnh báo đến Telegram: `urgent` vào kênh gấp, nhắc lại mỗi 30 phút khi còn; `normal` vào kênh thường, cùng key 10 phút
một lần. Văn bản chỉ có tên luật, số, mã việc, dấu vân tay; không có dữ liệu cá nhân. Mọi cảnh báo cũng nằm trong
`GET /api/v1/platform/health` (quyền `platform.health.read`). Tóm tắt sức khỏe gửi 08:00 mỗi ngày.

| Key | Mức | Nghĩa | Việc phải làm |
|---|---|---|---|
| `queue-lag` | urgent | Việc tới hạn chờ quá 60 s | Xem `worker-heartbeat` còn không; `/health/deep` của worker; log worker theo `job_id` của việc lâu nhất; worker chết thì khởi động lại (việc dở tự về hàng chờ sau 90 s). Kéo dài dù worker sống: đo câu nhận việc (Task 22, phát hiện `ClaimJobs`). |
| `dead:<kind>` | normal | Việc hết lượt thử (8 lần) hay lỗi vĩnh viễn | Đọc `last_error` qua `GET /api/v1/platform/jobs?status=dead`; sửa nguyên nhân rồi `POST /api/v1/platform/jobs/{id}/retry` (kèm `Idempotency-Key`); việc không còn cần thì `…/abandon`. |
| `in-doubt:<kind>` | normal | Lệnh ra ngoài không chắc đã gửi, quá 120 s | **Không gửi lại mù.** Kiểm phía bên ngoài (Meta, hãng) xem lệnh đã tới chưa: đã tới thì `abandon`; chưa tới thì `retry`. |
| `spool` | urgent | ingest còn tệp tạm webhook quá 5 phút | Database không nhận ghi: xem `/health/ready` của ingest, kết nối PostgreSQL, chỗ trống đĩa. Tệp tạm tự đẩy vào khi database trở lại; không xóa tay thư mục spool. |
| `listen-down` | urgent | Mất kết nối `LISTEN` quá 2 phút | Realtime và đánh thức worker chậm lại (worker vẫn quét theo nhịp). Khởi động lại tiến trình báo lỗi; kiểm `max_connections`. |
| `ingest-heartbeat`, `api-heartbeat`, `worker-heartbeat` | urgent | Không có nhịp sống, hoặc cũ quá hạn | Tiến trình chết hoặc treo: `docker compose ps`, log của vai trò đó; khởi động lại. |
| `heartbeat-ping` | normal | Gửi nhịp sống ra ngoài lỗi 5 phút liền | Kiểm mạng ra ngoài và URL nhận nhịp sống (`HEARTBEAT_URL`); nơi nhận sẽ tự báo nếu kéo dài. |
| `disk:<tiến trình>` | urgent | Đĩa dùng trên 80% quá 2 phút | Dọn log cũ, ảnh tạm; xem `db-size`, `wal-size`; tăng ổ. |
| `hooks-attack` | normal | Có tin webhook sai chữ ký trong phút qua | Một vài tin: bỏ qua. Liên tục: kiểm luật giới hạn tần suất của Cloudflare cho `hooks`, khóa webhook có bị đổi phía hãng không. |
| `password-server:<tiến trình>:<phút>:<số>` | urgent | Vừa có người chạy `crm identity set-password` trên máy chủ | Hỏi chủ shop có phải người của shop làm không. Không phải: coi như máy chủ đã lộ, làm mục "Khi lộ secret", rồi đặt lại mật khẩu cho người bị đổi. Xem ai bị đổi: nhật ký, hành động "Đặt mật khẩu bằng lệnh trên máy chủ". |
| `wal-archive` | urgent | Đẩy WAL lên kho ngoài hỏng hoặc trễ quá 5 phút | Mất khả năng khôi phục tới phút gần nhất. Kiểm khóa S3, chỗ trống kho ngoài, log `wal-g` trong container postgres. |
| `wal-size` | normal | WAL trên máy quá 2 GiB | Thường đi kèm `wal-archive`; xử lý nó trước. |
| `backup-age`, `backup-verify` | urgent | Mục "Sao lưu theo lịch" ở trên | Như đã ghi ở mục đó. |
| `file-sync-age` | urgent | Một bucket quá 90 phút không có lần chép tốt sang kho ngoài | Mục "Chép tệp sang kho ngoài" ở trên. |
| `file-sync-failed`, `file-sync-mismatch` | normal | Lần chép gần nhất lỗi; đối chiếu thấy kho ngoài thiếu tệp | Như trên; không xóa, không ghi đè gì ở kho ngoài. |
| `db-size` | urgent | Database quá 80% ngân sách đĩa | Xem bảng lớn nhất; `jobs` cũ (hạn giữ 30 ngày); tăng ổ. |
| `long-tx` | normal | Transaction mở quá 5 phút | `SELECT pid, now()-xact_start, state, query_id FROM pg_stat_activity ORDER BY 2 DESC`; tìm nơi gọi theo `trace_id`; `pg_terminate_backend(pid)` nếu treo. |
| `lock-wait` | normal | Có phiên chờ khóa quá 5 s | `pg_blocking_pids`; đối chiếu bảng thứ tự khóa (`docs/adr/0046-thu-tu-khoa.md`). |
| `jobs-dead-tuples` | normal | Bảng `jobs` quá 50.000 dòng chết | Autovacuum không theo kịp (bảng này tự dọn ở khoảng 5% dòng chết, migration 0920): `VACUUM (VERBOSE) platform.jobs`; xem `long-tx` (transaction dài chặn vacuum). |
| `pg-connections` | normal | Kết nối đang bận của ứng dụng (không đếm kết nối rảnh trong pool) quá 70% ngân sách | Kiểm `DB_MAX_CONNS` từng vai trò (ngân sách ADR-42); tìm rò kết nối qua `pg_stat_activity` (`usename`, `client_addr`, `state`, `backend_start`). |
| `slow-query` | normal | Câu có trung bình trên 500 ms, từ 100 lần gọi | Tra `query_id` trong `pg_stat_statements`; `EXPLAIN (ANALYZE, BUFFERS)`; thêm index bằng migration mới. |
| `new-error:<vân tay>` | normal | Loại lỗi ứng dụng mới | Đọc nhóm lỗi trong `platform.error_events` theo dấu vân tay; mở dấu vết theo `trace_id` của lần gặp đầu. |
| `error-spike` | normal | Quá 50 lỗi trong 5 phút | Thường là phụ thuộc ngoài hỏng hay deploy lỗi; nếu ngay sau deploy: lùi bản (mục dưới). |

Kiểm từ ngoài (`scripts/external-probe`, hai nơi, một nơi không thuộc Cloudflare) báo riêng khi `/health/ready` hay
`/health/deep` không trả lời: máy chủ, tunnel, hoặc cả ba vai trò đều chết — cảnh báo bên trong khi đó không gửi được.

## Hộp chat Facebook và màn Live (M4; Task M4-42)

Kênh Facebook chỉ bật khi vai trò có `META_APP_SECRET` (và `FIELD_ENC_KEYS` cho token Page). Mọi việc dưới đây làm
trên màn hình (`/settings/channels`, `/inbox`, `/live`) bằng tài khoản có quyền `channel.manage` trừ khi ghi khác. **Chờ server thử
của hệ mới:** các bước có Meta thật (kết nối Page thật, live thật) chưa chạy trên staging (Task 181); lệnh dưới đây đã
kiểm với máy chủ Meta giả `tools/fakegraph` và test của gói.

### Cảnh báo của M4

Văn bản chỉ có tên Page (công khai), kênh, mã tài khoản hay mã phiên; không token, không nội dung tin.

| Key | Mức | Nghĩa | Việc phải làm |
|---|---|---|---|
| `channel-auth:<tài khoản>` | urgent | Token Page hết hiệu lực hoặc mất quyền (Meta trả lỗi 190/10/200, kiểm sức khỏe thấy mất quyền). Tin vẫn nhận, chưa gửi được; Page ở `degraded` | Quản trị Page **kết nối lại Page** (mục dưới). Nếu do đổi mật khẩu Facebook hay gỡ app: kết nối lại bằng người còn quyền quản trị Page. |
| `channel-fields:<tài khoản>` | normal | Page thiếu trường webhook đã đăng ký; CRM đã tự đăng ký lại | Không cần làm gì nếu không lặp lại. Lặp lại: kiểm trang app Meta (11 trường webhook) và quyền của token (kết nối lại). |
| `channel-subscribe:<tài khoản>` | urgent | Lệnh đăng ký nhận tin cho Page thất bại hẳn (sau khi kết nối) | Page không nhận tin mới. Bấm "Kiểm tra kết nối" (`POST /api/v1/channels/{id}/health-check`); vẫn lỗi → kết nối lại Page; vẫn lỗi → xem `last_error` của lệnh `command.fb.subscribe_page` (`GET /api/v1/platform/jobs?status=dead`). |
| `webhook-silence:<tài khoản>` | urgent | Trong giờ bán, Page không nhận sự kiện nào từ Meta hơn 30 phút; CRM đã tự đăng ký lại và hỏi bù tin, comment | Xem trang trạng thái của Meta (sự cố toàn cầu?); xem `/health/ready` của `ingest`, tunnel Cloudflare cho `hooks`; thử nhắn Page bằng một tài khoản thật. Tin bị lỡ được hỏi bù tự động (`TestBackfill_Dedupe`). |
| `meta-policy:<tài khoản>` | urgent | Meta báo vi phạm chính sách nhắn tin (`messaging_policy_enforcement`) | Dừng gửi tự động (tắt tự trả lời, chào, nhắc theo dõi ở `/settings/pages/<Page>`); đọc thư của Meta trong Business Suite; xử lý trong 7 ngày (không xử lý có thể bị chặn gửi). Báo chủ shop. |
| `live-source:<phiên>` | normal | Luồng comment trực tiếp (SSE) của Meta hỏng; CRM đã chuyển sang hỏi định kỳ mỗi 2 s, tự thử lại luồng | Không cần làm gì trong phiên; comment vẫn về (chậm hơn vài giây). Sau phiên: nếu lặp lại nhiều phiên, đặt `source_mode = poll` cho Page. |
| `live-missing:<phiên>` | normal | Đối chiếu cuối phiên: CRM có ít comment hơn số Meta đếm; phần thiếu đã được điền | Mở phiên trên `/live`, soát các comment vừa điền xem có ai đặt hàng chưa được chốt. Thiếu nhiều lần liền: báo kỹ thuật (luồng và hỏi định kỳ cùng lỡ). |
| `graph-version` | normal | Phiên bản Graph API đang dùng (`META_GRAPH_VERSION`) còn dưới 180 ngày là hết hạn | Kỹ thuật: nâng `META_GRAPH_VERSION`, `META_GRAPH_VERSION_EXPIRES`, chạy lại test hợp đồng (`channeltest.RunContract`) với máy chủ Meta giả, deploy trước hạn. |
| `send-mode:<tài khoản>` | normal | Page vừa chuyển từ chỉ xem sang **gửi thật** | Xác nhận đúng là chủ shop chủ động bật (audit `channel.send_mode`). Không phải → tắt ngay (mục dưới) và đổi mật khẩu tài khoản đã bật. |
| `data-use-checkup:<hạn>` | normal | Hạn "Data Use Checkup" hằng năm của app Meta (`META_DATA_USE_CHECKUP_DUE`) còn ≤ 30 ngày; nhắc lại 7 ngày một lần | Chủ shop vào trang app Meta → App Review → Data Use Checkup, xác nhận các quyền; xong thì đặt hạn năm sau vào `META_DATA_USE_CHECKUP_DUE`. Quá hạn: app bị hạn chế quyền. |

Lệnh gửi ra ngoài của M4 (`command.fb.send_message`, `command.fb.reply_comment`, `command.fb.private_reply`, `command.fb.hide_comment` và các lệnh `command.fb.auto_*`) dùng chung cảnh
báo `in-doubt:<kind>` và `dead:<kind>` của M0 ở bảng trên.

### Kết nối lại Page

1. `/settings/channels` → Page cần kết nối lại → "Kết nối lại" (hoặc "Kết nối Page" nếu đã ngắt): đăng nhập Facebook bằng người có
   quyền quản trị Page, chọn đúng Page, cấp đủ quyền được hỏi.
2. CRM thay token (mã hóa bằng khóa đầu của `FIELD_ENC_KEYS`), đăng ký lại 11 trường webhook, chuyển Page về `active`.
   Lịch sử hội thoại giữ nguyên; chế độ gửi giữ nguyên như trước khi hỏng.
3. Kiểm: "Kiểm tra kết nối" xanh; nhắn thử Page từ một tài khoản thật, tin hiện trên `/inbox` trong vài giây.
4. Page "đã kết nối ở shop khác": Page đó đang gắn với tenant khác, ngắt ở tenant kia trước.

### Bật, tắt chế độ chỉ xem

- Page mới kết nối luôn ở **chỉ xem** (`read_only`): nhận tin, comment; không gửi gì ra ngoài, kể cả tự động.
- Bật gửi thật: `/settings/channels` → Page → "Chế độ gửi" → "Gửi thật" (`PUT /api/v1/channels/{id}/send-mode`, cần `Idempotency-Key`,
  kèm `version`). Cảnh báo `send-mode` được gửi. Chỉ bật khi app đã có quyền (App Review / Standard Access, Task 181).
- Tắt (về chỉ xem) khi: Meta cảnh báo chính sách, nghi gửi nhầm hàng loạt, đổi người quản trị. Có hiệu lực ngay với lệnh
  chưa gửi (lệnh đang chờ bị từ chối `read_only`, không gửi trễ).

### Tin "không rõ đã gửi" và "chưa gửi được"

- Lệnh gửi có hạn 3 phút: quá hạn mà chưa gửi → tin "chưa gửi được" (không bao giờ gửi trễ). Nhân viên bấm "Gửi lại"
  (`POST /api/v1/messages/{id}/resend`) hoặc "Bỏ" (`…/discard`).
- Mạng treo sau khi Meta có thể đã nhận → tin **"không rõ đã gửi"** (`in_doubt`): CRM chờ echo của Meta 60 s; echo về thì
  tự gộp thành "đã gửi". Sau 60 s màn hình hỏi nhân viên. **Không gửi lại mù:** mở hội thoại trên Business Suite (hoặc
  Messenger của Page) xem tin đã tới khách chưa; đã tới → "Bỏ" (giữ một bản, echo về sau vẫn gộp); chưa tới → "Gửi lại".
- Trả lời comment, nhắn riêng comment "không rõ": CRM tự tra Meta (`lookup`) trước khi hỏi; nhắn riêng chỉ được một lần
  mỗi comment, nên "Bỏ" mở khóa lại cho lần nhắn sau.
- Tin **tự động** (tin chào, tự trả lời comment, tự nhắn riêng, nhắc theo dõi) không rõ đã gửi hay quá hạn 5 phút: CRM
  tự bỏ (trạng thái "đã bỏ", lý do `auto_dropped`; tin riêng không rõ là `auto_unknown` và vẫn tính là đã nhắn riêng; lượt quy tắc `dropped`), không hỏi nhân viên, không gửi lại (04 mục
  5.3). Muốn chắc khách đã nhận: xem hội thoại trên Business Suite, nhắn tay nếu cần.

### Theo dõi live bằng tay khi không tự nhận

CRM tự nhận phiên live qua webhook (`live_videos`) và hỏi định kỳ danh sách video của Page. Phiên không hiện trên `/live`
sau 1 phút từ lúc phát:

1. `/live` → "Theo dõi bằng tay" → dán mã video hoặc đường dẫn video live của Page (`POST /api/v1/channels/{id}/live-sessions`).
2. Comment từ lúc đó về qua luồng của Meta hoặc hỏi định kỳ; comment trước đó được đọc bù.
3. Hết live: phiên tự kết thúc khi Meta báo; không thì "Kết thúc" (`POST /api/v1/live-sessions/{id}/end`) — CRM chạy đối
  chiếu cuối phiên một lần (cảnh báo `live-missing` nếu thiếu).
4. Worker giữ luồng bị khởi động lại giữa phiên: worker khác nhận lại trong 15 s, đọc bù phần lỡ; không cần làm gì.

### Đổi khóa `FIELD_ENC_KEYS` với token Page

Theo mục "Đổi khóa mã hóa trường" ở dưới; **một khóa dùng chung** cho M3 (khóa API hãng), M4 (token Page), M7. Riêng
token Page:

1. Thêm khóa mới lên đầu danh sách, giữ khóa cũ; đặt cho `api`, `worker` (và `ingest` nếu có biến), khởi động lại.
2. Ghi lại token Page bằng khóa mới: chưa có việc tự ghi lại (ghi ở `docs/tasks/task-182.md`), nên **kết nối lại từng
   Page** (mục trên); token mới luôn mã hóa bằng khóa đầu. Kiểm còn token khóa cũ (chạy bằng `crm_app`, trong ngữ cảnh
   tenant):
   ```sql
   BEGIN; SELECT set_config('app.tenant_id', '<mã tenant>', true);
   SELECT id, name FROM channel.channel_accounts WHERE credential_kid = '<key_id cũ>'; COMMIT;
   ```
3. Hết dòng (ở mọi tenant, và khóa API hãng của M3 cũng đã ghi lại) mới bỏ khóa cũ. Bỏ sớm: Page báo `channel-auth`,
   kết nối lại là hết.

### Yêu cầu xóa dữ liệu của Meta

- Người dùng Facebook gỡ app hoặc yêu cầu xóa → Meta gọi `POST /hooks/facebook/data-deletion` (ký `signed_request`
  bằng App Secret). `ingest` kiểm chữ ký, ghi yêu cầu (theo băm `user_id`), trả mã xác nhận và đường dẫn trang trạng thái
  `GET /hooks/facebook/data-deletion/status/<mã>`.
- Worker (lịch `platform.data_deletion`) xóa dữ liệu đăng nhập Facebook của người đó (phiên OAuth, danh tính người dùng
  app) ở **mọi** tenant, rồi trạng thái thành "đã xong". Tin nhắn khách gửi Page **không** thuộc yêu cầu này (là dữ liệu
  của Page, không phải của người dùng app); khách đòi xóa hội thoại thì xử lý như yêu cầu xóa dữ liệu khách của M2.
- Kiểm: yêu cầu kẹt chưa xong quá 1 ngày → xem lệnh `dead` của lịch `platform.data_deletion`; sửa nguyên nhân rồi
  `retry`. Không xóa tay dòng yêu cầu (là bằng chứng đã xử lý cho Meta).

## Báo cáo và tệp xuất Excel (M6; Task M6-21)

Báo cáo đọc dữ liệu bằng transaction chỉ đọc của `crm_app`, không có bảng tổng hợp (ADR-20). Xem tại chỗ chạy trong
`api` (tối đa `REPORT_API_SLOTS` báo cáo cùng lúc mỗi tiến trình, hạn `REPORT_INTERACTIVE_TIMEOUT`); quá hạn hay hết
chỗ thì màn hình tự tạo **lần chạy nền** (`reporting.report_runs` + lệnh `command.report_run`) do `worker` chạy. Mọi lần
xuất Excel đều chạy nền; tệp nằm ở bucket `crm-exports` (mục "Kho tệp xuất crm-exports"). **Chờ server thử của hệ mới:**
các bước dưới chưa chạy trên staging; SQL đã chạy trên database thử của máy dev (kết quả trích dưới mỗi lệnh).

### Cảnh báo của M6

Không có luật cảnh báo riêng: M6 dùng hai luật chung `dead:<kind>`, `in-doubt:<kind>` (mục "Đọc cảnh báo và việc phải
làm"). Văn bản chỉ có loại việc và mã việc; không có tham số báo cáo, không có SĐT.

| Key | Nghĩa | Việc phải làm |
|---|---|---|
| `dead:command.report_run` | Một lần chạy nền lỗi đủ 8 lượt (lỗi database lặp lại, kho tệp không ghi được). Lần chạy đã thành `failed` (`error`), người tạo thấy "Lỗi" ở màn Tệp xuất | Đọc `last_error` (`GET /api/v1/platform/jobs?status=dead`). Kho tệp lỗi: xem mục "Kho tệp xuất crm-exports" (bucket, chính sách của `crm-app`). Sửa xong thì `…/abandon` việc đó (retry không làm gì: lần chạy đã `failed`) và báo người tạo bấm xuất lại. |
| `in-doubt:command.report_run` | Worker chết giữa lúc chạy, lệnh quá 120 s chưa rõ | **Thường tự hết:** bộ tra lại đọc `report_runs` (`RunHandler.Lookup`): lần chạy còn `queued`/`running` → chạy lại (an toàn: khóa tệp theo mã băm nội dung, tệp mồ côi tự xóa theo hạn bucket); đã `ready`/`failed` → xong. Còn mãi: kiểm `worker` sống (`/health/deep`), database nối được; rồi `retry` (an toàn, khác lệnh gửi Meta/hãng). |
| `dead:reporting.stock_snapshot` | Chụp tồn hằng ngày (24:00 giờ Việt Nam) lỗi đủ 8 lượt cho một tenant | Đọc `last_error`; sửa nguyên nhân rồi `retry`. Không mất ngày: lượt sau (mỗi 15 phút) **tự bù tối đa 7 ngày thiếu mỗi lượt** (`SnapshotMaxDays`), ngày đã chụp không chụp lại (`UNIQUE (tenant_id, day)`). Khi chưa bù xong, báo cáo "Tồn ngày đã qua" của ngày thiếu trả 404 `no_snapshot` (màn hiện "Chưa có số tồn của ngày này"). |
| `dead:reporting.cleanup` | Lịch dọn mỗi giờ (lần chạy hết hạn → `expired`, xóa kết quả bảng sau 24 giờ, dòng sau 90 ngày) lỗi | Đọc `last_error`, sửa, `retry`. Chậm dọn không hở dữ liệu: tải tệp vẫn kiểm `expires_at` (410 sau hạn) và kho tự xóa theo tiền tố. |

### Chụp tồn có chạy đủ không

Chỉ số `stock_snapshot_lag_days` (theo tenant; 0 là đủ) ghi ở mỗi lượt chụp. Kiểm bằng SQL (chủ bảng, `psql`):

```sql
BEGIN; SELECT set_config('app.tenant_id', '<mã tenant>', true);
SELECT max(day) AS ngay_chup_cuoi, count(*) AS so_ngay FROM reporting.stock_snapshot_days;
ROLLBACK;
-- dev (database thử, tenant có 2 ngày chụp): 2026-11-27 | 2
```

`ngay_chup_cuoi` phải là hôm qua (giờ Việt Nam) sau 00:10. Cũ hơn mà không có `dead:reporting.stock_snapshot`: worker
không chạy lịch (xem `queue-lag`, `worker-heartbeat`).

### Lần chạy nền kẹt, người dùng hỏi "sao chưa xong"

```sql
BEGIN; SELECT set_config('app.tenant_id', '<mã tenant>', true);
SELECT report, format, status, reason, created_at, finished_at FROM reporting.report_runs
WHERE status IN ('queued', 'running') ORDER BY created_at LIMIT 20;
ROLLBACK;
-- dev (database thử, một lần chờ): stock | xlsx | queued |  | 2026-11-29 … |
```

- `queued` lâu: worker bận (tối đa `REPORT_WORKER_SLOTS` lần cùng lúc; hết chỗ thì chờ 15 s rồi thử lại, không tính
  lượt) hay worker ngừng. Lệnh hết hạn sau 1 giờ chờ → lần chạy `failed` (`busy`), màn hiện "Máy đang bận, thử lại sau".
- `failed` `too_heavy`: câu chạy quá `REPORT_BACKGROUND_TIMEOUT` hay kết quả bảng quá 5 MiB → người dùng thu hẹp kỳ.
- `failed` `forbidden`: người tạo bị khóa hay mất quyền giữa lúc chờ (kiểm lại quyền lúc chạy, đúng ý).
- Mỗi người tối đa `REPORT_MAX_PENDING_PER_USER` (5) lần đang chờ/chạy; lần thứ 6 nhận 429 `too_many_runs`.

### Tệp tạm đầy đĩa

Worker ghi tệp Excel vào `REPORT_TMP_DIR` (rỗng: thư mục tạm của hệ thống; trong `compose.prod.yml` là `tmpfs /tmp`
của container, tính vào `mem_limit` 512 MiB), tải lên kho rồi xóa ngay, kể cả khi lỗi. Tệp 200.000 dòng ~10 MB.

- Dấu hiệu: lần chạy `failed` `error` liên tiếp, `last_error` có `no space left on device`.
- Việc làm: xem `docker compose … exec crm-worker du -sh /tmp` (hay thư mục `REPORT_TMP_DIR`); tệp `report-*.xlsx` còn
  lại chỉ khi tiến trình bị giết giữa chừng — khởi động lại `crm-worker` (tmpfs được làm trống), lần chạy dở tự chạy lại
  qua tra lại. Đặt `REPORT_TMP_DIR` (đường dẫn tuyệt đối) lên một volume nếu cần chỗ lớn hơn.

### Đổi giới hạn chạy báo cáo (Q8)

Bốn biến môi trường, đặt trong tệp giá trị của máy chủ (`/srv/crm/crm.env`) rồi khởi động lại đúng vai trò:

| Biến | Vai trò | Mặc định | Cho phép | Khi nào đổi |
|---|---|---|---|---|
| `REPORT_API_SLOTS` | api | 2 | 1–8 | Mỗi chỗ là một kết nối của `api` (20 kết nối, ADR-42). Tăng chỉ khi lên đơn không chậm lúc nhiều người xem báo cáo |
| `REPORT_INTERACTIVE_TIMEOUT` | api | 30s | 1s–60s | Quá hạn thì tự chuyển chạy nền |
| `REPORT_WORKER_SLOTS` | worker | 2 | 1–8 | Giữ 6 trên 8 chỗ của worker cho tin nhắn và vận đơn |
| `REPORT_BACKGROUND_TIMEOUT` | worker | 60s | 1s–<75s | Worker từ chối khởi động nếu ≥ 75 s (hạn giữ chỗ 90 s của hàng đợi trừ thời gian ghi tệp) |

Khác: `REPORT_MAX_ROWS` (200.000), `REPORT_FILE_TTL` (168h), `CUSTOMER_EXPORT_TTL` (24h), `REPORT_LINK_TTL` (5m),
`REPORT_MAX_PENDING_PER_USER` (5). Sai miền giá trị thì vai trò không khởi động và in tên biến.

### Gán quyền báo cáo (gợi ý, `PUT /api/v1/identity/users/{id}/grants` hay màn Nhân viên)

| Vai trò | Quyền | Phạm vi |
|---|---|---|
| Chủ, Quản lý | `report.sales.read`, `report.inventory.read`, `report.export`, `report.exports.manage`, `customer.export` | toàn shop (`all`) |
| Kế toán | `report.sales.read`, `report.export` | toàn shop |
| Sale | `report.sales.read` | theo Page được giao (chỉ thấy đơn của Page đó; đơn web, nhập tay chỉ người toàn shop thấy) |
| Kho | `report.inventory.read` | theo kho được giao |

`customer.export` (danh sách khách có SĐT) chỉ Chủ, Quản lý (H11; Claude chốt thay chủ shop 27/11); quyền này, `report.export`,
`report.exports.manage` chỉ có hiệu lực ở phạm vi toàn shop. Vai trò mẫu ở `docs/quyen.md` đã đúng bảng trên.

### Ai đã xuất danh sách khách (PQ06)

Ba bước đều ghi `identity.audit_logs`: `customer.export_requested` (người bấm), `customer.export_ready` (worker), mỗi lần
tải `customer.export_downloaded`. Báo cáo khác: `report.run_requested`, `report.export_ready`, `report.file_downloaded`.
Nhật ký chỉ có mã lần chạy và bộ lọc (không chữ tự do), không có SĐT hay tên khách.

```sql
BEGIN; SELECT set_config('app.tenant_id', '<mã tenant>', true);
SELECT created_at, actor_type, actor_id, action, entity_id FROM identity.audit_logs
WHERE action LIKE 'customer.export%' ORDER BY created_at DESC LIMIT 50;
ROLLBACK;
-- dev (database thử): 2026-11-29 … | staff | <mã nhân viên> | customer.export_requested | <mã lần chạy>
```

### Đưa M6 lên máy thử / máy thật

Thứ tự `migrate` → `worker` → `api`, ngoài khung giờ live (migration `0601`–`0606` chỉ thêm). Trước khi bật tệp xuất:
làm bước "Máy thử / máy thật" của mục "Kho tệp xuất crm-exports" (bucket, luật `reports/` 7 ngày, `customers/` 1 ngày).
Sau deploy: gán quyền theo bảng trên; mở Tổng quan; xuất thử một tệp nhỏ, tải, mở bằng Excel. Lùi bản: lùi `api` rồi
`worker` (bảng `reporting.*` để nguyên, bản cũ không đọc). **Chờ server thử của hệ mới.**

## Vận chuyển và tiền COD (M3; Task M3-49)

Màn "Kết nối vận chuyển" (`/settings/carriers`, quyền `fulfillment.settings.manage`), khối Vận chuyển trên đơn
(`fulfillment.ship`), danh sách vận hành (Cần gọi lại, Đơn kẹt, Cần xem), màn kho (in nhãn, nhận hàng hoàn) và màn đối
soát COD (`cash.*`, vai trò kế toán, chủ). **Chờ server thử của hệ mới:** hãng thật (VTP, Best, SPX) chưa chạy ở môi
trường thử của hãng (tích hợp tạm dừng, CS-21/11-1; production hôm nay chỉ có tài khoản **nhập tay** `manual`, hãng giả
`fake` chỉ bật ngoài production khi có `FAKECARRIER_URL`). Lệnh dưới đây đã kiểm với hãng giả `tools/fakecarrier` và test.

### Cảnh báo của M3

Đều mức `normal`; văn bản chỉ có mã hãng, mã vận đơn nội bộ, số lượng — không khóa API, không địa chỉ, SĐT.

| Key | Nghĩa | Việc phải làm |
|---|---|---|
| `carrier-auth:<tài khoản>` | Hãng từ chối khóa API (kiểm kết nối hay lệnh gửi gặp lỗi xác thực); tài khoản sang `auth_failed`, không nhận vận đơn mới, **không** tự chuyển sang tài khoản khác | Lấy khóa mới ở trang hãng, "Thay khóa" (`PUT /api/v1/carrier-accounts/{id}/credentials`), rồi "Kiểm tra kết nối" (`POST …/{id}/check`) → `active`. Vận đơn đang chạy vẫn được tra khi khóa đúng lại. |
| `stuck-shipments:<ngày>:<tenant>` | Mỗi ngày một lần khi còn vận đơn kẹt (quá ngưỡng không đổi trạng thái) | Mở danh sách "Đơn kẹt": "Đồng bộ" (`POST /api/v1/shipments/{id}/sync`); hãng không trả lời → gọi hãng, cập nhật tay (`…/manual-status`, có lý do). |
| `stock-short:<tenant>` | Áp trạng thái hãng (giao xong) cần xuất kho nhưng phần giữ hàng không đủ; vận đơn chưa áp, sẽ thử lại | Kiểm tồn và phiếu giữ của đơn (kiểm kho, nhập bù); xong thì "Đồng bộ" lại vận đơn. Không sửa tay trạng thái để lách. |
| `track-apply-failed:<tenant>` | Lượt tra định kỳ đọc được trạng thái nhưng áp vào vận đơn lỗi | Xem log worker theo `trace_id`, việc `dead` liên quan (`GET /api/v1/platform/jobs?status=dead`); sửa nguyên nhân rồi `retry`. |
| `carrier-corrected:<vận đơn>` | Hãng đảo "Thành công" (hay sửa trạng thái sau khi đã giao); CRM đã đảo vận đơn, đơn, tồn | Kiểm đơn trong "Cần xem"; có tiền COD đã về thì xem cảnh báo kế tiếp. |
| `cod-remitted-returned:<vận đơn>` | Hãng đảo giao thành công khi tiền COD **đã về shop**; không tự trừ tiền (Q-1) | Kế toán: "Cần xem" `remitted_then_returned` → điều chỉnh COD có xem trước (`POST /api/v1/cod/adjustments/preview`, rồi `…/adjustments`), lý do ghi rõ. |
| `cod-reconcile:<lượt>` | Đối chiếu đêm sổ COD với vận đơn, bảng kê thấy lệch (số lượng) | Màn đối soát → "Lệch đối soát"; mỗi dòng: chốt bảng kê còn thiếu, điều chỉnh có xem trước, hoặc báo kỹ thuật nếu là lỗi ghi sổ. Không sửa bảng `cash.*` bằng SQL (sổ chỉ ghi thêm, trigger chặn). |
| `stock-shortage:<phiên kiểm>` | Kiểm kho thấy mã hàng thiếu so với phần đang giữ (M1/M7) | Như mục kiểm kho; vận đơn của mã đó có thể kẹt ở `stock-short`. |

Lệnh ra ngoài của M3 (`fulfillment.create_shipment`, `command.shipment.cancel`, `command.shipment.update_address`,
`command.shipment.redeliver`, `command.shipment.return` (Task 622; dead/in_doubt đã tự ghi "Cần xem" `return_request_failed`),
`fulfillment.refresh_status`, `command.carrier.locations`) dùng chung `in-doubt:<kind>`, `dead:<kind>`
của M0. `command.shipment.address_fee` (Task 624, xem trước phí đổi địa chỉ SPX 2.3) chỉ đọc ở hãng: lỗi, hết hạn
đã tự ghi kết quả `error` vào lần ước tính (nhân viên chọn lại địa chỉ để hỏi lại); không cần xử lý tay.

### Tự gửi hãng: cảnh báo, nút tắt (Task 580–584)

Việc nền `fulfillment.auto_dispatch` (60 s, theo shop) tự chấm luật và gửi Viettel Post cho đơn Website. Mặc định
**TẮT** và **chạy thử bóng** (chỉ ghi quyết định); bật gửi thật chỉ sau tuần chạy bóng khớp ≥ 98% và chủ shop OK.
**Chờ server thử của hệ mới:** chưa chạy với hãng thật; các bước dưới đã kiểm bằng hãng giả và test của gói
`fulfillment` (`TestAutoDispatchBreaker*`, `TestAutoDispatchPause`, `TestAutoDispatchDropped`, `TestAutoDispatchReconcile`).

**Nút tắt** (màn "Tự gửi hãng" `/settings/auto-dispatch`, quyền `fulfillment.auto_dispatch.manage`; mọi lần đổi có
nhật ký ai/khi nào/cũ–mới):

- Tắt toàn shop (`enabled`): lượt chạy không làm gì; đơn giữ nguyên chỗ (chờ chấm, chờ lô), bật lại thì đi tiếp.
- Tắt theo hãng (`carriers.viettelpost`) hay theo kênh (`channels.web`): đơn của hãng/kênh đó **đứng chờ** (không bị
  loại sang luồng tay, không gọi hãng, không gửi lại); bật lại thì đi tiếp. Nhân viên vẫn gửi tay như cũ bất cứ lúc nào
  (đơn đã có vận đơn tự rời việc nền).
- Muốn dừng ngay khi nghi ngờ hãng hay luật sai: tắt toàn shop trước, xem nguyên nhân, rồi bật lại.

Cảnh báo (Telegram, mức `normal`; văn bản chỉ có tên hãng, mã lỗi, số đơn — không mã đơn, SĐT, địa chỉ):

| Key | Nghĩa | Việc phải làm |
|---|---|---|
| `auto-dispatch:breaker_open:<shop>:<hãng>:<lúc mở>` | **Cầu dao**: hãng lỗi 3 lần liền (báo phí quá hạn/5xx/429/khóa sai, hãng chắc chưa nhận vận đơn, không rõ đã tạo). Việc nền dừng gọi hãng đó 10 phút, đơn đứng chờ; hết 10 phút tự thử 1 đơn, lỗi thì dừng tiếp 10 phút (không báo lại) | Xem trang trạng thái hãng, `carrier-auth:*` nếu khóa sai. Lỗi kéo dài > 30 phút: tắt hãng trong "Tự gửi hãng" và gửi tay; xem "Không rõ đã gửi" (mục dưới) cho vận đơn `in_doubt`. Không cần làm gì để mở lại: cầu dao tự đóng khi hãng trả lời được. |
| `auto-dispatch:breaker_closed:<shop>:<hãng>:<lúc mở>` | Hãng đã trả lời lại, cầu dao đóng, đơn chờ đi tiếp | Không cần làm gì; nếu đã tắt hãng thì bật lại. |
| `auto-dispatch:dropped:<shop>:<giờ>` | **Đơn rơi** (mỗi giờ tối đa một tin): đơn chờ lô quá 60 phút kể từ lô lẽ ra đã nhận nó; đơn đã gửi hãng quá 60 phút chưa có mã vận đơn; đơn lỗi lặp lại 3 lần đã **tách sang "Cần duyệt"** (lý do `auto_failed`, để không nằm lại làm nghẽn lô) | Đơn chờ lô lâu: cầu dao có đang mở không (tin trên), việc nền có chạy không (màn Nền tảng → Việc nền, hay `GET /api/v1/platform/jobs?status=dead`). Đơn chưa có mã: danh sách "Đơn kẹt", "Không rõ đã gửi". Đơn đã tách: mở "Cần duyệt", gửi tay; báo kỹ thuật kèm mã đơn — bước lỗi cuối và lúc lỗi nằm ở `fulfillment.auto_dispatch_failures` (`last_stage`, `last_failed_at`, `failures`), nhật ký quyết định của đơn có dòng `evaluate:review` / `recheck:review` / `send:review` lúc tách (lỗi chi tiết không ghi log). |
| `auto-dispatch:review_rate:<shop>:<khung 2 giờ>` | > 40% số lần chấm trong 2 giờ ra "Cần duyệt" (từ 10 lần chấm) — luật hay ngưỡng có thể sai, hoặc nguồn dữ liệu (tỷ lệ hoàn, báo phí) đang lỗi | Mở "Cần duyệt" xem lý do chung (cùng một luật? "Không đủ dữ liệu"?). Ngưỡng sai: sửa trong "Tự gửi hãng" (có nhật ký). Dữ liệu lỗi: báo kỹ thuật. |
| `auto-dispatch:reconcile:<shop>:<ngày>` | **Đối soát 07:00** (lịch `fulfillment.auto_dispatch_reconcile`, chạy cả khi tự gửi tắt; chỉ đơn gửi thật trong 24 giờ tới 07:00): khớp / chưa có mã vận đơn / vận đơn đã hủy / đơn không còn mang vận đơn tự gửi (hủy đơn, gửi tay lại) / hãng chưa cập nhật 12 giờ | "Khớp hết": không làm gì. Chưa có mã, hãng chưa cập nhật: "Đồng bộ" vận đơn ở "Đơn kẹt", tra trang hãng. Vận đơn hủy, đơn không còn mang vận đơn: kiểm đơn có cần gửi lại không, có vận đơn treo ở hãng cần hủy không. |

Xem cầu dao đang thế nào (SQL trong ngữ cảnh shop, chỉ đọc; thay `<tenant>`):

```sql
BEGIN; SELECT set_config('app.tenant_id', '<tenant>', true);
SELECT carrier_key, failures, open_until, probe_at, last_failure FROM fulfillment.auto_dispatch_breakers;
COMMIT;
```

Không sửa tay `auto_dispatch_breakers`, `auto_dispatch_orders`: muốn dừng thì dùng nút tắt.

### Vận đơn "không rõ hãng đã tạo chưa"

Lệnh tạo vận đơn hết giờ chờ hay mất kết nối sau khi gửi → vận đơn `in_doubt`; CRM tự tra hãng theo mã nội bộ (mã tham
chiếu). Tra không ra kết quả chắc thì **không tự gửi lại** (lệnh tạo có `AutoRetryNotSent = false`).

1. Nhân viên tra trang hãng theo mã nội bộ của vận đơn (mã CRM gửi hãng làm mã tham chiếu).
2. Có vận đơn: `POST /api/v1/shipments/{id}/resolve-create` `{"result":"created","trackingCode":"<mã hãng>","reason":"…"}`.
   Không có: `{"result":"not_created","reason":"…"}`, rồi "Gửi lại" (`…/resend`) nếu vẫn muốn gửi.
3. Không bao giờ tạo vận đơn thứ hai trên trang hãng khi vận đơn còn `in_doubt` (mỗi đơn chỉ một vận đơn chưa hủy).

### Thay khóa API của hãng

Khi hãng cấp khóa mới, khóa cũ bị thu hồi hay nghi lộ: "Thay khóa" trên tài khoản (`PUT …/{id}/credentials`, khóa chỉ
gửi lên, không bao giờ đọc ra; audit ghi tên trường `credentials`) → "Kiểm tra kết nối". Khi lộ: thu hồi khóa ở trang
hãng trước, rồi thay. Tạm ngừng tài khoản trong lúc chờ khóa mới: `POST …/{id}/status` `{"status":"paused"}` (đơn mới
không chọn được tài khoản này; vận đơn đang chạy vẫn tra).

### Xoay khóa mã hóa trường với khóa API hãng

Cùng biến `FIELD_ENC_KEYS` với M4, M7 (mục "Đổi khóa mã hóa trường" dưới): thêm khóa mới **lên đầu**, giữ khóa cũ phía
sau. Màn "Kết nối vận chuyển" hiện tài khoản còn mang khóa cũ (`needsRewrap`); với từng tài khoản đó bấm "Thay khóa" và
nhập lại khóa API (lấy ở trang hãng) — lần ghi mới mã hóa bằng khóa đầu. **Chưa có việc mã hóa lại hàng loạt** (Q-X3):
chỉ bỏ khóa cũ khỏi biến khi không còn tài khoản nào `needsRewrap`. Kiểm bằng SQL (trong ngữ cảnh tenant):
`SELECT id, name FROM fulfillment.carrier_accounts WHERE credential_key_id = '<key_id cũ>';` phải ra 0 dòng.

### Đăng ký webhook ở trang hãng

Mỗi tài khoản có URL riêng `https://hooks.<miền>/hooks/<hãng>/<route_key>` (hiện trên màn "Kết nối vận chuyển", trường
`webhookUrl`). Dán URL đó vào trang cấu hình webhook của hãng (môi trường thử dùng tài khoản `sandbox`). Webhook chỉ là
tín hiệu: CRM tra lại bằng API có xác thực, nên URL lộ không cho ai đổi trạng thái; URL không có `route_key` hay
`route_key` lạ bị từ chối. Hãng không gửi webhook vẫn chạy: CRM tra định kỳ mỗi 10 phút (≤ 200 vận đơn/tài khoản/lượt).
**Chờ server thử của hệ mới** cho bước đăng ký thật (CS-21/11-1).

**Hãng gắn một URL cho cả ứng dụng** (Task 619; SPX: URL gắn vào app-id khi cấp, không có API đăng ký): hãng đưa URL
`https://hooks.<miền>/hooks/<hãng>` (không `route_key`). Đặt cho `worker` biến `CARRIER_<HÃNG>_APP_ROUTE_KEY` = đuôi 32
ký tự của URL webhook của **một** tài khoản hãng nhận gói đó (vd. `CARRIER_SPX_APP_ROUTE_KEY`), cho `ingest` biến
`CARRIER_<HÃNG>_WEBHOOK_SECRET` như thường (SPX: để trống — mặc định là `SPX_APP_SECRET`; đặt khác giá trị đó thì
tiến trình không khởi động, QĐ-130-1). Gói ở `/hooks/<hãng>` đi về đúng tài khoản đó (và tenant của nó); mã vận đơn
không thuộc tài khoản đó ghi "ngoài hệ thống". Chưa đặt biến: ingest vẫn nhận và lưu, việc tách `webhook.split` thành
`dead` (cảnh báo `dead:webhook.split`; `last_error` chỉ ghi "thân không đọc được" vì không chép lỗi tách — bản nhận của
hãng đó có `route_key` NULL là dấu hiệu thiếu biến) — đặt biến, khởi động lại `worker`;
gói mới đi bình thường. Gói đã dead không có công cụ chạy lại (việc tách không thuộc tenant nào, API retry chỉ cho việc
có tenant) nhưng không mất trạng thái: vận đơn vẫn được tra định kỳ 10 phút. Chỉ áp dụng cho hãng mà adapter khai
webhook theo ứng dụng; hãng khác gửi tới `/hooks/<hãng>` vẫn bị bỏ (việc tách dead).
**Chờ server thử của hệ mới** để chạy thật.

### Khi hãng ngừng API

Tạm ngừng tài khoản API (`status: paused`), tạo tài khoản **nhập tay** cùng hãng (`POST /api/v1/carrier-accounts`
`"mode":"manual"`), đặt làm mặc định của kho. Đơn mới gửi bằng tài khoản nhập tay: nhân viên tạo vận đơn trên trang hãng
rồi nhập mã vận đơn, phí (`trackingCode`, `feeActual` của `createShipment`); trạng thái cập nhật tay (`…/manual-status`
có lý do), tiền về qua bảng kê `elimaz_v1`. Vận đơn cũ của tài khoản API: theo dõi trên trang hãng, cập nhật tay.

### Nhập bảng kê COD khi hãng đổi mẫu

Định dạng của hãng không đọc được tệp mới (lỗi `parse_failed` khi nhập) → chép số sang mẫu chung **`elimaz_v1`**: dòng 1
là tiêu đề, cột bắt buộc `ma_van_don`, `tien_cod`, `phi_van_chuyen`, `thuc_nhan`; tùy chọn `phi_khac`, `ngay_chuyen`
(`dd/mm/yyyy`, `d/m/yyyy`, `yyyy-mm-dd`); `.xlsx` hoặc `.csv`. Nhập (`POST /api/v1/cod-statements`, định dạng
`elimaz_v1`), xem khớp, chốt (`…/{id}/confirm`, có `version`; hai người chốt cùng lúc thì người sau nhận 409). Cùng tệp
nhập hai lần bị từ chối (sha256). Báo kỹ thuật để thêm định dạng mới của hãng (gói `cash/internal/formats`).

## Đặt mật khẩu nhân viên trên máy chủ (`crm identity set-password`, PQ-8)

Dùng khi đặt mật khẩu đầu tiên cho chủ shop và nhân viên, và khi chủ quên mật khẩu. Nhân viên quên thì quản lý đặt lại ở màn Nhân viên.

```bash
# <C> = docker compose -f docker/compose.prod.yml --env-file <tệp> --profile migrate
<C> run --rm -it crm-migrate identity set-password --username <tên đăng nhập> --email <email đang có>   # lần đầu: gán tên đăng nhập
<C> run --rm -it crm-migrate identity set-password --username <tên đăng nhập>                           # các lần sau
```

- Lệnh hỏi mật khẩu hai lần, không hiện chữ, rồi in tên hiển thị, tên đăng nhập của người sẽ bị đổi và đòi gõ lại đúng tên đăng nhập. Gõ sai thì
  không đổi gì. Không nhận mật khẩu qua tham số, biến môi trường hay đường ống. Phải có `-it`.
- Tên đăng nhập gán rồi không đổi được: gõ đúng ngay lần đầu.
- Mỗi lần chạy: xóa khóa tạm, đóng mọi phiên, xóa mọi máy quen của người đó, ghi nhật ký và gửi cảnh báo gấp `password-server`.
- Đã diễn tập trên runner GitHub với dữ liệu giả (28/12/2026, bảng cuối mục dưới): cả hai lệnh chạy được; gõ lại sai tên hoặc không có TTY thì thoát mã 2, không
  đổi gì. **Chưa chạy trên máy chủ.**

## Chuyển đăng nhập từ Cloudflare Access sang tên và mật khẩu (PQ-8, ADR-53)

**Trạng thái 28/12/2026: máy chủ dev đang ở `password`, chủ shop đã đăng nhập thật; đã gỡ khóa cổng cũ (basic auth của Traefik, chủ shop OK).** Chưa thử ở đâu: bước 2, bước 5, đường lui 1 (cần Cloudflare thật), điện thoại thật, cảnh báo `password-server` tới Telegram. Bắt đầu và mỗi bước đụng máy chủ hay Cloudflare cần chủ shop OK
riêng. Chạy cả hai chiều trên bản dev trước, ghi ngày và kết quả vào bảng cuối mục. Bước nào không đạt thì dừng: tới hết bước 4, Access vẫn đứng trước nên người ngoài
chưa chạm tới trang đăng nhập.

1. **Khóa phiên và mật khẩu.** Tạo khóa bằng `openssl rand -base64 32`, đặt `SESSION_KEYS=<mã khóa>:<khóa>` vào tệp biến của máy chủ, giữ `STAFF_AUTH=access`, rồi
   `up -d --wait crm-api`. Chạy `set-password` (mục trên) cho chủ shop rồi từng nhân viên. Đếm người còn thiếu, chạy bằng `crm_owner` trong ngữ cảnh shop, phải ra 0:

   ```sql
   BEGIN;
   SELECT set_config('app.tenant_id', '<mã shop>', true);
   SELECT count(*) FROM identity.users u LEFT JOIN identity.user_credentials c ON c.user_id = u.id
   WHERE u.status = 'active' AND (u.username IS NULL OR c.user_id IS NULL);
   ROLLBACK;
   ```

   Chủ shop phải còn email: đường lui chỉ nhận email.
2. **Chặn đường vòng ở Cloudflare.** `crm.`: chặn `/api/v1/web/*`. `web-api.`: chỉ cho đi `/api/v1/web/*`, đường khác trả 404. Thử bằng `curl` từ **hai nơi**, một máy lạ
   và máy website; cả hai không được tới `crm-api` (câu trả lời là của Cloudflare, log `crm-api` không có dòng nào):

   ```bash
   curl -si -H 'Origin: https://crm.<tên miền>' -X POST https://web-api.<tên miền>/api/v1/auth/login | head -5
   curl -si -H 'Origin: https://crm.<tên miền>' https://web-api.<tên miền>/api/v1/me | head -5
   curl -si https://crm.<tên miền>/api/v1/web/catalog/products | head -5
   ```

   Rồi mở website, xem một sản phẩm: đường `/api/v1/web/*` qua `web-api.` vẫn phải chạy từ máy website.
3. **Đo tải băm.** Đo trên máy chủ thử cùng cấu hình (`mem_limit: 512m`), đang ở `STAFF_AUTH=password`. Chạy ngay trên máy đó, gọi thẳng container: mỗi lần một tên
   đăng nhập giả và một địa chỉ giả, vì từ một địa chỉ chỉ 20 lần trong 10 phút được xét, còn lại là 429 và không băm. `<C>` như mục trên:

   ```bash
   IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$(<C> ps -q crm-api)" | cut -d' ' -f1)
   do_tai() { # $1 số lần cùng lúc, $2 tổng số lần; in: số lần 401, p99 và lớn nhất (giây), số trả lời khác 401
     seq "$2" | xargs -P "$1" -I{} curl -s -o /dev/null -w '%{http_code} %{time_total}\n' "http://$IP:4190/api/v1/auth/login" \
       -H 'Origin: https://crm.<tên miền>' -H 'Content-Type: application/json' -H "Cf-Connecting-Ip: 2001:db8:{}::1" \
       -d '{"username":"gia.{}","password":"Sai-hoan-toan-9-lan"}' | sort -k2 -n |
       awk '$1==401{t[++n]=$2;next}{k++}END{i=int(n*.99);print "401:",n+0,"p99:",t[i<1?1:i],"max:",t[n],"khac:",k+0}'
   }
   do_tai 4 480    # khoảng 1 phút
   do_tai 64 3000  # dồn đủ 4 chỗ băm, để tham khảo
   ```

   Trong lúc chạy, ở cửa sổ khác: `docker stats` xem bộ nhớ `crm-api`, và mở vài màn xem có chậm không. **Đạt khi** `do_tai 4 480` ra đủ 480 lần 401 và p99 dưới 0,6 giây,
   bộ nhớ không chạm giới hạn. Không đo được dưới 500 ms: lần sai nào cũng bị giữ tới bội số của 500 ms (`loginFloor`), nên băm kịp thì ra khoảng 0,50 giây, băm không kịp
   thì nhảy sang khoảng 1 giây. Không đạt thì dừng, không sang bước 4.
4. **Đổi chế độ, Access vẫn đứng trước.** Đặt `STAFF_AUTH=password`, `up -d --wait crm-api`. Chủ shop qua Access như thường rồi đăng nhập thật bằng tên và mật khẩu, mở vài
   màn, đăng xuất, đăng nhập lại. Một nhân viên làm như vậy trên điện thoại.
5. **Gỡ Access, chỉ ở `crm.`.** Jaeger và công cụ vận hành vẫn sau Access. Trước khi gỡ: CSP đã bật thật, giới hạn tần suất của Cloudflare cho
   `POST /api/v1/auth/login` đã đặt (nếu gói có). Sau khi gỡ: thử lại các lệnh `curl` ở bước 2, và mở địa chỉ Jaeger từ máy lạ phải thấy trang của Access.

**Đường lui**, đúng thứ tự:

1. Dựng lại Access ở `crm.` **trước**, thử từ máy lạ phải thấy trang của Access.
2. Lui vì nghi lộ tài khoản: đóng mọi phiên trước khi đổi chế độ, bằng `crm_owner` trong ngữ cảnh shop như bước 1. Phiên không tự mất khi lui; đổi lại `password` trong
   7 ngày là dùng tiếp được:

   ```sql
   BEGIN;
   SELECT set_config('app.tenant_id', '<mã shop>', true);
   UPDATE identity.user_sessions SET revoked_at = now(), revoke_reason = 'rollback' WHERE revoked_at IS NULL;
   DELETE FROM identity.user_devices;
   COMMIT;
   ```
3. Đặt `STAFF_AUTH=access`, kiểm `ACCESS_*` còn đủ, `up -d --wait crm-api`. Chủ shop vào thử.
4. Đóng mọi phiên **thêm một lần**: chạy lại khối SQL ở bước 2, sau khi `crm-api` đã chạy `access`. Giữa bước 2 và bước 3 máy chủ vẫn nhận đăng nhập bằng mật khẩu,
   nên người đang giữ mật khẩu bị lộ có thể đã mở phiên mới; phiên đó sống lại nếu bật `password` trong 7 ngày.
5. Trước khi bật lại `password`: đặt lại mật khẩu cho **mọi người nghi bị lộ** (`set-password`, hoặc quản lý đặt lại ở màn Nhân viên). Đóng phiên không làm mật khẩu
   cũ mất hiệu lực. Không rõ lộ của ai thì đặt lại cho tất cả, chủ shop trước.

Sau khi lui: người chỉ có tên đăng nhập, không có email thì không vào được; ai đã đổi email thì phải vào Access bằng email mới (thêm email đó vào chính sách
Access). Đã tạo người không có email thì **không lùi image quá bản PQ-7**: bản cũ hơn đọc `email` như ô luôn có.

| Ngày | Môi trường | Chiều | Kết quả |
|---|---|---|---|
| 28/12/2026 | Runner GitHub, dữ liệu giả ([lượt chạy](https://github.com/quyenld37/elimaz-crm/actions/runs/52144109892)) | Đi: bước 1, 4 | Đạt |
| 28/12/2026 | như trên | Đi: bước 3 | Đạt trên runner 4 CPU, **máy chủ thật vẫn phải đo**. `do_tai 4 480`: 480 lần 401, p99 0,503 giây. `do_tai 64 3000`: p99 0,763 giây, lớn nhất 0,975 giây. Bộ nhớ cao nhất 273/512 MiB. `/me` p99 32 ms khi có 4 lần cùng lúc, 54 ms khi có 64 |
| 28/12/2026 | như trên | Lui: bước 2–5, rồi bật lại `password` | Đạt. Phiên cũ không sống lại; đối chứng: không chạy SQL thì phiên cũ sống lại |
| 28/12/2026 | Máy chủ dev, `7307331df` | Đi: bước 3, trên container phụ không mở cổng | Đạt. `do_tai 4 480`: 480 lần 401, p99 0,545 giây, lớn nhất 1,02 giây, bộ nhớ cao nhất 172,6/512 MiB. Không chạy `do_tai 64 3000` vì máy chủ dùng chung với dịch vụ khác |
| 28/12/2026 | như trên | Đi rồi lui: `bat-dang-nhap.sh password`, 75 giây sau `bat-dang-nhap.sh access` | Đạt. Đi 20 giây, lui 26 giây; `/api/v1/me` không có phiên trả 401 lúc `password`; lui xong vào lại như cũ. Chưa có phiên nào nên phần đóng phiên chạy trên 0 dòng |
| 28/12/2026 | Máy chủ dev, `7307331df` | Gỡ khóa cổng: `bat-dang-nhap.sh password` | Đạt. Chưa đăng nhập: 261 đường GET và 299 lệnh ghi trả 401; một lệnh gửi tệp trả 403 vì thử sai kiểu dữ liệu |
| 28/12/2026 | như trên | Lui rồi bật lại, có khóa cổng | Đạt. Lui 42 giây, bật 22 giây; gọi `/api/v1/orders` liên tục từ ngoài: chỉ 401, 502, 503, không lần nào 200 |
| 28/12/2026 | như trên | Năm tài khoản test đăng nhập trên Chrome: bán hàng, CSKH, thủ kho, kế toán, giám đốc | Đạt. Mỗi người 143 đường GET và 52 màn đúng theo quyền; chỉ xem, không thử lệnh ghi |
| 28/12/2026 | Runner GitHub, dữ liệu giả | Lui image | Về bản PQ-7 (`081a93303`): chạy được. Về bản ngay trước (`1be738c78`): danh sách nhân viên lỗi 500 khi có người không email |

Trên máy chủ dev, các bước nằm trong hai script ở `/opt/elimaz-crm-thu`:

```bash
ssh -t root@<máy chủ> /opt/elimaz-crm-thu/dat-mat-khau.sh     # chủ shop tự gõ tên và mật khẩu
./bat-dang-nhap.sh password   # dừng nếu chủ chưa có mật khẩu
# in: XONG: password
./bat-dang-nhap.sh access     # đường lui: đóng mọi phiên, xóa máy quen, trước và sau khi đổi
# in: UPDATE 0 / DELETE 0 (hai lần) … XONG: access
```

**Khóa cổng đi cùng cách đăng nhập.** Ở `access`, gateway tự gắn thẻ của chủ shop, nên bắt buộc có khóa cổng đứng trước; thiếu khóa là ai cũng vào bằng quyền chủ.
Script đổi cả hai qua biến `CONG` trong `.env` (`crmthu-auth` có khóa, `crmthu-mo` không khóa); gateway chỉ gắn thẻ khi `CONG=crmthu-auth`. Không sửa tay `STAFF_AUTH` hay `CONG`.
Sau khi bật `password`, gọi API qua gateway mà chưa đăng nhập phải ra 401; script deploy đòi 200 là sai. Bản trước khi gỡ khóa: các tệp đuôi `.bak-2812-go-cong`.

Diễn tập khác máy chủ ở chỗ: thẻ Access do `tools/devaccess` phát, gọi thẳng `crm-api` không qua Cloudflare, không có kho sao lưu. Kịch bản ở nhánh
`ci/dien-tap-dang-nhap-2812` (`.github/dien-tap/`), không gộp vào `main`.

## Tra log và dấu vết

- Log là JSON (`log/slog`) ra stdout của container; máy chủ giữ bằng volume log của nền tảng (chốt ở staging).
  Trường để tra: `request_id` (mỗi yêu cầu HTTP; body lỗi trả về cho màn hình cũng có `request_id`), `job_id` (mỗi lượt
  việc nền), `trace_id`, `span_id` (OpenTelemetry).
- Tra: `docker compose logs --no-log-prefix crm-api | jq -c 'select(.request_id == "<id>")'`; tương tự `job_id` với
  `crm-worker`. Từ một dòng có `trace_id`, mở Jaeger (`http://127.0.0.1:${CRM_JAEGER_UI_PORT:-16686}` ở dev; staging
  sau Cloudflare Access) → Search → dán `trace_id` vào ô Trace ID → thấy cả đường webhook → việc nền → lệnh ra ngoài.
- Log, dấu vết, cảnh báo, audit không bao giờ có SĐT, địa chỉ, nội dung tin, token. Thấy có thì đó là lỗi: báo ngay.

## Deploy, lùi bản

- **Thứ tự:** `migrate` (một lần, giữ khóa) → `worker` → `api`; `ingest` chỉ khi mã của nó đổi (ingest đứng lâu nhất
  để webhook không rơi). Migration theo luật mở rộng rồi thu hẹp: bản mới và bản cũ đều chạy được trên schema sau migrate.
- **Image:** chỉ chạy image CI dựng (nhãn mã commit, ghim digest trong tệp biến); không dựng trên máy chạy thật.
- **Lùi một bản deploy:** đặt lại `CRM_IMAGE` về digest của commit trước, `up -d --wait crm-worker`, rồi `crm-api`
  (và `crm-ingest` nếu đã deploy). **Không lùi database**: migration đã chạy được giữ vì bản trước vẫn chạy trên nó
  (luật mở rộng rồi thu hẹp). Bài thử lùi rồi tiến trên staging ghi ở mục "Bài thử trên staging" (khi chạy).
- Sau mỗi lần deploy hay lùi: `/health/deep` 200, không `error-spike` trong 10 phút, tóm tắt sức khỏe không có việc mới
  `dead`.

### Máy thử cũ (`/opt/elimaz-crm-thu`): `may-cu.sh`

Dùng cho mọi lần deploy không có migration mới và không đổi compose; có thì script từ chối, làm theo cách cũ (dừng ghi, sao
lưu, migrate). Bản trên máy chép từ `scripts/ops/may-cu.sh`. Chép `crm-main-<mã>.tgz` (`git archive`) lên trước, rồi:

```
./may-cu.sh dung <mã>   # giải nén, dựng màn hình; có đổi máy chủ thì dựng cả image
./may-cu.sh len <mã>    # chỉ đổi màn hình: thay tệp tại chỗ, không tắt gì; có đổi máy chủ: chỉ khởi động lại ba phần máy chủ
./may-cu.sh lui <mã>    # về bản ngay trước <mã>; bản hỏng còn ở src.hong-<mã>
```

Đã chạy thật 01/01/2027 với bản chỉ đổi màn hình: `lui 167afefb4` rồi `len 167afefb4`, gọi `/`, `/api/v1/me`,
`/health/ready` liên tục, mỗi đường 46 lượt, không lượt nào lỗi, không container nào khởi động lại. Cùng ngày, bản có đổi
máy chủ: `dung 33f7f7308` rồi `len 33f7f7308`, từ lúc tạo lại ba phần máy chủ tới lúc cả ba khỏe là 11 giây (số của script;
chưa đo từ bên ngoài). `lui` của bản có đổi máy chủ chưa chạy thật.

## Thanh toán chuyển khoản, SePay (TT-5)

**Chưa lệnh nào trong mục này chạy thật** (viết 31/12/2026, trước lần deploy đầu tiên của TT-5). Chạy lần đầu thì chép kết quả
vào đây.

### Trước lần deploy đầu tiên

Vai trò `ingest` cần `FIELD_ENC_KEYS` cùng giá trị với `api`, `worker`. Thiếu thì webhook SePay trả 503 `unavailable`, chỉ số
`hooks_verify_failed` tăng; các nguồn webhook khác chạy bình thường. Đánh đổi: tiến trình nhận webhook từ ngoài giữ khóa giải mã
bí mật trong database. Mã của `ingest` đổi, nên phải deploy cả `ingest`: migrate → worker → api → ingest.

### Bật, tắt nhận QR; đường lui

Cài đặt → Thanh toán → Tài khoản ngân hàng: công tắc "Nhận chuyển khoản QR trên web" và "Cho tạo link thanh toán trên đơn".

**Đường lui khi thanh toán QR có lỗi:** tắt "Nhận chuyển khoản QR trên web" (`webCheckoutEnabled`). Trong 60 giây web về
chỉ COD. Đơn đang chờ vẫn nhận tiền tới lúc hết hạn; webhook vẫn ghi tiền. Đừng xóa đường webhook ở trang SePay: tiền khách đã
chuyển sẽ không vào CRM.

### Đổi khóa webhook SePay

1. Trang SePay → Webhook: đặt khóa ký mới. 2. CRM → Cài đặt → Thanh toán → sửa tài khoản → "Đổi khóa": nhập cùng khóa đó vào "Khóa webhook". Giữa hai bước SePay
nhận 401; SePay tự gửi lại, hoặc bấm gửi lại ở nhật ký webhook của SePay (cùng giao dịch gửi lại không cộng tiền hai lần).
Kiểm: cột `last_webhook_at` của `cash.payment_provider_accounts` có giờ mới. Sai chữ ký nhiều lần thì đường webhook bị khóa tạm như nguồn khác.

### Xem giao dịch chưa gắn đơn, giao dịch lệch

Chạy bằng `crm_app` trong ngữ cảnh shop, không lấy cột `content`, `payer_name`, `payer_account` (dữ liệu cá nhân):

```sql
BEGIN READ ONLY;
SELECT set_config('app.tenant_id', '<mã shop>', true);
SELECT id, provider_txn_id, amount, occurred_at, review_reason, order_id, bank_ref
FROM cash.bank_transactions WHERE state = 'review' ORDER BY occurred_at DESC LIMIT 50;
COMMIT;
```

`unmatched`: không có mã đơn, chưa ghi tiền vào đơn nào. Lý do khác: tiền **đã** ghi vào đơn, chỉ cần người xem.

Chỉ số cần để ý: `bank_txn_id_conflict` (SePay gửi hai giao dịch khác nhau cùng mã; bản sau không được ghi, đối chiếu tay ở
sao kê), `inbound_skipped` nhãn `sepay:out` (tiền ra, bình thường).

## Thanh toán chuyển khoản: gọi SePay (TT-6)

**Chưa lệnh nào trong mục này chạy thật** (viết 31/12/2026, trước lần deploy đầu tiên của TT-6; máy dev không chạy database).
Chạy lần đầu thì chép kết quả vào đây. Hình dạng câu trả lời của SePay còn là giả định: `docs/carriers/sepay.md` mục "API v2".

### Biến môi trường mới

| Biến | Vai trò | Giá trị |
|---|---|---|
| `SEPAY_API_BASE_URL` | `api`, `worker` | Bỏ trống: `https://userapi.sepay.vn/v2` (Live). Máy chủ thử dùng khóa Test mode thì đặt `https://userapi-sandbox.sepay.vn/v2`; khóa Test mode gọi vào Live sẽ bị 401 |
| `HOOKS_PUBLIC_BASE_URL` | `api` | Gốc công khai của `ingest`, ví dụ `https://hooks.<tên miền>`. Có thì màn Cài đặt → Thanh toán hiện địa chỉ webhook đầy đủ để dán vào SePay; bỏ trống thì chỉ hiện đường dẫn `/hooks/sepay/<mã>` |

`docker/compose.prod.yml` chỉ chuyển `HOOKS_PUBLIC_BASE_URL` cho `crm-api`. **Đừng đặt biến này cho `crm-ingest`** khi chưa bật
Facebook: ở `ingest` có biến này là bật kênh Facebook, thiếu `META_APP_SECRET`, `META_VERIFY_TOKEN` thì `ingest` không khởi động.
Migration 0909 thêm một cột và hai index trên `cash.bank_transactions`; 0910 nới danh sách lý do Cần xử lý (thêm
`possible_duplicate`). Thứ tự deploy: migrate → worker → api.

### Kiểm sau khi deploy

1. Cài đặt → Thanh toán: ô địa chỉ webhook bắt đầu bằng `https://hooks.`.
2. Kết quả kiểm kết nối (`POST /api/v1/payment-accounts/{id}/check`; nút trên màn mở ở task màn hình) nằm ở tài khoản:

```sql
BEGIN READ ONLY;
SELECT set_config('app.tenant_id', '<mã shop>', true);
SELECT id, status, last_check_at, last_check_result, last_webhook_at FROM cash.payment_provider_accounts;
COMMIT;
```

`ok`: khóa đúng và SePay có tài khoản này. `sepay_credentials`: SePay không nhận khóa (sai khóa, hoặc khóa Test mode gọi vào
Live: xem `SEPAY_API_BASE_URL`). `sepay_account_missing`: khóa đúng nhưng SePay không có số tài khoản này. `sepay_unavailable`:
chưa gọi được, bấm lại sau.

### Chạy tay việc tự hỏi lại

Lịch `cash.poll_bank` chạy mỗi 60 giây cho từng shop; không có lượt đang chờ (hay vừa hết hạn trong 60 phút) thì không gọi
SePay. Xem lịch có chạy không, và cho chạy ngay ở nhịp kế (bằng `crm_owner`):

```sql
SELECT name, next_run_at, last_enqueued_at FROM platform.schedules WHERE name IN ('cash.poll_bank', 'cash.expire_attempts');
UPDATE platform.schedules SET next_run_at = now() WHERE name = 'cash.poll_bank';
SELECT status, result, last_error, finished_at FROM platform.jobs WHERE kind = 'cash.poll_bank' ORDER BY created_at DESC LIMIT 5;
```

`result` là `{"added": n, "skipped": m}`. `last_error = poll_bank_failed`: chưa hỏi được SePay, hoặc SePay trả dòng mà không
dòng nào đọc được (log worker có "sepay: bỏ giao dịch không đọc được": hình dạng API khác giả định, báo người làm máy chủ);
kỳ sau hỏi lại cùng khoảng nên không mất giao dịch. Hỏi cho một đơn: nút Kiểm tra lại (`POST /api/v1/orders/{id}/payment-recheck`). Lấy cả một khoảng ngày:
Xác nhận thanh toán → Tải giao dịch (`POST /api/v1/bank-transactions/pull`, tối đa 31 ngày); tải lại không ghi trùng.

### SePay ngừng trả lời

Lượt quá hạn không bị hủy ngay: hệ thống hỏi SePay trước. Hỏi lỗi thì giữ đơn thêm tối đa 15 phút, sau đó vẫn hủy; chỉ số
`bank_expire_unchecked` (nhãn `provider_down`) đếm số lượt bị đóng khi chưa hỏi được, và worker gửi cảnh báo Telegram
"Chưa hỏi được nhà cung cấp thanh toán…" (khóa `payment-provider-down:<mã shop>`, cùng khóa 10 phút một lần). Tiền về sau đó vào Xác nhận thanh
toán → Cần xử lý (lý do `order_cancelled`), không mất. Webhook không phụ thuộc đường này.

**Tự kiểm kết nối (từ 31/12/2026).** Lịch `cash.check_providers` chạy 2 phút một lần cho từng shop: gọi `GET /bank-accounts`
của SePay cho tài khoản nhận tiền đang dùng (hạn 10 giây, một lời gọi một kỳ), ghi `last_check_at`, `last_check_result` và
chuỗi lỗi. Không cần biến môi trường mới.

| `last_check_result` | Nghĩa | Khi nào dựng băng "mất kết nối" |
|---|---|---|
| `sepay_unavailable` | CRM không hỏi được SePay (mạng, quá hạn, 429, 5xx) | sau 3 kỳ liền lỗi (chừng 4 phút); bấm Kiểm tra kết nối gặp lỗi thì ngay |
| `sepay_credentials` | SePay không nhận khóa API (sai, hết hạn) | ngay |
| `sepay_account_missing` | khóa đúng, SePay không có tài khoản mang số này | ngay |
| `sepay_bank_inactive` | SePay ghi `active = 0` cho tài khoản: kết nối ngân hàng bên SePay đang tắt, tiền về sẽ không được báo | ngay |

- Mất kết nối bắt đầu từ lần lỗi đầu tiên của chuỗi (`lost_since`). Một lần kiểm đạt (lịch hay nút Kiểm tra kết nối) là hết,
  băng ở màn Xác nhận thanh toán tự mất trong vòng một phút. Sửa tài khoản hay nhập khóa mới cũng hạ băng như trước; lần kiểm
  kế quyết định lại.
- Telegram: một tin `[GẤP]` khi mất (khóa `payment-provider-lost:<mã tài khoản>:<mốc>`, kèm nguyên nhân, không có khóa hay số
  tài khoản), một tin khi nối lại (`payment-provider-recovered:…`). Gửi lỗi thì kỳ sau gửi lại.
- Nối lại thì hệ thống **tự tải bù** giao dịch từ `lost_since` trừ 5 phút tới hiện tại, qua đúng đường của nút Tải giao dịch
  (nguồn `pull`, chống ghi trùng như mọi lần tải), từng đoạn một ngày, tối đa 31 ngày gần nhất. Mốc còn phải tải nằm ở
  `pull_pending_since`; tải lỗi thì mốc giữ nguyên, kỳ sau (2 phút) tải lại, và có tin `payment-catchup-failed:<mã shop>`.
  Mỗi lần tải được ghi audit `cash.bank_transactions.auto_pull` (người làm: hệ thống).
- `sepay_bank_inactive`: vào my.sepay.vn → Ngân hàng, nối lại tài khoản. Tiền khách chuyển trong lúc đó **không** tự về qua
  webhook; sau khi nối lại, CRM tự tải bù những giao dịch SePay còn liệt kê được. Giao dịch SePay không ghi nhận thì đối
  chiếu sao kê ngân hàng và gắn tay.

Xem tình trạng, kết quả các kỳ gần nhất, và cho kỳ kế chạy ngay:

```sql
BEGIN READ ONLY;
SELECT set_config('app.tenant_id', '<mã shop>', true);
SELECT status, last_check_at, last_check_result, check_fail_streak, check_fail_since, lost_since, lost_alerted_since,
       pull_pending_since
FROM cash.payment_provider_accounts;
COMMIT;
SELECT status, result, last_error, finished_at FROM platform.jobs WHERE kind = 'cash.check_providers' ORDER BY created_at DESC LIMIT 5;
UPDATE platform.schedules SET next_run_at = now() WHERE name = 'cash.check_providers';
```

`result` là `{"checked": n, "lost": n, "pulled": n, "pullPending": bool, "alertFailed": bool}`. `pullPending` còn `true` qua
nhiều kỳ dù `lost = 0`: tải bù đang lỗi, xem tin Telegram; có thể bấm Tải giao dịch theo từng khoảng ngày ngắn ở màn Xác nhận
thanh toán (mốc tự động vẫn tự hết khi một kỳ tải được). Lùi: deploy lại bản trước; migration 0914 chỉ thêm cột nên bản cũ
chạy được trên database mới, băng khi đó lại chỉ đổi theo nút Kiểm tra kết nối.

### Một khoản tiền thành hai dòng

Webhook và API của SePay đặt hai mã khác nhau cho cùng một khoản tiền; CRM ghép bằng mã tham chiếu ngân hàng, số tiền, tài
khoản, giờ, và ghi mã kia vào `twin_txn_id`. Kiểm:

```sql
BEGIN READ ONLY;
SELECT set_config('app.tenant_id', '<mã shop>', true);
SELECT id, source, provider_txn_id, twin_txn_id, amount, occurred_at, bank_ref, state, review_reason
FROM cash.bank_transactions ORDER BY occurred_at DESC LIMIT 20;
COMMIT;
```

Hai dòng cùng số tiền, cùng mã chuyển khoản, một dòng `webhook` một dòng `poll`/`pull`, cả hai `twin_txn_id` rỗng, dòng sau
`review_reason = possible_duplicate`: CRM chưa chứng minh được đây là khoản tiền khác với dòng đường kia đã ghi, nên dòng sau
**không ghi tiền vào đơn** (`payment_id`, `order_id` rỗng). Khách chuyển hai lần thật thì kỳ hỏi kế (60 giây) SePay liệt kê cả
hai giao dịch, CRM tự ghi dòng bị giữ vào đơn (dòng đó thành `matched`, có `twin_txn_id`). Dòng còn nằm lại sau vài phút: đối
chiếu sao kê ngân hàng; chỉ có một khoản thì nó là bản lặp, có hai khoản thật thì gắn vào đơn. Lặp lại nhiều lần là giả định
ghép sai (xem `docs/carriers/sepay.md`): báo người làm máy chủ kèm hai `bank_ref`.

## Hóa đơn điện tử: đặt ca lỗi của Hãng thử (máy chủ thử, HD-7)

Chỉ dùng trên máy chủ thử, khi `INVOICE_FAKE=1`. Hãng thử đọc ca lỗi từ cài đặt `invoice.fake_mode`; không có API
hay màn để đặt, nên đặt bằng script trên máy chủ.

```bash
/opt/elimaz-crm-thu/hoa-don-ca-loi.sh reject               # hãng từ chối
/opt/elimaz-crm-thu/hoa-don-ca-loi.sh timeout_after_send   # đã gửi, chưa rõ kết quả
/opt/elimaz-crm-thu/hoa-don-ca-loi.sh ok                   # lùi: trả về bình thường
```

Các ca: `ok`, `reject`, `timeout_after_send`, `no_tax_code`, `auth_failed`, `fail_before_send`. Thử xong luôn chạy
`ok`. Kết quả chạy thật 31/12/2026 trên `crm.elimaz.com.vn`, hóa đơn `DH43922947`:

- `reject` → phát hành xong hóa đơn sang **Cần xử lý**, cột Lỗi ghi lý do của hãng. Phát hành lại ngay bị chặn: "Hóa
  đơn còn lý do chặn, sửa rồi bấm Tạo lại trước khi phát hành".
- Tạo lại, `timeout_after_send` → **Đang phát hành**, cột Lỗi "Chưa rõ kết quả…".
- `ok`, bấm Thao tác → Cập nhật thông tin → **Đã phát hành** sau vài giây.

Bản chỉ đổi màn hình trên nền bản đang chạy (31/12/2026, `fda5e5821` = `64e9737e5` + PR 415): `dung-fda5e5821.sh`,
`deploy-3112-fda5e5821.sh` (ngừng 44 giây, không migration), lùi `lui-3112-fda5e5821.sh` (chưa chạy thử, giữ database).
Sau đó cùng ngày lên `bc08dc3d3` = `fda5e5821` + PR 418 (nhánh `deploy/fda5e5821-thong-bao`): `deploy-3112-bc08dc3d3.sh`
(ngừng 40 giây, không migration), lùi `lui-3112-bc08dc3d3.sh` về `fda5e5821` (chưa chạy thử, giữ database).

31/12/2026 khoảng 16:05 giờ VN lên đầu `main` `322190143` (PR 424 tìm tên không dấu và tải tệp theo quyền danh sách, PR 426
TT-6 SePay, PR 427 Zalo 48 giờ): `dung-322190143.sh`, `dien-tap-322190143.sh` (0909, 0910 trên bản sao: 2 giây, số đơn,
khách, thanh toán giữ nguyên), `deploy-3112-322190143.sh` (ngừng 44 giây, `applied` 0909, 0910, ba dịch vụ healthy). CI sau
gộp đủ nhóm và xanh (run 52932979637). Lùi `lui-3112-322190143.sh` về `5a364fd4f`, giữ database (chưa chạy thử).

Biến mới của TT-6 trên máy chủ thử: tệp `sepay.env` có `SEPAY_API_BASE_URL=https://userapi-sandbox.sepay.vn/v2`, nối vào
`env_file` của `crm-api` và `crm-worker` trong `compose.thu.yml` (khóa SePay đang lưu là khóa Test mode; bỏ trống biến là
gọi Live). Bản compose trước: `sao-luu/compose.thu.yml.truoc-sepay-3112`; lùi riêng phần này: chép bản đó về rồi
`./dc.sh up -d --no-build --no-deps --force-recreate crm-api crm-worker`. Kiểm sau deploy: `./dc.sh config --format json`
thấy biến ở hai dịch vụ; log worker không có lỗi `cash.poll_bank`.

## Đổi khóa mã hóa trường (`FIELD_ENC_KEYS`, Task M2-33)

Bí mật lưu trong database (khóa API hãng của M3, token Page của M4) được mã hóa bằng gói `fieldcrypt`, khóa đọc từ một
biến `FIELD_ENC_KEYS` của vai trò `api`, `worker` (M3, M4 bắt buộc có; M0–M2 không cần) và `ingest` (từ TT-5, để kiểm chữ ký
webhook SePay).

- Dạng: `<key_id>:<base64 32 byte>` cách nhau dấu phẩy, ví dụ `k2:<khóa mới>,k1:<khóa cũ>`. `key_id` là 1–16 ký tự
  `a-z0-9`, không trùng. **Khóa đầu** dùng để mã hóa; mọi khóa trong danh sách dùng để giải mã. Tạo khóa:
  `openssl rand -base64 32`. Sai định dạng thì tiến trình không khởi động, lỗi nêu tên biến và vị trí mục, không in khóa.
- Mỗi ô mã hóa lưu kèm `key_id` của khóa đã dùng; bản mã gắn với đúng tenant, bảng, cột, dòng (chép sang dòng khác thì
  không mở được).
- **Đổi khóa định kỳ hoặc khi nghi lộ:**
  1. Thêm khóa mới lên **đầu** danh sách, giữ khóa cũ phía sau; đặt cùng giá trị cho `api`, `worker` và `ingest`, khởi động lại
     cả ba (theo thứ tự deploy). Từ lúc này mọi lần ghi dùng khóa mới; ô cũ vẫn đọc được.
  2. Ghi lại các ô còn dùng khóa cũ (`NeedsRewrap`): M3 tài khoản hãng — "Thay khóa" từng tài khoản `needsRewrap`
     (mục "Xoay khóa mã hóa trường với khóa API hãng" ở trên; chưa có việc mã hóa lại hàng loạt); M4 token Page — kết nối
     lại từng Page. Làm tới khi không còn ô nào mang `key_id` cũ.
  3. Bỏ khóa cũ khỏi danh sách, khởi động lại. Bỏ sớm hơn bước 2 thì ô cũ báo `ErrUnknownKey` (không đọc được bí mật,
     phải nhập lại từ trang của hãng hay kết nối lại Page).
- Bản sao lưu cũ chứa bản mã bằng khóa cũ: giữ khóa cũ ngoài máy chủ (cùng chỗ với khóa sao lưu) đủ thời hạn giữ bản sao
  lưu để còn khôi phục được.
- Khi lộ: làm ngay bước 1–3 như trên, đồng thời thu hồi chính các bí mật đã mã hóa ở nơi cấp (mục dưới) vì kẻ có khóa cũ
  và bản sao database đọc được chúng.

## Khi lộ secret

1. **Thu hồi** ngay ở nơi cấp (Meta, hãng, Cloudflare, kho S3, Telegram): vô hiệu hóa khóa cũ.
2. **Đổi khóa:** tạo khóa mới, đặt vào tệp biến của máy chủ, khởi động lại vai trò dùng nó (theo thứ tự deploy).
   Khóa mã hóa sao lưu (`WALG_LIBSODIUM_KEY`) **không đổi mất bản cũ**: giữ khóa cũ ở hai nơi để còn đọc bản sao lưu cũ,
   tạo bản sao lưu đầy đủ mới ngay bằng khóa mới.
3. **Gỡ khỏi mã và log:** xóa khỏi tệp, nếu đã vào lịch sử git thì viết lại lịch sử và báo mọi bản sao; xóa log có
   chứa; chạy `make gitleaks`. Ghi bản ghi sau sự cố.

## Ai nhận cảnh báo, phản hồi trong bao lâu (R9 — chủ shop điền)

| Mức | Ai nhận | Phản hồi trong | Ngoài giờ |
|---|---|---|---|
| urgent | | | |
| normal | | | |
| Kiểm từ ngoài báo hỏng | | | |

## Mẫu bản ghi sau sự cố

```
Ngày, giờ bắt đầu – kết thúc (giờ Việt Nam):
Ảnh hưởng (khách, đơn, tin nhắn, tiền; số lượng):
Phát hiện bằng gì (cảnh báo nào, ai báo), sau bao lâu:
Dòng thời gian:
Nguyên nhân gốc:
Đã làm gì để khôi phục:
Việc phải làm để không lặp lại (người làm, hạn):
Cảnh báo, test, sổ tay cần sửa:
```

## Diễn tập khôi phục

- Máy dev: `scripts/backup/restore-drill.sh` (bấm giờ `restore_seconds`), `make verify-drill` (Task 21).
- Staging (cần chủ shop OK, Task 23 bước 7.6): `restore-drill.sh` và `weekly-verify.sh` với kho ngoài thật; báo
  `restore_seconds`. Dựng lại cả máy: `docs/REBUILD.md`.

## Xuất cấu hình máy chủ (Task 23)

`scripts/ops/export-config.sh <thư mục ra>` với `CRM_COMPOSE_FILE`, `CRM_ENV_FILE`, `CRM_TUNNEL_CONFIG`,
`COMPOSE_PROJECT`, `CRM_CONFIG_S3_URI` (+ `CRM_S3_ENDPOINT`): tệp compose, cấu hình cloudflared, digest image đang chạy,
**tên** biến (không giá trị), giữ 8 bản ở máy và kho ngoài (`config/`). gitleaks thấy giá trị bí mật thì dừng, thoát 3,
không tạo tệp. Lịch đề xuất: chủ nhật 04:00 giờ Việt Nam và sau mỗi lần đổi cấu hình. Lần đầu: đọc lại bản xuất
(`tar -xzOf <tệp> | less`) để chắc không có giá trị khóa nào (Task 23 bước 7.7).

## CI (Task 23)

- `.github/workflows/ci.yml`, pull request: `pr-changes` xếp tệp đổi vào nhóm. Đổi backend thì chạy song song
  `pr-static` (`make build vet gen-check vuln oasdiff catalog-check jscpd test-guard hook-test`), `pr-lint`
  (`make lint`) và `pr-test` (mọi gói Go trừ `tests/e2e`, chia 8 phần, có `-race`; PostgreSQL thử chạy `make db-up
  db-ci-fast`, bỏ qua `TestLintCleanOnRealCode` vì trùng `pr-lint`). Đổi `console/` thì chạy
  `pr-console` (tsc, eslint, prettier, vitest, vite build); chỉ đổi `console/` thì thêm `pr-cross` (`make jscpd` và
  `TestNoNhanh` của `tests/arch`, hai bước phía Go quét cả mã màn hình). `pr-secrets` (gitleaks) chạy ở mọi pull
  request. `pr-xong` gom kết quả.
- Luật của `main` trên GitHub (chủ shop 25/12/2026, Settings → Rules → Rulesets, "main: qua PR va CI xanh"): chỉ vào
  `main` qua pull request, `pr-xong` và `imager-vips` phải xanh, không ai được bỏ qua. Bật tự gộp cho một pull request:
  `gh pr merge <số> --auto --merge`; tắt: `gh pr merge <số> --disable-auto`. Đổi tên hai job này thì sửa luật cùng lúc,
  nếu không mọi pull request sẽ chờ mãi. Đường lui: tắt luật và tắt "Allow auto-merge" trong Settings.
- Tài liệu (`docs/`, `.claude/`, tệp `.md` ở mọi nơi) không chạy test Go, trừ các tệp mà mã Go đọc: danh sách
  `cross_re` trong bước xếp nhóm, test `TestCI_CrossFilesDeclared` đòi khai tệp mới.
- Sau khi gộp vào `main` (chủ shop 24/12/2026, lượt `make ci` nối tiếp cũ mất 30–40 phút): chạy đúng các job
  `pr-*` như pull request, theo phần mà lần gộp đổi (so với commit đứng đầu `main` trước đó). Có đổi backend thì thêm
  `e2e` (`make dev` rồi `go test -race ./tests/e2e/...`) và `image` (dựng một lần `crm:<mã commit>` và
  `make image-check`, sau khi `pr-static`, `pr-lint`, `pr-test` xanh). `imager-vips` (`make test-imager`) chạy mọi lượt.
- **Trước mỗi lần deploy** (chủ shop 29/12/2026): commit sắp đưa lên có lượt sau khi gộp chạy đủ mọi nhóm và xanh thì
  deploy được, không chạy lại. Lượt đó thiếu nhóm (như lần gộp chỉ đổi `console/`) thì chạy toàn bộ bằng tay, xanh mới
  deploy: `gh workflow run ci.yml --ref main -f luot=toan-bo` (job `ci`:
  `make ci-tools`, `make db-up`, `make ci`, rồi bộ e2e). Đường lui của thay đổi này: `git revert` commit sửa
  `.github/workflows/ci.yml`.
- **Bản chỉ đổi màn hình** (chủ shop 30/12/2026, lượt toàn bộ mất 46–71 phút): `git diff --name-only <bản đang chạy>
  <bản sắp lên>` chỉ có `console/`, `docs/`, `*.md` thì chỉ cần lượt sau khi gộp có `pr-console` xanh. So với bản đang
  chạy trên máy chủ, không so với pull request: `main` có thể đã nhận thêm phần backend. Có tệp khác thì theo dòng trên.
- `mutation` chỉ chạy bằng tay: `gh workflow run ci.yml --ref main -f luot=mutation` (Task 493 bỏ lịch tuần vì tốn
  phút).
- Luật của tệp nằm ở `tests/deploy/ci_test.go`. GitHub không có job chạy tải (`loadtest/`).
- Mutation testing vùng cao: `make mutation` (vài giờ trên máy dev), kết quả và lý do đột biến còn sống ở
  `docs/mutation.md`.
