# ADR-53 — Đăng nhập bằng tên đăng nhập và mật khẩu

Trạng thái: chờ reviewer (PR PQ-7, 26/12/2026; sửa 27/12/2026 theo reviewer). Thay ADR-35; sửa ADR-18 (câu "không dùng cookie để xác thực") và ADR-46
nhóm 2. Hướng đi do chủ shop chốt 24/12/2026: đăng nhập thẳng như Nhanh, không qua Cloudflare Access, 2 lớp làm sau.
Ngày: 26/12/2026
Kiểm bằng: test ở mục "Kiểm ở đâu". Yêu cầu gốc: `docs/plan/ky-thuat/phan-quyen-may-chu.md`,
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

Các rủi ro nhận khác ghi ngay tại quyết định liên quan (2, 5, 6, 7, 8).

## Quyết định

### 1. Hai chế độ, không trộn

`STAFF_AUTH=access|password` (vai trò `api`), để trống là `access`; giá trị khác thì tiến trình không lên.

| | `access` (mặc định) | `password` |
|---|---|---|
| Nhận ra nhân viên bằng | header `Cf-Access-Jwt-Assertion`, như hôm nay | cookie `__Host-crm_session` |
| Thứ còn lại | cookie bị bỏ qua | thẻ Access bị bỏ qua; chỉ có thẻ mà không có cookie → 401 |
| Chưa có hay hết phiên | 401 `unauthenticated` như cũ | 401 `login_required`, trước chống trùng và handler: máy chủ chưa làm gì |
| `login`, `logout`, `listMySessions`, `revokeMySession` | 404 `not_found` như đường không có, trả **trước** bước kiểm `Origin` (không thì ra 403, lộ là có đường) | chạy |
| `getMe` | không có `authMode` | `authMode: "password"` |
| Biến `ACCESS_*` | bắt buộc | không bắt buộc; nên giữ để lùi được |
| Biến `SESSION_KEYS` (quyết định 7) | không bắt buộc | bắt buộc, thiếu thì không lên |
| `CONSOLE_ORIGINS` ở `staging`, `production` | như cũ | mọi mục phải là `https://`, không thì không lên |

Chọn bằng **một** chỗ rẽ lúc dựng máy chủ, không rẽ theo nội dung yêu cầu. Khóa dịch vụ của website không đi qua chỗ này.

### 2. Tìm shop trước khi có ngữ cảnh shop

- **Lúc đăng nhập:** chưa biết shop thì RLS trả 0 dòng ở mọi bảng nhân viên. Tên đăng nhập là duy nhất trong cả hệ thống, có dòng
  `staff_username` trong `platform.tenant_routes` (bảng định tuyến không RLS, cùng cách với `staff_email`). Tra được shop rồi mới mở
  `tenancy.WithTenant`. Không thêm hàm `SECURITY DEFINER` đọc bảng nhân viên, không nới RLS.
- **Ghi tuyến:** chỉ qua `platform.put_tenant_route` (thêm loại `staff_username`), hàm tự lấy shop từ ngữ cảnh. Trùng ở shop khác →
  23505 (đủ 6 loại đang có phải giữ khi viết lại hàm: `carrier_account`, `fb_page`, `fakechat_page`, `service_key`, `zalo_oa`,
  `pancake_page`); trùng trong shop do `UNIQUE (tenant_id, username)` chặn. Tuyến và tên ghi cùng transaction. Tên không đổi, không dùng lại.
- **Chuẩn hóa:** cắt khoảng trắng hai đầu, chữ thường, rồi đòi `^[a-z0-9._-]{3,50}$`. Chỉ ASCII nên không có hai tên nhìn giống
  nhau. Lúc đăng nhập, tên sai dạng đi đường "tên lạ", không báo lỗi riêng.
- **Lúc có phiên:** cookie mang mã shop (dạng ở quyết định 7). Mã shop chỉ chọn ngữ cảnh RLS, không phải bằng chứng: dòng phiên tìm bằng
  `sha256` của **cả chuỗi**, nên sửa mã shop là không khớp. Mã toàn số 0 (`uuid.Nil`) coi là **sai dạng**: `tenancy.WithTenant` trả
  `ErrNoTenant` cho nó, để lọt là thành 500. Mọi cookie sai → 401 `login_required`, không 500.
- **Nhận:** bảng định tuyến có tên đăng nhập dạng rõ và `crm_app` đọc được, như email hiện nay.

### 3. Mật khẩu

- argon2id `m = 19456 KiB, t = 2, p = 1`, muối 16 byte, kết quả 32 byte. Đúng một cấu hình tối thiểu của OWASP Password Storage Cheat
  Sheet (đọc 26/12/2026). Thư viện `golang.org/x/crypto/argon2`, hàm `IDKey(password, salt, time, memory KiB, threads, keyLen)`: chỉ sinh
  khóa, không có hàm mã hóa chuỗi hay so sánh, và panic khi `time` hoặc `threads` bằng 0. CRM tự ghi chuỗi PHC
  (`$argon2id$v=19$m=…,t=…,p=…$muối$băm`), so bằng `subtle.ConstantTimeCompare`, và **kiểm khoảng thông số đọc từ database trước khi băm**
  (chuỗi hỏng không được làm sập hay xin nhiều bộ nhớ). Thông số cũ thì băm lại ở lần đăng nhập đúng kế tiếp, chỉ ở
  đường thường: đường máy quen không khóa `user_credentials`.
