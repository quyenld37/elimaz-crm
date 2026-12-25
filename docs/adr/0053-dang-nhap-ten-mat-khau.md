# ADR-53 — Đăng nhập bằng tên đăng nhập và mật khẩu

Trạng thái: chờ reviewer (PR PQ-7, 26/12/2026). Thay ADR-35; sửa ADR-18 (câu "không dùng cookie để xác thực") và ADR-46
nhóm 2. Hướng đi do chủ shop chốt 24/12/2026: đăng nhập thẳng như Nhanh, không qua Cloudflare Access, 2 lớp làm sau.
Ngày: 26/12/2026
Kiểm bằng: test ở mục "Kiểm ở đâu" (chưa có, viết ở Bước 2 của PQ-7). Yêu cầu gốc: `docs/plan/ky-thuat/phan-quyen-may-chu.md`,
mục PR PQ-7. Mối đe dọa từng dòng: `docs/threat-model-m7.md` mục B1 đến B5.
Số 0051, 0052 đã có nhánh của Đơn hàng dùng.

## Bối cảnh

Hôm nay nhân viên vào bằng email qua Cloudflare Access có bước hai; CRM không giữ mật khẩu. ADR-35 cho phép đường mật khẩu
riêng nhưng bắt kèm bước hai, tắt sẵn, mở tối đa 24 giờ. Chủ shop muốn người quản lý tạo tên đăng nhập và mật khẩu như
Nhanh, và nhân viên vào thẳng trang CRM.

| Hướng | Được | Mất |
|---|---|---|
| **Mật khẩu của CRM, không còn Access (chọn)** | Đúng yêu cầu; không cần email; dùng được cho người bán bên ngoài | Một lớp; CRM tự chịu việc dò mật khẩu từ internet |
| Giữ Access, thêm mật khẩu phía sau | Hai lớp | Nhân viên đăng nhập hai lần, cần email; chủ shop đã bỏ |
| Mật khẩu kèm bước hai ngay | An toàn nhất | Chủ shop chốt làm sau |

## Rủi ro đang nhận

**Chỉ có một lớp.** Ai biết tên và mật khẩu của một người là vào được với đủ quyền của người đó: mật khẩu dùng chung với trang
khác đã lộ, bị nhìn trộm, bị lừa gõ vào trang giả, máy có mã độc. Không phần nào dưới đây chặn được khi mật khẩu đã lộ.
Giảm bằng: độ dài và danh sách cấm, khóa tạm, giới hạn theo IP, cảnh báo, đóng phiên từ xa. Hết rủi ro này khi có bước hai.

Các rủi ro nhận khác ghi ngay tại quyết định liên quan (2, 5, 9).

## Quyết định

### 1. Hai chế độ, không trộn

`STAFF_AUTH=access|password` (vai trò `api`), để trống là `access`; giá trị khác thì tiến trình không lên.

| | `access` (mặc định) | `password` |
|---|---|---|
| Nhận ra nhân viên bằng | header `Cf-Access-Jwt-Assertion`, như hôm nay | cookie `__Host-crm_session` |
| Thứ còn lại | cookie bị bỏ qua | thẻ Access bị bỏ qua; chỉ có thẻ mà không có cookie → 401 |
| Chưa có hay hết phiên | 401 `unauthenticated` như cũ | 401 `login_required`, trước chống trùng và handler: máy chủ chưa làm gì |
| `login`, `logout`, `listMySessions`, `revokeMySession` | 404 `not_found` như đường không có | chạy |
| `getMe` | không có `authMode` | `authMode: "password"` |
| Biến `ACCESS_*` | bắt buộc | không bắt buộc; nên giữ để lùi được |

Chọn bằng **một** chỗ rẽ lúc dựng máy chủ, không rẽ theo nội dung yêu cầu. Khóa dịch vụ của website không đi qua chỗ này.

### 2. Tìm shop trước khi có ngữ cảnh shop

- **Lúc đăng nhập:** chưa biết shop thì RLS trả 0 dòng ở mọi bảng nhân viên. Tên đăng nhập là duy nhất trong cả hệ thống, có dòng
  `staff_username` trong `platform.tenant_routes` (bảng định tuyến không RLS, cùng cách với `staff_email`). Tra được shop rồi mới mở
  `tenancy.WithTenant`. Không thêm hàm `SECURITY DEFINER` đọc bảng nhân viên, không nới RLS.
- **Ghi tuyến:** chỉ qua `platform.put_tenant_route` (thêm loại `staff_username`), hàm tự lấy shop từ ngữ cảnh. Trùng ở shop khác →
  23505; trùng trong shop do `UNIQUE (tenant_id, username)` chặn. Tuyến và tên ghi cùng transaction. Tên không đổi, không dùng lại.
- **Chuẩn hóa:** cắt khoảng trắng hai đầu, chữ thường, rồi đòi `^[a-z0-9._-]{3,50}$`. Chỉ ASCII nên không có hai tên nhìn giống
  nhau. Lúc đăng nhập, tên sai dạng đi đường "tên lạ", không báo lỗi riêng.
- **Lúc có phiên:** cookie là `v1.<mã shop>.<32 byte ngẫu nhiên, base64url>`. Mã shop chỉ chọn ngữ cảnh RLS, không phải bằng chứng: sửa nó thì
  tìm trong shop khác và không thấy `sha256` nào khớp. Băm **cả chuỗi**. Sai dạng → 401 `login_required`, không 500.
- **Nhận:** bảng định tuyến có tên đăng nhập dạng rõ và `crm_app` đọc được, như email hiện nay.

### 3. Mật khẩu

- argon2id `m = 19456 KiB, t = 2, p = 1`, muối 16 byte, kết quả 32 byte. Đúng một cấu hình tối thiểu của OWASP Password Storage Cheat
  Sheet (đọc 26/12/2026). Thư viện `golang.org/x/crypto/argon2`, hàm `IDKey(password, salt, time, memory KiB, threads, keyLen)`: chỉ sinh
  khóa, không có hàm mã hóa chuỗi hay so sánh, và panic khi `time` hoặc `threads` bằng 0. CRM tự ghi chuỗi PHC
  (`$argon2id$v=19$m=…,t=…,p=…$muối$băm`), so bằng `subtle.ConstantTimeCompare`, và **kiểm khoảng thông số đọc từ database trước khi băm**
  (chuỗi hỏng không được làm sập hay xin nhiều bộ nhớ). Thông số cũ thì băm lại ở lần đăng nhập đúng kế tiếp.
- `x/crypto` đang ở `go.mod` bản v0.60.0 (gián tiếp), thành trực tiếp; OSV 26/12/2026: 0 lỗ hổng cho bản này. ADR-44 đã chọn thư viện nên
  không ghi `docs/phu-thuoc.md`. Không thêm thư viện bọc argon2.
- NFC dùng `golang.org/x/text/unicode/norm` (đang gián tiếp trong `go.mod`), đã ghi một dòng ở `docs/phu-thuoc.md`.
- Lúc **đặt**: đưa về NFC (bộ gõ tiếng Việt ra hai dạng của cùng một chữ), 12 đến 128 ký tự, không nằm trong danh sách phổ biến, không chứa
  tên đăng nhập. So danh sách và tên bằng chữ thường. Lúc **đăng nhập** chỉ đưa về NFC, không áp luật, để không có câu trả lời riêng.
- Hợp đồng `login` không khai độ dài hay mẫu cho hai ô: khai thì lớp kiểm tự trả lỗi khác 401.

### 4. Một lần đăng nhập