- `x/crypto` đang ở `go.mod` bản v0.60.0 (gián tiếp), thành trực tiếp; OSV 26/12/2026: 0 lỗ hổng cho bản này. ADR-44 đã chọn thư viện nên
  không ghi `docs/phu-thuoc.md`. Không thêm thư viện bọc argon2.
- NFC dùng `golang.org/x/text/unicode/norm` (đang gián tiếp trong `go.mod`), đã ghi một dòng ở `docs/phu-thuoc.md`.
- Lúc **đặt**: đưa về NFC (bộ gõ tiếng Việt ra hai dạng của cùng một chữ), 12 đến 128 ký tự, không thuộc loại dễ đoán (dưới đây), không chứa
  tên đăng nhập. So bằng chữ thường. Lúc **đăng nhập** chỉ đưa về NFC, không áp luật, để không có câu trả lời riêng.
- **Loại dễ đoán** (điều phối chốt 27/12/2026: luật trong mã, không tải danh sách; plan ghi 10.000 mật khẩu phổ biến, nhưng danh sách đó chủ yếu ngắn hơn
  12 ký tự nên hầu như không chặn được gì). Cấm khi có một trong các dấu hiệu:
  - toàn chữ số (ngày sinh, số điện thoại);
  - ít hơn 5 ký tự khác nhau; hoặc cả chuỗi là một đoạn lặp lại;
  - chỉ gồm dãy tăng, giảm, hàng phím hay đường chéo bàn phím (`1q2w3e4r5t6y`, `1qaz2wsx3edc`, `q1w2e3r4t5y6`, `zaq12wsxcde3`), kể cả ghép vài đoạn;
  - đổi `@→a`, `0→o`, `1→i` hoặc `l`, `3→e`, `$→s`, bỏ số và dấu, mà phần còn lại **ghép hoàn toàn** từ các từ trong một danh sách viết trong mã
    (`matkhau`, `password`, `admin`, `shop`, `elimaz`, `thoitrang`, `iloveyou`, `anhyeuem`, `qwerty`, tên người hay gặp…). Thử cả khi đổi và khi không đổi.
  **Bỏ sót:** chuỗi dài quen thuộc không theo mẫu nào. Chủ shop muốn thêm danh sách tải về thì thêm sau, không phải đổi gì khác.
- Hợp đồng `login` không khai độ dài hay mẫu cho hai ô: khai thì lớp kiểm tự trả lỗi khác 401.

### 4. Một lần đăng nhập

1. Kiểm `Origin` và JSON; thân tối đa 4 KiB, đọc xong trong 10 giây. Chưa giữ chỗ nào nên gửi nhỏ giọt không chiếm được gì.
2. **Giữ chỗ trong bộ nhớ, trước khi lấy chỗ băm.** Cookie máy (quyết định 5) đúng HMAC → giữ một chỗ của bộ đếm theo `sha256` mã máy: 20 lần sai trong
   10 phút, giữ trước và trả lại như IP. Cookie máy đã bị xóa dòng vẫn đúng HMAC, nên thiếu bộ đếm này thì một cookie cũ chiếm chỗ băm mãi. Không có
   cookie máy, sai HMAC, hoặc bộ đếm mã máy đã đầy → **giữ chỗ theo IP** (quyết định 6); hết chỗ → 429 `rate_limited` (mã đang có) kèm
   `Retry-After`.
3. **Lấy chỗ băm** (quyết định 8). Chờ quá 2 giây → 503 `retry_later`; chưa tính lần sai nào, trả lại mọi chỗ đã giữ. **Mốc giờ bắt đầu ở đây.**
4. Tra shop theo tên.
5. Transaction ngắn **tính trước một lần thử** vào đúng một bộ đếm (quyết định 5), đọc người dùng và mật khẩu băm. Thứ tự bắt buộc:
   (a) xem có phải máy quen của người này, đang không bị khóa → (b) không phải thì giữ chỗ theo IP nếu chưa giữ, hết chỗ → 429 → (c) rồi mới tăng
   bộ đếm. Nhận 429 thì **không** bộ đếm tài khoản nào tăng: không thì IP đã bị chặn vẫn khóa được người khác. 429 ở đây không băm, và cũng chờ mốc
   trả lời như thất bại.
6. Băm đúng một lần, **ngoài** transaction. Tên lạ, chưa có mật khẩu: băm với chuỗi giả cùng thông số, sinh lúc khởi động. Bước 5 lỗi cũng
   băm đúng một lần, và **luôn là thất bại** dù mật khẩu đúng. Xong thì trả chỗ băm.
7. Đúng: transaction tạo phiên (quyết định 7). Sai: ghi `login_attempts`, cảnh báo nếu vừa khóa.
8. Thất bại thì chờ tới mốc trả lời rồi mới trả 401 `login_failed`.

**Chống dò tên.** Tên lạ, tên sai dạng, sai mật khẩu, đang khóa tạm, chưa đặt mật khẩu, bị quản lý khóa: cùng mã, cùng thân (trừ
`request_id`), cùng header, cùng đúng một lần băm. Băm bằng nhau chưa đủ: tên có thật còn thêm vài câu ghi database, đo nhiều lần là thấy.

- **Mọi thất bại chỉ được trả ở bội số của 500 ms, tính từ lúc đã đọc xong thân VÀ đã có chỗ băm.** Tính từ lúc nhận yêu cầu thì lộ: người
  dò giữ thân tới sát mốc, hoặc dồn hàng chờ băm, để vài ms chênh nhau rơi sang hai mốc khác nhau, thành chênh 500 ms. Hai khoảng chờ đó người
  ngoài điều khiển được nên không được nằm trong đồng hồ.
- Tên lạ cũng mở transaction ở bước 5, với một mã shop ngẫu nhiên (0 dòng), để cùng phải chờ kết nối của pool như tên thật.
- **Lỗi ở bước 5 đến 7 trả như thất bại thường**, không 503 hay 500: `lock_timeout` chỉ xảy ra khi có dòng để khóa, tức tên có thật; lỗi ở bước 7
  chỉ xảy ra khi mật khẩu đúng. Lỗi vẫn vào chỉ số và log (không kèm tên). Database hỏng từ bước 4 thì ai cũng 503 như nhau. **Mất:** lỗi thoáng
  qua lúc gõ đúng hiện là "sai mật khẩu", gõ lại là vào.
- Bước 5 chạy **một lần**, chờ khóa tối đa 100 ms, cả bước tối đa 300 ms. `RetryTx` hôm nay luôn chạy lại 3 lần (với `TxAPI` là hơn 4 giây, đủ
  thấy tên có thật), nên có thêm lựa chọn chạy một lần. **Bước 7 cũng vậy:** một
  lần, chờ khóa tối đa 100 ms, cả bước tối đa 300 ms, để lỗi ở đó không trượt sang mốc sau.
- Một lần băm khoảng 16 ms trên máy Mac M5. Trên máy chủ, cả một lần thất bại phải xong dưới 500 ms ở p99; đo ở PQ-8 trước khi gỡ Access, không đạt
  thì nâng mốc.
- Lúc chờ mốc không giữ chỗ băm, transaction hay kết nối. Đăng nhập đúng trả ngay.

**Ngắt kết nối giữa chừng vẫn tính lần sai.** Từ khi có chỗ băm, việc chạy tới hết bằng ngữ cảnh không bị hủy theo yêu cầu; ngắt không trả lại lần
thử nào (tài khoản, máy quen hay IP). Nếu không, gửi rồi ngắt là đoán miễn phí.

429 và 503 không cho biết tên có thật hay không: 503 chỉ theo tải; 429 theo IP, và với người cầm cookie máy quen thì theo việc máy đó có quen tên này
không, tên lạ và người khác cho cùng kết quả.

### 5. Khóa tạm, đếm lúc nhiều yêu cầu song song, máy quen

5 lần sai trong 15 phút → khóa 15 phút, tính từ lần thứ 5.

**Đếm trước rồi mới băm.** Đọc số lần, băm, rồi mới tăng thì hàng trăm yêu cầu cùng lúc đều qua cửa trước khi lần sai đầu được ghi. Ở đây
một câu `UPDATE … RETURNING` có điều kiện vừa tăng `failed_count` vừa trả "lần này có được xét không"; khóa dòng của PostgreSQL xếp thứ tự các
yêu cầu. Kết quả: mỗi cửa sổ của một bộ đếm tối đa **5** mật khẩu được xét, dù gửi bao nhiêu cùng lúc hay chạy mấy tiến trình.

- Cửa sổ 15 phút đã qua, hoặc khóa đã hết: đếm lại từ 1. Lần thứ 5 đặt `locked_until`. Lần gõ trong lúc khóa vẫn tăng số đếm nhưng **không kéo dài
  khóa**.
- Đúng thì xóa đếm bằng `UPDATE` có điều kiện `locked_until IS NOT DISTINCT FROM <giá trị lúc giữ chỗ>`: người khác vừa làm khóa thì 0 dòng,
  coi là thất bại. Nhờ vậy không có phiên nào được cấp trong lúc bộ đếm đó bị khóa.
- Tiến trình chết sau khi đếm mà chưa băm: mất một lần thử. Chấp nhận, vì sai về phía chặt.

**Bị lợi dụng để khóa người khác.** Biết tên đăng nhập thì gõ sai 5 lần mỗi 15 phút là chặn được người đó đăng nhập, từ bất cứ đâu. Threat model cũ
chấp nhận vì còn đường Access; nay không còn. Mức thật: 20 lần sai mỗi IP trong 10 phút là 30 lần trong 15 phút, nên **một IP, không cần đổi, giữ khóa
được khoảng 6 người liên tục**. Người đang có phiên không bị, nhưng phiên hết sau 12 giờ không dùng: máy tắt qua đêm là sáng hôm sau cả nhóm không
vào được. Vì vậy làm **máy quen** ngay trong PQ-7.

**Máy quen** (điều phối chốt 26/12/2026)

- Cookie riêng `__Host-crm_device`, cùng bộ cờ với cookie phiên, `Max-Age` 90 ngày: `v1.<32 byte ngẫu nhiên>.<HMAC>`. Khóa HMAC như quyết định 7.
- Bảng `identity.user_devices`: `sha256` của phần đứng trước HMAC, người dùng, hạn, lần dùng cuối, bộ đếm riêng (`failed_count`, `first_failed_at`,
  `locked_until`). Một dòng cho mỗi **cặp máy và người**: hai người dùng chung một máy có hai dòng cùng một mã.