1. Kiểm `Origin` và JSON; thân tối đa 4 KiB, đọc xong trong 10 giây (chỗ băm chưa bị giữ, gửi nhỏ giọt không chiếm được).
2. **Giữ chỗ theo IP** (quyết định 6). Hết chỗ → 429 `rate_limited` (mã đang có) kèm `Retry-After`.
3. **Lấy chỗ băm** (quyết định 8). Chờ quá 2 giây → 503 `retry_later`; chưa tính lần sai nào.
4. Tra shop theo tên.
5. Transaction ngắn: đọc người dùng, mật khẩu băm, và **tính trước một lần thử** (quyết định 5).
6. Băm đúng một lần, **ngoài** transaction. Tên lạ, chưa có mật khẩu: băm với chuỗi giả cùng thông số, sinh lúc khởi động.
7. Đúng: transaction tạo phiên (quyết định 7). Sai: ghi `login_attempts`, cảnh báo nếu vừa khóa.
8. Thất bại thì chờ tới mốc trả lời (dưới đây) rồi mới trả 401 `login_failed`.

**Chống dò tên.** Tên lạ, tên sai dạng, sai mật khẩu, đang khóa tạm, chưa đặt mật khẩu, bị quản lý khóa: cùng mã, cùng thân (trừ
`request_id`), cùng header, cùng đúng một lần băm. Băm bằng nhau chưa đủ: tên có thật còn thêm vài câu ghi database, đo nhiều lần là thấy. Nên
**mọi thất bại chỉ được trả ở bội số của 500 ms tính từ lúc nhận**. Một lần băm mất khoảng 16 ms trên máy Mac M5, máy chủ chậm hơn vài
lần vẫn trong mốc đầu. Lúc chờ không giữ chỗ băm, transaction hay kết nối. Đăng nhập đúng trả ngay.

429 và 503 chỉ phụ thuộc IP và tải, không phụ thuộc tên.

### 5. Khóa tạm và đếm lúc nhiều yêu cầu song song

5 lần sai trong 15 phút → khóa 15 phút, tính từ lần thứ 5.

**Đếm trước rồi mới băm.** Đọc số lần, băm, rồi mới tăng thì hàng trăm yêu cầu cùng lúc đều qua cửa trước khi lần sai đầu được ghi. Ở đây
một câu `UPDATE … RETURNING` có điều kiện vừa tăng `failed_count` vừa trả "lần này có được xét không"; khóa dòng của PostgreSQL xếp thứ tự các
yêu cầu. Kết quả: mỗi cửa sổ tối đa **5** mật khẩu được xét, dù gửi bao nhiêu cùng lúc hay chạy mấy tiến trình.

- Cửa sổ 15 phút đã qua, hoặc khóa đã hết: đếm lại từ 1. Lần thứ 5 đặt `locked_until`. Lần gõ trong lúc khóa vẫn tăng số đếm nhưng **không kéo dài
  khóa**.
- Đúng thì xóa đếm bằng `UPDATE` có điều kiện `locked_until IS NOT DISTINCT FROM <giá trị lúc giữ chỗ>`: người khác vừa làm khóa thì 0 dòng,
  coi là thất bại. Nhờ vậy không có phiên nào được cấp trong lúc khóa.
- Tiến trình chết sau khi đếm mà chưa băm: mất một lần thử. Chấp nhận, vì sai về phía chặt.

**Bị lợi dụng để khóa người khác.** Biết tên đăng nhập thì gõ sai 5 lần mỗi 15 phút là chặn được người đó đăng nhập, từ bất cứ đâu. Threat model cũ
chấp nhận vì đường Access không bị ảnh hưởng; **nay không còn đường đó nên lý do cũ hết đúng**. Hiện giảm bằng:

- Khóa tạm chỉ chặn đăng nhập **mới**. Người đang có phiên làm việc bình thường, tối đa 7 ngày.
- Cảnh báo ngay khi có người bị khóa; ≥ 3 người trong 10 phút là gấp. Tên đăng nhập không hiện ở chỗ công khai nào.
- Lối thoát: `crm identity set-password` trên máy chủ xóa khóa (PQ-8), hoặc lùi về `access`.

Vẫn còn: kẻ biết tên và đổi IP liên tục chặn được người đã hết phiên. Đề xuất bịt chỗ này ở "Chờ chốt", điểm A.

### 6. IP thật và giới hạn theo IP

- IP chỉ lấy từ `Cf-Connecting-Ip`. Không đọc `X-Forwarded-For` (khách tự chèn được), `X-Real-Ip`, `True-Client-Ip`.
- Tin được header này **không phải** nhờ Access mà nhờ máy không mở cổng nào: vào chỉ qua Cloudflare Tunnel
  (`TestProdCompose_OnlyCloudflareIngress`). Gỡ Access không đổi điều đó. Đổi sang proxy khác thì phải có tường lửa chỉ nhận Cloudflare hoặc mTLS
  trước; tài liệu Cloudflare cũng đòi xác thực đường Cloudflare tới máy gốc trước khi dùng header này để giới hạn.
- Thiếu hoặc sai header: `CRM_ENV` là `dev`, `test` thì dùng địa chỉ kết nối; `staging`, `production` thì **mọi yêu cầu như vậy chung một chỗ
  đếm**, tức chặt hơn chứ không bao giờ là không giới hạn, và ghi chỉ số để thấy cấu hình sai.
- Hai cấu hình Cloudflare không được bật: "Remove visitor IP headers", và Pseudo IPv4 kiểu "Overwrite Headers" (thay IP thật bằng IP băm).
- 20 lần sai mỗi IP trong 10 phút → 429. IPv6 tính theo khối /64. **Giữ chỗ trước, trả lại khi đúng hoặc 503:** số lần sai cộng số lần đang chạy
  không vượt 20, nên gửi song song không lọt.
- Đếm trong bộ nhớ tiến trình, cửa sổ trượt, có trần số địa chỉ: Valkey chưa có trong compose máy chủ, và khóa theo tài khoản (nằm ở
  database) mới là chốt. Khởi động lại thì đếm lại từ 0; chạy n tiến trình thì ngưỡng thật gấp n.
- **Nhận:** cả shop chung một đường mạng thì chung 20 lần sai. Không nới, vì đăng nhập đúng không tính.

### 7. Phiên

- Mã 32 byte `crypto/rand`; database chỉ giữ `sha256`. Mã không bao giờ nằm trong thân trả lời.
- Hết hạn khi 12 giờ không dùng hoặc 7 ngày từ lúc đăng nhập, máy chủ kiểm ở mỗi yêu cầu. `last_seen_at` chỉ ghi khi đã cũ hơn 5 phút, nên phiên
  có thể hết sớm hơn tối đa 5 phút, không bao giờ muộn hơn.
- Mỗi yêu cầu nạp lại trạng thái và quyền của người dùng (`LoadUserByID`), không đệm: khóa tài khoản, đổi quyền có hiệu lực ở yêu cầu kế tiếp.
- **Tạo phiên** trong một transaction: khóa `users` (`FOR SHARE`) → `user_credentials` → `user_sessions`. Kiểm lại người dùng còn hoạt
  động và **chuỗi băm đúng là chuỗi vừa so**. Thiếu bước này thì quản lý vừa đặt lại mật khẩu và đóng mọi phiên, một lần đăng nhập bằng mật khẩu cũ
  đang chạy dở vẫn tạo được phiên mới.
- Tối đa 5 phiên; quá thì đóng phiên lâu không dùng nhất. Đăng nhập luôn cấp mã mới; trình duyệt đang có phiên cũ thì phiên đó bị đóng.
- `logout` đóng phiên và xóa cookie. `revokeMySession` chỉ phiên của chính mình, của người khác → 404.
- Dọn: phiên hết hạn quá 30 ngày. `login_attempts` chỉ ghi thêm, không dọn; **không ghi các lần gõ trong lúc đang khóa** (chỉ đếm bằng chỉ số), nên
  người ngoài làm đầy bảng nhiều nhất 5 dòng mỗi 15 phút mỗi tài khoản. Không bao giờ ghi tên người ta gõ vào: hay có người gõ nhầm mật khẩu
  vào ô tên.

### 8. Bộ nhớ khi băm