- Chỉ cấp sau đăng nhập đúng, và gia hạn lại 90 ngày ở mỗi lần đăng nhập đúng. Đăng xuất **không** xóa. Mã trình duyệt gửi lên chỉ được dùng tiếp khi
  database đang có mã đó; không thì cấp mã mới. Mỗi lần gia hạn ký lại bằng khóa HMAC mới nhất; vì
  `sha256` không gồm HMAC nên không phải sửa dòng nào, và bỏ khóa cũ sau 90 ngày là an toàn.
- Tối đa **10 máy** mỗi người, quá thì bỏ máy lâu không dùng nhất. Chỉ người đăng nhập đúng mới thêm được máy nên người ngoài không đẩy máy ra được.
- **Không thay mật khẩu.** Nó chỉ đổi bộ đếm: 5 lần trong 15 phút của riêng dòng đó, cũng đếm trước khi băm; bỏ qua khóa chung và giới hạn IP.
  Trong bộ nhớ còn một bộ đếm theo mã máy, đứng trước chỗ băm (quyết định 4, bước 2). Bộ đếm riêng bị khóa thì thất bại như thường, **không** rơi về bộ đếm chung, và từ đó phải giữ chỗ theo IP (không thì một cookie bắt máy chủ băm
  mãi).
- Đăng nhập đúng từ máy quen chỉ xóa bộ đếm của nó, không xóa khóa chung: không thì người dò được lợi mỗi khi chủ tài khoản đăng nhập.
- Khóa tài khoản hay đặt lại mật khẩu thì xóa mọi máy quen của người đó, cùng transaction (PQ-8).
- Cookie sai, hết hạn, của người khác: đi đường thường, cùng câu trả lời, cùng mốc giờ.
- Mất cookie này: người lấy được chỉ có thêm 5 lần đoán mỗi 15 phút, và không bị khóa chung chặn.

**Phần còn hở, nhận:** khi đang bị người ngoài giữ khóa thì **không vào được** từ máy mới, trình duyệt ẩn danh, máy vừa xóa cookie, máy quá 90 ngày, và
người **vừa bị đặt lại mật khẩu** (mọi máy quen đã xóa). Với các ca này còn: cảnh báo ngay khi có người bị khóa (≥ 3 người trong 10 phút là gấp);
`crm identity set-password` trên máy chủ xóa khóa chung (PQ-8), phải đăng nhập ngay sau đó; chặn IP đó ở Cloudflare; hoặc lùi về `access`.

### 6. IP thật và giới hạn theo IP

- IP chỉ lấy từ `Cf-Connecting-Ip`. Không đọc `X-Forwarded-For` (khách tự chèn được), `X-Real-Ip`, `True-Client-Ip`.
- Tin được header này **không phải** nhờ Access mà nhờ máy không mở cổng nào: vào chỉ qua Cloudflare Tunnel
  (`TestProdCompose_OnlyCloudflareIngress`). Gỡ Access không đổi điều đó. Đổi sang proxy khác thì phải có tường lửa chỉ nhận Cloudflare hoặc mTLS
  trước; tài liệu Cloudflare cũng đòi xác thực đường Cloudflare tới máy gốc trước khi dùng header này để giới hạn.
- Thiếu hoặc sai header: `CRM_ENV` là `dev`, `test` thì dùng địa chỉ kết nối; `staging`, `production` thì **mọi yêu cầu như vậy chung một chỗ
  đếm**, tức chặt hơn chứ không bao giờ là không giới hạn, và ghi chỉ số để thấy cấu hình sai.
- Hai cấu hình Cloudflare không được bật: "Remove visitor IP headers", và Pseudo IPv4 kiểu "Overwrite Headers" (thay IP thật bằng IP băm).
- Ngưỡng, cửa sổ trượt 10 phút, quá là 429:

  | Loại | Đếm theo | Ngưỡng |
  |---|---|---|
  | IPv4 | từng địa chỉ | 20 lần sai |
  | IPv6 | khối /64 | 20 lần sai |
  | IPv6 | khối /48, cùng lúc với /64 | 100 lần sai |

  Chỉ có /64 thì một khối /48 (cỡ thường được cấp) cho 65.536 chỗ đếm. `::ffff:a.b.c.d` đưa về IPv4 trước khi đếm (`netip.Addr.Unmap`), không
  thì cả internet IPv4 chung một /64, hoặc mỗi địa chỉ được đếm hai nơi.
- **Giữ chỗ trước, trả lại khi đúng hoặc 503:** số lần sai cộng số lần đang chạy không vượt ngưỡng, nên gửi song song không lọt. IPv6 giữ cả hai tầng
  trong một lần khóa bộ nhớ, thiếu một tầng là không giữ tầng nào.
- Đếm trong bộ nhớ tiến trình: Valkey chưa có trong compose máy chủ, và khóa theo tài khoản (nằm ở database) mới là chốt. Khởi động lại thì
  đếm lại từ 0; chạy n tiến trình thì ngưỡng thật gấp n.
- **Đầy trần 200.000 chỗ đếm:** bỏ các chỗ đã hết cửa sổ trước. Vẫn đầy thì **giữ nguyên mọi số đếm đang có** (ai đang bị chặn vẫn bị chặn), còn địa
  chỉ **mới** được đi tiếp mà không đếm theo IP, và cảnh báo gấp. Không xóa số cũ: xóa là người dò tự gỡ chặn cho mình bằng cách làm đầy bảng. Không
  chặn địa chỉ mới: chặn là cả shop không vào được. Người có từng ấy địa chỉ vốn đã vượt được giới hạn IP; khóa tài khoản và 4 chỗ băm vẫn đứng.
- **Nhận:** cả shop chung một đường mạng thì chung 20 lần sai; máy quen không bị. Không nới, vì đăng nhập đúng không
  tính.

### 7. Phiên

- Cookie `v1.<mã shop>.<32 byte ngẫu nhiên>.<HMAC>`, hai phần sau là base64url không đệm: đúng 127 ký tự, dài hay ngắn hơn là sai dạng, dừng ngay.
  Phần ngẫu nhiên từ `crypto/rand`; database chỉ giữ `sha256` cả chuỗi. Mã không bao giờ nằm trong thân trả lời.
- **Kiểm HMAC trước khi chạm database.** Tìm phiên phải mở transaction, và việc này đứng trước mọi giới hạn tần suất: không có HMAC thì cookie
  rác từ một máy đủ chiếm hết pool 20 kết nối của `api`, cả người đang làm việc cũng đứng. Thứ tự: độ dài → dạng, mã shop khác 0 → HMAC-SHA256, so
  bằng `hmac.Equal` → `sha256` → database. Ba bước đầu sai là 401, 0 kết nối. HMAC tính trên nhãn loại cookie (`session` hoặc `device`) cộng phần
  đứng trước nó, nên cookie máy không dùng làm cookie phiên được.
- **Khóa HMAC** ở biến `SESSION_KEYS`, dạng như `FIELD_ENC_KEYS` (`<key_id>:<base64 32 byte>,…`, đọc bằng `keyspec`): khóa đầu ký, mọi khóa kiểm.
  Khóa riêng, không dùng chung `CACHE_KEY_SECRET` (tùy chọn, thiếu thì mỗi tiến trình một khóa ngẫu nhiên) hay `FIELD_ENC_KEYS`.
  Xoay: thêm khóa mới lên đầu, khởi động lại `api`; bỏ khóa cũ sau **90 ngày** (hạn của máy quen; phiên chỉ cần 7 ngày). Bỏ sớm thì
  phiên và máy quen ký bằng nó hết hiệu lực. Nghi lộ thì thay ngay, mọi người đăng nhập lại. Lộ khóa này **không** cho vào CRM (vẫn cần mã khớp
  `sha256` trong database), chỉ mất lớp chặn cookie rác.
- **Còn lại, nhận:** người từng có phiên thật giữ cookie đã hết hạn vẫn mở được transaction. Chặn ở giới hạn tần suất của Cloudflare.
- Hết hạn khi 12 giờ không dùng hoặc 7 ngày từ lúc đăng nhập, máy chủ kiểm ở mỗi yêu cầu. `last_seen_at` chỉ ghi khi đã cũ hơn 5 phút, nên phiên
  có thể hết sớm hơn tối đa 5 phút, không bao giờ muộn hơn.
- Mỗi yêu cầu nạp lại trạng thái và quyền của người dùng (`LoadUserByID`), không đệm: khóa tài khoản, đổi quyền có hiệu lực ở yêu cầu kế tiếp.
- **Tạo phiên** trong một transaction: khóa `users` (`FOR NO KEY UPDATE`, để hai lần đăng nhập cùng người không cùng vượt trần phiên, trần máy) →
  `user_credentials` (chỉ đường thường; đường máy quen chỉ đọc, nên không phải chờ người đang gõ sai) → `user_devices` → `user_sessions`. Mọi chỗ
  đổi mật khẩu hay khóa tài khoản phải khóa `users` trước. Kiểm lại người dùng còn hoạt động và **chuỗi băm đúng là chuỗi vừa so**.
  Thiếu bước này thì quản lý vừa đặt lại mật khẩu và đóng mọi phiên, một lần đăng nhập bằng mật khẩu cũ đang chạy dở vẫn tạo được phiên mới.
- Tối đa 5 phiên; quá thì đóng phiên lâu không dùng nhất. Đăng nhập luôn cấp mã mới; trình duyệt đang có phiên cũ thì phiên
  đó bị đóng trong cùng transaction, kể cả của người khác cùng shop; phiên của shop khác thì để tự hết hạn.
- `logout` đóng phiên và xóa cookie. `revokeMySession` chỉ phiên của chính mình, của người khác → 404.
- Dọn: phiên hết hạn quá 30 ngày, máy quen hết hạn. `login_attempts` chỉ ghi thêm, không dọn; **không ghi các lần gõ trong lúc đang khóa** (chỉ đếm bằng chỉ số), nên
  người ngoài làm đầy bảng nhiều nhất 5 dòng mỗi 15 phút mỗi bộ đếm. Không bao giờ ghi tên người ta gõ vào: hay có người gõ nhầm mật khẩu
  vào ô tên.

### 8. Bộ nhớ khi băm