Tối đa 4 lần băm cùng lúc, mỗi lần 19 MiB: 76 MiB trên 460 MiB (`GOMEMLIMIT` của `api`). Thư viện xin vùng nhớ mới mỗi lần (đo: 19,9 MB) nên bộ
nhớ thật có lúc cao hơn tới khi Go thu hồi. Chờ chỗ tối đa 2 giây rồi 503. Đặt mật khẩu (PQ-8) dùng chung 4 chỗ này. Một bộ chỗ cho cả tiến
trình, truyền vào lúc dựng máy chủ. **Nhận:** đánh dồn từ hàng nghìn IP làm chậm đăng nhập mới; người đang có phiên không bị.

### 9. Gửi lệnh thay (CSRF) và luật `Origin`

Từ khi dùng cookie, trình duyệt tự gửi danh tính theo, nên đây là phần thay cho "chỉ đọc header" của ADR-18.

- Lệnh ghi: `Origin` phải đúng nguyên văn một mục `CONSOLE_ORIGINS` và `content-type: application/json`; thiếu hay lạ → 403 `bad_origin`. Mã
  `origin.go` đang làm đúng vậy cho mọi lệnh ghi của nhân viên, không nới.
- **`login` cũng qua luật này** dù công khai: không thì trang khác đăng nhập nạn nhân vào tài khoản của kẻ xấu, khách nhập vào rơi vào tay họ.
- `SameSite=Strict` **không** chặn được trang cùng tên miền gốc: website bán hàng, ảnh, webhook đều là anh em của tên miền CRM. Vì vậy `Origin` là
  chốt chính, cookie là lớp thêm; và lệnh `GET` không được đổi dữ liệu nghiệp vụ.
- API không trả header CORS cho phép nguồn khác, nên trang khác không đọc được câu trả lời. Không thêm.
- Website bị chiếm cũng không đặt đè cookie phiên được: tiền tố `__Host-` cấm thuộc tính `Domain`.

### 10. Realtime

CRM không có WebSocket; `GET /api/v1/stream` là SSE, qua cùng bước xác thực như mọi route. Ở chế độ `password` luồng kiểm lại phiên mỗi 10
giây, phiên hết hay bị đóng, người dùng bị khóa thì đóng luồng; nối lại nhận 401 `login_required`. **Lần kiểm này không tính là "đang dùng"**, không
thì mở một tab là phiên không bao giờ nghỉ. Database lỗi tạm thì giữ luồng, quá 30 giây thì đóng. Chế độ `access` giữ như hôm nay. Sau này
có WebSocket: phải kiểm `Origin` lúc bắt tay, vì trình duyệt không áp CORS cho nó.

### 11. Cookie ở nơi không có HTTPS

Một tên, một bộ cờ ở mọi môi trường: `__Host-crm_session; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=604800`, không `Domain`. **Không** có nhánh "dev thì
bỏ `Secure`": nhánh đó mà lọt lên máy thật thì không ai thấy.

- Đo 26/12/2026: Chrome 159 nhận và gửi lại cookie này ở `http://localhost` và `http://127.0.0.1`. Dev dùng Chrome là đủ.
- Safari: các bản cũ không nhận cookie `Secure` trên http; WebKit có sửa 04/2026, chưa kiểm bản Safari nào đã có. Điện thoại vào bằng IP mạng nhà cũng
  không được. Cần thử hai ca này thì dùng bản có HTTPS.
- Test Go tự gắn cookie vào yêu cầu, không phụ thuộc trình duyệt.

### 12. Log, cảnh báo

- Không ghi tên đăng nhập, mật khẩu, mã phiên, cookie vào log, dấu vết, lỗi, cảnh báo hay audit. Nhắc người bằng `U-<8 ký tự đầu của mã>`. Kiểu chứa
  mật khẩu và mã phiên có `LogValue()` che.
- Audit: đăng nhập, đăng xuất, đóng phiên. Thất bại nằm ở `login_attempts`; tên lạ không thuộc shop nào nên chỉ vào chỉ số.
- Cảnh báo: một tài khoản vừa bị khóa (thường); ≥ 3 tài khoản bị khóa hoặc ≥ 50 lần sai (gồm tên lạ) trong 10 phút (gấp).