Tối đa 4 lần băm cùng lúc, mỗi lần 19 MiB: 76 MiB trên 460 MiB (`GOMEMLIMIT` của `api`). Thư viện xin vùng nhớ mới mỗi lần (đo: 19,9 MB) nên bộ
nhớ thật có lúc cao hơn tới khi Go thu hồi. Chờ chỗ tối đa 2 giây rồi 503. Đặt mật khẩu (PQ-8) dùng chung 4 chỗ này. Một bộ chỗ cho cả tiến
trình, truyền vào lúc dựng máy chủ. **Nhận:** đánh dồn từ nhiều IP làm chậm hoặc 503 đăng nhập **mới**, kể cả từ máy quen (chung 4 chỗ
băm); người đang có phiên chỉ bị nếu băm chiếm hết CPU. Số 76 MiB và 4 chỗ mới tính trên giấy và đo trên máy Mac, **chưa đo trên máy chủ**. PQ-8 phải
đo tải băm trên máy chủ trước khi gỡ Access: 4 lần băm liên tục, xem bộ nhớ của `api`, thời gian các route khác và p99 của một lần thất bại; không đạt thì
giảm số chỗ hay nâng mốc 500 ms.

### 9. Gửi lệnh thay (CSRF) và luật `Origin`

Từ khi dùng cookie, trình duyệt tự gửi danh tính theo, nên đây là phần thay cho "chỉ đọc header" của ADR-18.

- Lệnh ghi: `Origin` phải đúng nguyên văn một mục `CONSOLE_ORIGINS` và `content-type: application/json`; thiếu hay lạ → 403 `bad_origin`. Mã
  `origin.go` đang làm đúng vậy cho mọi lệnh ghi của nhân viên. Ngoại lệ duy nhất (chủ shop duyệt 27/12/2026, ADR-54):
  `uploadConversationMedia` nhận đúng `application/octet-stream` thay cho JSON, `Origin` vẫn phải khớp.
- **`login` cũng qua luật này** dù công khai: không thì trang khác đăng nhập nạn nhân vào tài khoản của kẻ xấu, khách nhập vào rơi vào tay họ.
- `SameSite=Strict` **không** chặn được trang cùng tên miền gốc: website bán hàng, ảnh, webhook đều là anh em của tên miền CRM. Vì vậy `Origin` là
  chốt chính, cookie là lớp thêm; và lệnh `GET` không được đổi dữ liệu nghiệp vụ.
- API không trả header CORS cho phép nguồn khác, nên trang khác không đọc được câu trả lời. Không thêm.
- Website bị chiếm cũng không đặt đè cookie phiên được: tiền tố `__Host-` cấm thuộc tính `Domain`.

### 10. Realtime

CRM không có WebSocket; `GET /api/v1/stream` là SSE, qua cùng bước xác thực như mọi route. Ở chế độ `password` luồng kiểm lại phiên mỗi 10
giây, phiên hết hay bị đóng, người dùng bị khóa thì đóng luồng; nối lại nhận 401 `login_required`. **Quyền
hay phạm vi kho, Page đổi so với lúc mở luồng cũng đóng luồng**: `Subscribe` chụp quyền một lần, để yên thì người bị gỡ quyền vẫn nhận tin tới khi
tải lại trang; nối lại là có quyền mới. **Lần kiểm này không tính là "đang dùng"**, không
thì mở một tab là phiên không bao giờ nghỉ. Database lỗi tạm thì giữ luồng, quá 30 giây thì đóng. Chế độ `access` giữ như hôm nay. Sau này
có WebSocket: phải kiểm `Origin` lúc bắt tay, vì trình duyệt không áp CORS cho nó.

### 11. Cookie ở nơi không có HTTPS

Một bộ cờ ở mọi môi trường (cookie máy quen chỉ khác tên và `Max-Age=7776000`): `__Host-crm_session; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=604800`, không `Domain`. **Không** có nhánh "dev thì
bỏ `Secure`": nhánh đó mà lọt lên máy thật thì không ai thấy.

- Đo 26/12/2026: Chrome 159 nhận và gửi lại cookie này ở `http://localhost` và `http://127.0.0.1`. Dev dùng Chrome là đủ.
- Safari: các bản cũ không nhận cookie `Secure` trên http; WebKit có sửa 04/2026, chưa kiểm bản Safari nào đã có. Điện thoại vào bằng IP mạng nhà cũng
  không được. Cần thử hai ca này thì dùng bản có HTTPS.
- Test Go tự gắn cookie vào yêu cầu, không phụ thuộc trình duyệt.

### 12. Log, cảnh báo

- Không ghi tên đăng nhập, mật khẩu, mã phiên, cookie vào log, dấu vết, lỗi, cảnh báo hay audit. Nhắc người bằng `U-<8 ký tự đầu của mã>`. Kiểu chứa
  mật khẩu và mã phiên có `LogValue()` che.
- Audit: đăng nhập, đăng xuất, đóng phiên. Thất bại nằm ở `login_attempts`; tên lạ không thuộc shop nào nên chỉ vào chỉ số.
- Cảnh báo: một tài khoản vừa bị khóa (thường); ≥ 3 tài khoản bị khóa hoặc ≥ 50 lần sai (gồm tên lạ) trong 10 phút, hoặc
  bảng đếm IP đầy (gấp).

### 13. Hợp đồng: `x-authenticated` cho lệnh ghi

`logout` và `revokeMySession` không gắn với quyền nào: người chưa có quyền gì cũng phải thoát ra được. Hiện `routegen` và `guard` chỉ cho
`x-authenticated` trên route đọc. Nới cho lệnh ghi **chỉ chạm chính tài khoản người gọi**, và `TestRoutesPublicSetAndPermissions` liệt kê đích danh từng route.
PQ-8 (`/me/account`, `/me/password`) dùng cùng cách. Tập route công khai thêm đúng một: `login`.

`Cache-Control: no-store` đã có trên mọi câu trả lời của API (`internal/httpapi/middleware.go`), không phải thêm.