### 13. Hợp đồng: `x-authenticated` cho lệnh ghi

`logout` và `revokeMySession` không gắn với quyền nào: người chưa có quyền gì cũng phải thoát ra được. Hiện `routegen` và `guard` chỉ cho
`x-authenticated` trên route đọc. Nới cho lệnh ghi **chỉ chạm chính tài khoản người gọi**, và `TestRoutesPublicSetAndPermissions` liệt kê đích danh từng route.
PQ-8 (`/me/account`, `/me/password`) dùng cùng cách. Tập route công khai thêm đúng một: `login`.

`Cache-Control: no-store` đã có trên mọi câu trả lời của API (`internal/httpapi/middleware.go`), không phải thêm.

## Thứ còn phụ thuộc Cloudflare Access

| Thứ | Khi `STAFF_AUTH=password` và gỡ Access khỏi `crm.` |
|---|---|
| Khóa dịch vụ của website (`/api/v1/web/*`) | Không đổi: đọc `Authorization`, không đọc cookie. **Nhưng** đường này đang sau Access ở `crm.`, chỉ mở ở `web-api.` sau tường lửa theo IP. Gỡ Access là ai cũng gọi tới được qua `crm.` (vẫn cần khóa). Phải chặn `/api/v1/web/*` ở `crm.` trước khi gỡ |
| Đường `web-api.` tới cùng `crm-api` | `login` cũng tới được từ đây. `Origin` chặn; nên chỉ cho đi `/api/v1/web/*` |
| Webhook (`hooks.` → `crm-ingest`) | Không đổi: chưa bao giờ sau Access |
| `/health/*` | `live`, `ready` thành công khai (không có dữ liệu); `deep` vẫn đòi `HEALTH_TOKEN` |
| Tệp tĩnh của màn hình | Ai cũng tải được; không có bí mật (`gitleaks` quét lúc dựng) |
| Jaeger và công cụ vận hành | **Vẫn phải sau Access.** Chỉ gỡ ở `crm.` |
| `tools/devaccess`, `tools/loadkit`, `scripts/demo`, `tests/e2e` | Vẫn dùng `access`, là mặc định; không đổi ở PQ-7 |
| Hướng dẫn người duyệt của Meta (`docs/meta/app-review.md`) | Viết theo chính sách Access; sửa khi bật thật |

Trước khi gỡ Access còn cần: giới hạn tần suất của Cloudflare cho `POST /api/v1/auth/login` (nếu gói đang dùng có), và header CSP của `docs/RUNBOOK.md`
đã bật thật (`frame-ancestors 'none'` chặn nhúng trang).

## Đổi chế độ và đường lui (PQ-8 làm, cần OK deploy của chủ shop)

**Thứ tự** (khác plan, xem điểm D): đặt mật khẩu cho chủ và mọi nhân viên bằng lệnh trên máy chủ → chặn các đường ở bảng trên → đổi `STAFF_AUTH=password`, **Access
vẫn đứng trước** → chủ shop đăng nhập thử thật → gỡ Access khỏi `crm.`. Có trục trặc ở bất kỳ bước nào thì người ngoài vẫn chưa chạm tới được trang đăng nhập.

**Lui:** dựng lại Access ở `crm.` **trước**, rồi đổi lại `STAFF_AUTH=access`. Làm ngược thì không hở, chỉ là không ai vào được: API tự kiểm chữ ký thẻ, thiếu thẻ
là 401.

- Người chỉ có tên đăng nhập, không có email, không vào được ở chế độ `access`. Tài khoản chủ luôn phải có email.
- Phiên cũ không mất khi lui. Đổi lại `password` trong 7 ngày là dùng tiếp được; lui vì nghi lộ thì phải đóng mọi phiên trước.
- Bản cũ của máy chủ không biết `STAFF_AUTH` nên chạy `access`: an toàn. Nhưng bản trước PQ-7 đọc `email` như ô luôn có; đã tạo người không email
  (từ PQ-8) thì không lùi quá PQ-7.