## Thứ còn phụ thuộc Cloudflare Access

| Thứ | Khi `STAFF_AUTH=password` và gỡ Access khỏi `crm.` |
|---|---|
| Khóa dịch vụ của website (`/api/v1/web/*`) | Không đổi: đọc `Authorization`, không đọc cookie. **Nhưng** đường này đang sau Access ở `crm.`; gỡ Access là ai cũng gọi tới được (vẫn cần khóa). **BẮT BUỘC chặn `/api/v1/web/*` ở `crm.` trước khi gỡ**, thử từ ngoài |
| Đường `web-api.` tới cùng `crm-api` | `login` và mọi route nhân viên cũng tới được từ đây. `Origin` **không** chặn được: nó chỉ ngăn trình duyệt của người khác, `curl` tự đặt được. Tường lửa theo IP của `docs/RUNBOOK.md` là lớp duy nhất. **BẮT BUỘC: `web-api.` chỉ cho đi `/api/v1/web/*`, đường khác trả 404 ở Cloudflare, trước khi gỡ Access.** Thử từ ngoài: `curl` có `Origin` đúng tới `https://web-api.<tên miền>/api/v1/auth/login` và `/api/v1/me`, từ máy lạ và từ máy website, đều không được tới `crm-api` |
| Webhook (`hooks.` → `crm-ingest`) | Không đổi: chưa bao giờ sau Access |
| `/health/*` | `live`, `ready` thành công khai (không có dữ liệu); `deep` vẫn đòi `HEALTH_TOKEN` |
| Tệp tĩnh của màn hình | Ai cũng tải được; không có bí mật (`gitleaks` quét lúc dựng) |
| Jaeger và công cụ vận hành | **Vẫn phải sau Access.** Chỉ gỡ ở `crm.` |
| `tools/devaccess`, `tools/loadkit`, `scripts/demo`, `tests/e2e` | Vẫn dùng `access`, là mặc định; không đổi ở PQ-7 |
| Hướng dẫn người duyệt của Meta (`docs/meta/app-review.md`) | Viết theo chính sách Access; sửa khi bật thật |

Trước khi gỡ Access còn cần: giới hạn tần suất của Cloudflare cho `POST /api/v1/auth/login` (nếu gói đang dùng có), và header CSP của `docs/RUNBOOK.md`
đã bật thật (`frame-ancestors 'none'` chặn nhúng trang).

## Đổi chế độ và đường lui (PQ-8 làm, cần OK deploy của chủ shop)

**Thứ tự** (plan PQ-8 đã sửa theo): đặt `SESSION_KEYS` và mật khẩu cho chủ, mọi nhân viên → chặn các đường ở bảng trên, thử từ ngoài → đo tải băm trên máy chủ →
đổi `STAFF_AUTH=password`, **Access vẫn đứng trước** → chủ shop đăng nhập thử thật → gỡ Access khỏi `crm.`. Có trục trặc ở bất kỳ bước nào thì người ngoài vẫn chưa chạm tới được trang đăng nhập.

**Lui:** dựng lại Access ở `crm.` **trước**, rồi đổi lại `STAFF_AUTH=access`. Làm ngược thì không hở, chỉ là không ai vào được: API tự kiểm chữ ký thẻ, thiếu thẻ
là 401.

- Người chỉ có tên đăng nhập, không có email, không vào được ở chế độ `access`. Tài khoản chủ luôn phải có email.
- Phiên cũ không mất khi lui. Đổi lại `password` trong 7 ngày là dùng tiếp được; lui vì nghi lộ thì phải đóng mọi phiên trước.
- Bản cũ của máy chủ không biết `STAFF_AUTH` nên chạy `access`: an toàn. Nhưng bản trước PQ-7 đọc `email` như ô luôn có; đã tạo người không email
  (từ PQ-8) thì không lùi quá PQ-7.

Migration chỉ mở rộng: bốn bảng mới (`user_credentials`, `user_devices`, `user_sessions`, `login_attempts`), `users.username` cho phép trống, bỏ `NOT NULL` của `email`. Không ai bị đổi cách đăng nhập khi chưa đặt biến.

## Đã chốt với điều phối

Máy quen làm ngay (quyết định 5); mật khẩu dễ đoán theo luật trong mã, không tải tệp (quyết định 3); việc phiên không nghỉ khi tab mở để sau (mục dưới); thứ tự
chuyển chế độ sửa trong plan PQ-8.

## Để sau

"12 giờ không dùng" gần như không xảy ra khi tab còn mở: màn tự tải lại mỗi 20 giây và máy chủ không phân biệt được với người bấm. PQ-7 theo plan, mọi yêu cầu
trừ SSE đều tính là đang dùng, nên máy để quên giữ phiên tới 7 ngày. Cách sửa khi làm: màn hình tự đếm 12 giờ không chạm chuột, phím thì gọi
`logout`; máy chủ không đổi.

## Việc chặng 2 phải nhớ ở cấu hình

`docker/compose.prod.yml`, `crm-api`: hôm nay chưa truyền `STAFF_AUTH` (đặt trong tệp `.env` cũng không tới tiến trình) và đòi `ACCESS_*` bằng `${…:?}`. Đổi thành
`STAFF_AUTH: ${STAFF_AUTH:-access}`, `SESSION_KEYS: ${SESSION_KEYS:-}`, `ACCESS_*: ${…:-}`; việc đòi đủ biến theo chế độ do `internal/platform/config` làm, thiếu
thì tiến trình không lên. Thêm dòng vào `docker/compose.prod.env.example`.