Migration chỉ mở rộng: ba bảng mới, `users.username` cho phép trống, bỏ `NOT NULL` của `email`. Không ai bị đổi cách đăng nhập khi chưa đặt biến.

## Chờ chốt

Chặng 2 làm theo cột "Mặc định" nếu không có ý khác.

| | Vấn đề của plan | Mặc định | Đề xuất |
|---|---|---|---|
| A | Khóa tạm thành công cụ chặn người khác khi không còn Access (quyết định 5) | Đúng plan: chấp nhận, có cảnh báo và lối thoát | **Máy quen:** yêu cầu mang mã của một phiên cũ của đúng người đó (dòng còn giữ 30 ngày) thì đếm riêng trên dòng phiên đó, cũng 5 lần trong 15 phút, không bị khóa chung chặn. Phiên bị đóng vì khóa tài khoản hay đặt lại mật khẩu thì không tính. Tốn: 3 cột, cookie sống lâu hơn phiên, 3 test |
| B | "12 giờ không dùng" gần như không xảy ra khi tab còn mở: màn tự tải lại mỗi 20 giây và máy chủ không phân biệt được với người bấm. Máy để quên giữ phiên tới 7 ngày | Đúng plan: mọi yêu cầu trừ SSE đều tính là đang dùng | Màn hình tự đếm 12 giờ không chạm chuột, phím thì gọi `logout`. Máy chủ không đổi; phiên màn hình làm |
| C | Danh sách 10.000 mật khẩu phổ biến thông thường chủ yếu là chuỗi ngắn, mà CRM đã đòi 12 ký tự: phần lớn danh sách không bao giờ chặn được gì | Danh sách 10.000 mật khẩu phổ biến nhất **trong số từ 12 ký tự trở lên** | Như mặc định. Nguồn, giấy phép, số dòng ghi vào `docs/phu-thuoc.md`; tải tệp cần OK trước |
| D | Plan PQ-8 ghi "đăng nhập thử → đổi `STAFF_AUTH`". Không làm được: ở `access` thì `login` là 404 | Thứ tự ở mục trên | Sửa dòng RUNBOOK trong plan PQ-8 |

## Để lại PQ-8

Tạo tài khoản có tên và mật khẩu, đặt lại và tự đổi mật khẩu, khóa tài khoản đóng phiên trong cùng transaction, lệnh `set-password`, thông tin thêm của
`getMe`, RUNBOOK chuyển và lui. PQ-7 chưa có API nào ghi mật khẩu, nên bật `password` ngay sau PQ-7 thì không ai vào được.

## Kiểm ở đâu

Test viết ở Bước 2, thất bại trước: `TestPassword_Policy`, `TestLogin_LockAfterFive`, `TestLogin_SameAnswer`, `TestLogin_IPLimit`, `TestSession_Idle`, `TestSession_Max`,
`TestSession_OriginRequired`, `TestSession_TokenHashed`, `TestAuthMode_OnlyOne`, `TestLogs_NoCredentials` (plan). Thêm theo ADR này:
`TestLogin_ParallelEvaluatesFive` (20 yêu cầu cùng lúc, chỉ 5 được xét), `TestLogin_FailureFloor` (đồng hồ giả), `TestLogin_PasswordChangedMidway`,
`TestLogin_NeedsOrigin`, `TestLogin_OtherTenantCookie`, `TestLogin_HashBusy` (503, không tính lần sai), `TestClientIP_MissingInProduction`,
`TestStream_ClosesOnRevoke`, `TestStream_DoesNotTouchSession`, `TestAccessMode_LoginRoutesNotFound`, `TestSession_MaxFive`.

## Xem lại khi

Làm bước hai; có tài khoản bị chiếm; chạy nhiều tiến trình `api` (đếm IP chuyển sang Valkey); đổi cách đưa lưu lượng vào máy.