## Để lại PQ-8

Tạo tài khoản có tên và mật khẩu, đặt lại và tự đổi mật khẩu, khóa tài khoản đóng phiên trong cùng transaction, lệnh `set-password`, thông tin thêm của
`getMe`, RUNBOOK chuyển và lui. PQ-7 chưa có API nào ghi mật khẩu, nên bật `password` ngay sau PQ-7 thì không ai vào được.

PQ-8 đã làm (27/12/2026), những điều chốt thêm:

- Ba đường tài khoản của mình (`GET`, `PUT /api/v1/me/account`, `PUT /api/v1/me/password`) trả 404 ở chế độ `access`, như các đường đăng nhập: ở chế độ đó email
  là danh tính do Access xác nhận, tự đổi là tự khóa mình ngoài cửa. Tạo tài khoản và đặt lại mật khẩu chạy ở cả hai chế độ, để chuẩn bị xong người trước khi đổi.
- Mã băm thân lưu cùng khóa chống trùng được bọc HMAC bằng khóa ngẫu nhiên của tiến trình khi thân có mật khẩu: sha256 trần cho người đọc được bảng dò mật khẩu nhanh
  hơn argon2id rất nhiều. Đổi lại: gửi lại cùng khóa sau khi máy chủ khởi động lại nhận 422, không nhận kết quả cũ.
- `updateMyAccount` khai `no-replay`, nên email, SĐT không nằm trong khóa chống trùng; gửi lại cùng khóa nhận 409 `already_processed`.
- Lệnh trên máy chủ ghi chỉ số `login_password_server` trước rồi mới đổi mật khẩu; worker gửi cảnh báo gấp `password-server` mỗi lần. Ghi chỉ số lỗi thì không đổi gì.

`must_change` (**không dùng**, chốt 27/12/2026; phần dưới giữ để tra): PQ-7 chỉ tạo cột, mặc định `false`, chưa đọc. Plan và hợp đồng màn chưa nói ai đặt nó, màn hiện gì; PQ-8 phải chốt.
Nếu dùng thì **máy chủ** chặn mọi route trừ `getMe`, đổi mật khẩu, `logout`; chỉ nhắc trên màn là không đủ.

`changeMyPassword` xóa các máy quen **khác** của người đó, giữ máy đang dùng, cùng transaction với đóng các phiên khác (đã chốt).

## Kiểm ở đâu

Test ở `internal/modules/identity`, `internal/httpapi`, `internal/platform/{config,db,observability,tenancy}`: `TestPassword_Policy`, `TestLogin_LockAfterFive`, `TestLogin_SameAnswer`, `TestLogin_IPLimit`, `TestSession_Idle`, `TestSession_Max`,
`TestSession_OriginRequired`, `TestSession_TokenHashed`, `TestAuthMode_OnlyOne`, `TestLogs_NoCredentials` (plan). Thêm theo ADR này:
`TestLogin_ParallelEvaluatesFive` (20 yêu cầu cùng lúc, chỉ 5 được xét), `TestLogin_FailureFloor` (đồng hồ giả: thân tới muộn, chờ chỗ
băm lâu, mốc vẫn tính từ lúc có chỗ băm), `TestLogin_LockTimeoutLooksFailed` (dòng đang bị khóa → 401 như thường, không 503; cả ở bước 7), `TestLogin_PasswordChangedMidway`,
`TestLogin_NeedsOrigin`, `TestLogin_OtherTenantCookie`, `TestSession_BadCookieNoDB` (rác, sai HMAC, mã shop toàn 0, quá dài, cookie máy
dùng làm cookie phiên → 401, 0 kết nối), `TestSessionKeys_Rotate`, `TestLogin_DisconnectStillCounts`,
`TestDevice_BypassesSharedLock` (khóa chung và IP đầy mà máy quen vẫn vào; khóa chung còn nguyên), `TestDevice_OwnLock` (lần 6 đúng vẫn 401, không rơi về bộ
đếm chung, lần sau tính vào IP), `TestDevice_DeletedRowLimited` (dòng đã xóa + IP đầy → 429,
`failed_count` không đổi, quá 20 lần theo mã máy thì không lấy chỗ băm), `TestDevice_NotOwner` (sai, hết hạn, của người khác → như đường thường), `TestDevice_MaxTen`,
`TestDevice_KeptAfterLogout`, `TestLogin_HashBusy` (503, không tính lần sai), `TestClientIP_MissingInProduction`,
`TestAttempts_IPTiers` (/64, /48, `::ffff:`), `TestLogin_IPTableFull` (số cũ còn, địa chỉ mới đi tiếp), `TestConfig_StaffAuth` (thiếu `SESSION_KEYS`, origin `http` ở máy thật),
`TestPutRoute` (đủ bảy loại tuyến),
`TestStream_ClosesOnRevoke`, `TestStream_ClosesOnPermissionChange`, `TestStream_DoesNotTouchSession`, `TestAccessMode_LoginRoutesNotFound` (cả khi thiếu `Origin`), `TestSession_MaxFive`.

## Xem lại khi

Làm bước hai; có tài khoản bị chiếm; chạy nhiều tiến trình `api` (đếm IP chuyển sang Valkey); đổi cách đưa lưu lượng vào máy.
