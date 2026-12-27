# Threat model M7 — đăng nhập riêng, dữ liệu ban đầu, đêm mở

Bản đầu viết ở Task M7-01 (số toàn cục 246, 28/11/2026), trước khi có mã M7, theo mẫu `docs/threat-model-m6.md`. Đây
là bước 2 của "Cách làm việc ở mỗi mốc" (spec 08). Task M7-35 (280) hoàn thiện bản này: điền tên hàm test có thật vào
cột "Test", đổi mỗi dòng **Chưa có** thành tên test hoặc ghi vì sao chấp nhận, rồi soát theo ASVS 5.0.0 (mục cuối).

**Sửa 26/12/2026 (PQ-7, ADR-53, chờ reviewer):** đăng nhập nay là tên đăng nhập và mật khẩu, một lớp, trên chính tên miền CRM. Bỏ
tên miền riêng, cửa sổ 24 giờ, TOTP, mã khôi phục, mã đặt lại. Mục B1 đến B5 và sơ đồ phần đăng nhập viết lại theo ADR-53; bản cũ
(Task 248–259, chưa từng code) xem trong lịch sử git. B6, B7 không đổi. Khi `STAFF_AUTH=access` (mặc định) thì B1 đến B5 chưa có hiệu
lực, dùng `docs/threat-model-m0.md` mục 2.

**Phạm vi:** chỉ phần mới của M7. Ranh giới của M0 (Access, `ingest`, tiến trình → PostgreSQL, `cf-connecting-ip`),
M1 (kho tệp, đường dẫn ký sẵn, `xlsx`), M2–M6 nằm ở `docs/threat-model-m{0,1,2,3,5,6}.md`; M7 không nhắc lại.
Tên hàm, bảng, view thật của mốc trước: `docs/khoi-dong/doi-chieu-gia-dinh-m7.md` (Task 245).

**Nguồn:**

- Kế hoạch `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md`: Q01–Q25, Global Constraints,
  Review Focus, Task 248–280.
- Spec `04-kien-truc.md` mục 11, `05` mục 7.2, `06`; ADR-11, 25, 35, 41, 46, 47.

**Cách đọc:**

- Cột "Task" ghi số toàn cục kèm số nội bộ M7-NN. Cột "Test" ghi tên tệp test kế hoạch giao kèm ca; Task 280 điền
  tên hàm. Dòng ghi **(thêm)** là ca kế hoạch chưa có, Task 246 đề xuất thêm (xem `docs/tasks/task-246.md`, "Việc
  phát hiện thêm").
- Task in nghiêng *(để sau)* thuộc nhóm chưa làm ở đợt 28/11 (248–259, 266–268, 270–272, 274–280). Đợt 28/11 làm
  245, 246, 247, 260–265, 269, 273. Dòng của task để sau vẫn giữ: mối đe dọa có, chỉ test chưa viết.
- STRIDE: **S** giả danh, **T** sửa trộm, **R** chối bỏ, **I** lộ thông tin, **D** làm ngừng dịch vụ, **E** nâng quyền.

## Sơ đồ dữ liệu

```
 Người bất kỳ trên internet
   │
   ▼
 Cloudflare (TLS, Cf-Connecting-Ip; KHÔNG Access) ══ Tunnel, máy không mở cổng ══▶ crm-api                     (B1)
   │
   ├─ POST /api/v1/auth/login: Origin ─ máy quen? ─ chỗ theo IP (20/10 phút) ─ chỗ băm (≤ 4) ─ tenant_routes(staff_username)
   │      ─ tính trước một lần thử (5/15 phút) ─ argon2id ─ phiên + cookie __Host-crm_session, __Host-crm_device  (B2, B3)
   ├─ mọi route nhân viên: cookie ─ HMAC (chưa chạm database) ─ sessionAuth ─ guard ─ chống trùng ─ handler; SSE kiểm lại 10 giây          (B4)
   └─ /api/v1/web/* : khóa dịch vụ, không đọc cookie (chặn ở crm.; web-api. chỉ cho đường này)                (B1)
                                                               │
                                                               ▼
                                                      PostgreSQL: identity.user_credentials (argon2id),
                                                      user_sessions, user_devices (sha256), login_attempts (chỉ ghi thêm)

 (B5) Quản lý ──▶ đặt lại mật khẩu, khóa tài khoản ──▶ đóng mọi phiên, xóa máy quen     Máy chủ ──▶ crm identity set-password

 (B6) Nhân viên kho ──▶ createUpload (mục đích inventory_count_import | order_fallback_import, ≤ 5 MiB, .xlsx)
         ──▶ kho tệp riêng tư (bucket private) ──▶ worker FileStore.Open + xlsx.Read (giới hạn M1)
         ──▶ áp số đếm (stocktake_lines) | order.Create mỗi dòng một transaction
      Tệp đơn dự phòng (tên, SĐT, địa chỉ người nhận) nằm trên máy nhân viên khi CRM ngừng, rồi trên kho tệp riêng tư

 (B7) Dữ liệu ban đầu và đêm mở (nhân viên, console → crm-api, x-permission):
      catalog publish/unpublish │ phiên mở sổ, đếm cộng dồn │ hàng hoàn đơn cũ │ go-live Page │ sổ đêm mở,
      mốc A/B, người quyết, openSales │ theo dõi 14 ngày │ báo cáo sẵn sàng
      worker ──(lệnh ra ngoài, chỉ đọc)──▶ Meta Graph API: đọc lại tin/comment một khung giờ (đối chiếu T2)
      hãng vận chuyển ──(webhook M3)──▶ ingest → inbound.Handler: vận đơn không có trong CRM → unmatched_carrier_events
      website THỬ ──(khóa dịch vụ có web.catalog.preview)──▶ crm-api /web/catalog: thấy cả sản phẩm draft (preview: true)
```

**Dữ liệu nhạy cảm mới:**

- Mật khẩu (chỉ dạng băm argon2id), mã phiên (chỉ `sha256` trong database; tới trình duyệt chỉ qua `Set-Cookie`). Mã máy quen: như mã phiên.
- Khóa HMAC của cookie (`SESSION_KEYS`): chỉ ở biến môi trường của `api`; lộ thì mất lớp chặn cookie rác, không vào được CRM.
- Tên đăng nhập: không bí mật nhưng biết nó là dò và chặn được người đó (B3); không ghi log.
- Tệp đơn dự phòng: tên, SĐT, địa chỉ người nhận (dữ liệu cá nhân).
- Sản phẩm chưa mở bán (bí mật kinh doanh tới đêm mở).
- Nhật ký đăng nhập: IP, giờ (dữ liệu cá nhân của nhân viên).

## (B1) Trang CRM không còn Cloudflare Access

Cột "Việc" ghi PR làm; test in tên là phải viết (chưa có), test đã có ghi "(có)".

| STRIDE | Mối đe dọa | Cách xử lý | Việc | Test |
|---|---|---|---|---|
| S | Lộ một mật khẩu là vào được: không còn bước hai | **Nhận** (chủ shop 24/12): giảm bằng B2, B3, cảnh báo, đóng phiên từ xa; bước hai làm đợt sau | PQ-7, PQ-8 | — rủi ro chấp nhận |
| S | Gửi thẻ Access giả hay cũ ở chế độ `password`, cookie ở chế độ `access` | Mỗi chế độ một cách nhận, chọn lúc dựng máy chủ; loại kia bị bỏ qua | PQ-7 | `TestAuthMode_OnlyOne`, `TestAccessMode_LoginRoutesNotFound` |
| E | Gọi `login` và route nhân viên qua `web-api.` để vòng qua các lớp ở `crm.`. `Origin` không chặn được: `curl` tự đặt được | `web-api.` chỉ cho đi `/api/v1/web/*`, đường khác 404 ở Cloudflare, **bắt buộc trước khi** gỡ Access; tường lửa theo IP là lớp thêm | PQ-8 | bước RUNBOOK, thử từ ngoài |
| S | Giả `Cf-Connecting-Ip` để né giới hạn theo IP | Máy chỉ nhận kết nối qua Tunnel, không mở cổng; không đọc `X-Forwarded-For`; thiếu header ở staging, production thì mọi yêu cầu chung một chỗ đếm | PQ-7 | `TestProdCompose_OnlyCloudflareIngress` (có), `TestClientIP_MissingInProduction` |
| E | Gỡ Access làm `/api/v1/web/*` gọi được từ internet qua `crm.`, vòng qua tường lửa của `web-api.` | Vẫn cần khóa dịch vụ (băm, thu hồi được, giới hạn IP theo khóa); chặn đường này ở `crm.` **trước khi** gỡ | PQ-8 | bước RUNBOOK, thử từ ngoài |
| I | Gỡ Access nhầm cả Jaeger, công cụ vận hành | Chỉ gỡ ở `crm.` | PQ-8 | bước RUNBOOK, thử từ ngoài |
| E | Route quên khai quyền nay hở ra internet | Mặc định từ chối; route công khai trong danh sách trắng, chỉ thêm `login`; route ghi `x-authenticated` liệt kê đích danh | PQ-7 | `TestRoutesPublicSetAndPermissions` (có, thêm dòng) |
| D | Đổi chế độ rồi không ai vào được, hoặc hở lúc lui | Access còn đứng trước tới khi chủ shop đăng nhập thử xong; lui thì dựng Access trước; `access` tự kiểm chữ ký thẻ nên thiếu Access là 401, không hở | PQ-8 | diễn tập hai chiều trên dev |

## (B2) Mật khẩu

| STRIDE | Mối đe dọa | Cách xử lý | Việc | Test |
|---|---|---|---|---|
| S | Mật khẩu đoán được | 12–128 ký tự sau NFC, chặn loại dễ đoán bằng luật trong mã (toàn số, ít ký tự khác nhau, lặp đoạn, dãy và đường chéo bàn phím, ghép toàn từ quen kể cả đổi `@`, `0`, `1`, `3`, `$`; ADR-53 quyết định 3). **Bỏ sót** chuỗi dài quen thuộc không theo mẫu nào, không chứa tên đăng nhập | PQ-7 | `TestPassword_Policy` |
| I | Mật khẩu lộ khi database hay bản sao lưu bị đọc | argon2id `m = 19 MiB, t = 2, p = 1`, muối 16 byte, chuỗi PHC; so bằng `subtle.ConstantTimeCompare`; thông số cũ → băm lại lần đăng nhập đúng kế tiếp | PQ-7 | `TestPassword_Policy`, test thuần của chuỗi PHC |
| D | Chuỗi băm hỏng trong database làm thư viện panic hay xin nhiều bộ nhớ | Kiểm khoảng `m`, `t`, `p`, độ dài trước khi băm; sai thì coi như chưa có mật khẩu | PQ-7 | test thuần của chuỗi PHC |
| S | Lấy được phiên rồi đổi mật khẩu để chiếm tài khoản | Đổi phải có mật khẩu cũ; đoán sai tính vào giới hạn; đổi xong đóng các phiên khác | PQ-8 | `TestChangePassword_KeepsCurrent` |
| R | Chối đã đặt mật khẩu | Audit chỉ ghi trường đã đổi, không ghi giá trị | PQ-8 | `TestLogs_NoCredentials` |

## (B3) Đăng nhập

| STRIDE | Mối đe dọa | Cách xử lý | Việc | Test |
|---|---|---|---|---|
| S | Dò mật khẩu một tài khoản | 5 lần sai trong 15 phút → khóa 15 phút; lần gõ lúc đang khóa không kéo dài khóa | PQ-7 | `TestLogin_LockAfterFive` |
| S | Gửi hàng trăm yêu cầu cùng lúc để vượt ngưỡng trước khi lần sai đầu được ghi | Tính trước một lần thử bằng một câu `UPDATE … RETURNING` có điều kiện rồi mới băm: tối đa 5 mật khẩu được xét; xóa đếm chỉ khi khóa chưa bị ai đổi | PQ-7 | `TestLogin_ParallelEvaluatesFive` |
| S | Dò nhiều tài khoản từ một máy (rải mật khẩu) | 20 lần sai mỗi IP trong 10 phút → 429; giữ chỗ trước nên gửi song song không lọt; IPv6 theo /64 (20) và /48 (100); `::ffff:` về IPv4; đầy bảng đếm thì giữ số cũ, địa chỉ mới đi tiếp, cảnh báo gấp | PQ-7 | `TestLogin_IPLimit`, `TestAttempts_IPTiers`, `TestLogin_IPTableFull` |
| S | Gửi mật khẩu rồi ngắt kết nối để không bị tính lần sai | Từ khi có chỗ băm, việc chạy tới hết; ngắt không trả lại lần thử | PQ-7 | `TestLogin_DisconnectStillCounts` |
| S | Lấy được cookie máy quen | Không thay mật khẩu; bộ đếm riêng 5 lần/15 phút; đặt lại mật khẩu, khóa tài khoản thì xóa; tối đa 10 máy, 90 ngày; mỗi mã máy 20 lần sai/10 phút trong bộ nhớ, đứng trước chỗ băm nên cookie của dòng đã xóa cũng bị chặn | PQ-7, PQ-8 | `TestDevice_OwnLock`, `TestDevice_DeletedRowLimited`, `TestDevice_NotOwner`, `TestDevice_MaxTen` |
| S | Rải mật khẩu từ rất nhiều IP | Khóa theo tài khoản vẫn đúng; ≥ 3 tài khoản bị khóa hay ≥ 50 lần sai trong 10 phút → cảnh báo gấp; giới hạn tần suất của Cloudflare | PQ-7, PQ-8 | test luật cảnh báo |
| I | Dò tên có thật qua câu trả lời | Tên lạ, sai dạng, sai mật khẩu, đang khóa, chưa có mật khẩu, bị quản lý khóa: cùng mã, thân, header; hợp đồng không khai độ dài hai ô | PQ-7 | `TestLogin_SameAnswer` |
| I | Dò tên có thật qua **thời gian** | Mọi ca băm đúng một lần; thất bại chỉ trả ở bội số của 500 ms, tính từ lúc đã đọc xong thân và có chỗ băm (hai khoảng chờ người ngoài điều khiển được) | PQ-7 | `TestLogin_SameAnswer`, `TestLogin_FailureFloor` |
| I | Dò tên bằng cách làm nghẽn khóa dòng: chỉ tên có thật mới ra 503 hay chậm hẳn | Lỗi sau khi tra tên trả như thất bại thường; chờ khóa tối đa 100 ms, không chạy lại; tên lạ cũng mở một transaction | PQ-7 | `TestLogin_LockTimeoutLooksFailed` |
| D | Cố tình gõ sai để khóa người khác (một IP giữ khóa được khoảng 6 người) | Máy quen có bộ đếm riêng, không bị khóa chung và giới hạn IP chặn; người đang có phiên không bị; cảnh báo; lệnh `set-password` xóa khóa. **Còn hở, nhận:** máy mới, máy mất cookie, người vừa bị đặt lại mật khẩu | PQ-7 | `TestDevice_BypassesSharedLock`, `TestDevice_KeptAfterLogout` |
| D | Dồn đăng nhập làm hết bộ nhớ, CPU | ≤ 4 lần băm cùng lúc (76 MiB); chờ quá 2 giây → 503, không tính lần sai; băm ngoài transaction; giới hạn IP đứng trước; máy quen bị khóa thì hết được miễn giới hạn IP. Đo tải trên máy chủ trước khi gỡ Access | PQ-7, PQ-8 | `TestLogin_HashBusy`; số đo ở RUNBOOK |
| D | Gửi thân nhỏ giọt để giữ chỗ | Thân ≤ 4 KiB, đọc xong trong 10 giây rồi mới lấy chỗ băm | PQ-7 | ca trong `TestLogin_HashBusy` |
| T | Trang khác đăng nhập nạn nhân vào tài khoản của kẻ xấu | `login` cũng đòi `Origin` của CRM và JSON | PQ-7 | `TestLogin_NeedsOrigin` |
| S | Đăng nhập bằng mật khẩu cũ chạy chen lúc quản lý đặt lại mật khẩu hay khóa tài khoản | Transaction tạo phiên khóa `users`, kiểm lại trạng thái và chuỗi băm vừa so | PQ-7 | `TestLogin_PasswordChangedMidway` |
| R | Chối đã đăng nhập | `login_attempts` (chỉ ghi thêm, trigger chặn `UPDATE`/`DELETE`), audit | PQ-7 | `TestLogs_NoCredentials`, test trigger |
| I | Mật khẩu, tên, mã phiên vào log, dấu vết, cảnh báo, `login_attempts` | Kiểu có `LogValue()`; nhắc người bằng `U-<8>`; không lưu tên người ta gõ (hay gõ nhầm mật khẩu vào ô tên) | PQ-7 | `TestLogs_NoCredentials` |

## (B4) Phiên cookie

| STRIDE | Mối đe dọa | Cách xử lý | Việc | Test |
|---|---|---|---|---|
| I | Mã chạy trên trang (XSS) đọc mã phiên | `HttpOnly`; thân trả lời không có mã. XSS vẫn **dùng** được phiên khi trang đang mở: chặn bằng CSP | PQ-7 | `TestSession_TokenHashed` |
| I | Mã phiên lộ khi database bị đọc | Chỉ giữ `sha256`; mã 32 byte `crypto/rand` | PQ-7 | `TestSession_TokenHashed` |
| T | Trang khác gửi lệnh thay (CSRF), kể cả từ website cùng tên miền gốc mà `SameSite` không chặn | Lệnh ghi đòi `Origin` đúng `CONSOLE_ORIGINS` và JSON (riêng tải ảnh, video hộp chat là `application/octet-stream`, ADR-54); `SameSite=Strict` là lớp thêm; `GET` không đổi dữ liệu; không mở CORS | PQ-7 | `TestSession_OriginRequired`, `TestOriginRejectsWrites`, `TestOriginMediaUpload` (có) |
| T | Trang cùng tên miền gốc đặt đè cookie phiên | Tiền tố `__Host-`: trình duyệt cấm `Domain`, bắt `Secure`, `Path=/`; cùng bộ cờ ở mọi môi trường | PQ-7 | ca cờ cookie trong `TestSession_TokenHashed` |
| S | Phiên để quên trên máy dùng chung | 12 giờ không dùng, tối đa 7 ngày, tối đa 5 phiên; SSE không tính là đang dùng. **Còn hở:** tab để mở tự tải lại mỗi 20 giây nên không bao giờ "không dùng"; ADR-53, "Để sau" | PQ-7 | `TestSession_Idle`, `TestSession_Max`, `TestSession_MaxFive`, `TestStream_DoesNotTouchSession` |
| E | Người bị khóa, bị gỡ quyền vẫn dùng phiên cũ | Nạp người dùng, quyền ở mỗi yêu cầu; khóa tài khoản đóng phiên trong cùng transaction; SSE kiểm lại mỗi 10 giây, quyền đổi cũng đóng luồng | PQ-7, PQ-8 | `TestStream_ClosesOnRevoke`, `TestStream_ClosesOnPermissionChange`, `TestLock_RevokesSessions` |
| S | Cookie sai dạng, hay sửa mã shop trong cookie | Mã shop chỉ chọn ngữ cảnh RLS; băm cả chuỗi; mã shop toàn 0 là sai dạng; sai → 401 `login_required`, không 500 | PQ-7 | `TestLogin_OtherTenantCookie`, `TestSession_BadCookieNoDB` |
| D | Gửi cookie rác để mỗi yêu cầu mở một transaction, làm cạn pool | Độ dài cố định và HMAC (`SESSION_KEYS`) kiểm trước khi chạm database. Còn: cookie thật đã hết hạn, chặn ở Cloudflare | PQ-7 | `TestSession_BadCookieNoDB`, `TestSessionKeys_Rotate` |
| E | Đóng phiên của người khác qua `revokeMySession` | Chỉ phiên của chính mình, còn lại 404 | PQ-7 | ca trong `TestSession_MaxFive` |
| T | Hết phiên giữa chừng, lệnh gửi lại chạy hai lần | 401 trước chống trùng và handler: máy chủ chưa làm gì, gửi lại cùng khóa là an toàn | PQ-7 | ca 401 trong `TestSession_Idle` |
| D | Bảng phiên phình mãi | Dọn phiên hết hạn quá 30 ngày; `login_attempts` không dọn, không ghi lần gõ lúc đang khóa | PQ-7 | test việc dọn (31 ngày xóa, 29 ngày còn) |

## (B5) Quên mật khẩu: quản lý đặt lại, lệnh trên máy chủ

| STRIDE | Mối đe dọa | Cách xử lý | Việc | Test |
|---|---|---|---|---|
| E | Quản lý đặt lại mật khẩu của chủ hay người quyền cao hơn để chiếm tài khoản | Từ chối tài khoản chủ và người có quyền mình không có | PQ-8 | `TestResetPassword_HigherRole` |
| S | Phiên cũ, máy quen cũ còn dùng được sau khi đặt lại | Đóng mọi phiên, xóa mọi máy quen trong cùng transaction | PQ-8 | `TestLock_RevokesSessions` và ca đặt lại |
| S | Gọi điện mạo danh nhân viên xin đặt lại | Ngoài phần mềm: gọi lại số đã biết. **Nặng hơn trước** vì không còn bước hai | PQ-8 | — rủi ro chấp nhận |
| E | Ai vào được máy chủ đều đặt lại được mật khẩu của mọi người | Chấp nhận; audit và cảnh báo gấp mỗi lần | PQ-8 | — rủi ro chấp nhận |
| I | Mật khẩu nằm trong lịch sử lệnh, danh sách tiến trình | Đọc từ bàn phím, không nhận qua tham số | PQ-8 | `TestIdentitySetPassword_NotInArgs` |

## (B6) Tệp nhập: số đếm kiểm kho, bảng tính đơn dự phòng

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| D | Tệp rất lớn, bom zip, rất nhiều dòng làm hết bộ nhớ worker | Mục đích tệp giới hạn `.xlsx` ≤ 5 MiB lúc tải lên (M1); `FileStore.Open(maxBytes = 5 MiB)`; `xlsx.Read` của M1 giới hạn giải nén 50 MiB, 20.000 dòng, 2.000 ký tự mỗi ô | 263 (M7-18), *268 (M7-23)*, M1 | `count_import_test.go` (`.xlsx` 6 MiB → `file_too_large`, `.csv` bị từ chối; 3.000 dòng < 30 s), M1: `TestReadZipBomb`, `TestReadZipBombLyingHeader`, `TestReadSizeLimits`, `TestReadTooManyRows`; **(thêm)** `fallback_import_test.go`: `.xlsx` 6 MiB mục đích `order_fallback_import` → `file_too_large` |
| T | Gắn tệp sai: tệp của mục đích khác, chưa tải xong, của tenant khác, hay đã xóa, vào lệnh nhập | Kiểm `files.Status` trước khi ghi dòng nhập: không có/tenant khác/đã xóa → 404, sai mục đích hoặc chưa tải xong (`status ≠ uploaded`) → 422 (mẫu `catalog.CreateImport` của M1, `ErrFileNotReady`) | 263, *268* | **(thêm)** `count_import_test.go`: `fileId` mục đích `catalog_import` → 422, tệp chưa gọi `completeUpload` (chưa `uploaded`) → 422, tệp tenant khác → 404; **(thêm)** `fallback_import_test.go` cùng ba ca |
| T | Ô công thức trong tệp nhập được tính, hay tên sản phẩm là công thức chạy khi mở mẫu dự phòng | Đọc: ô có công thức → lỗi dòng `formula`, không tính (M1 `CodeFormulaNotAllowed`). Ghi mẫu: mọi ô qua `xlsx.Sanitize` | 263, *268* | `count_import_test.go` (ô `=1+1` → `formula`), `fallback_template_test.go` (`=HYPERLINK("x")` → `'=HYPERLINK…`) |
| T | Nhập lại cùng tệp làm số đếm, đơn bị nhân đôi | Số đếm: `UNIQUE (stocktake, sha256, mode)` — `replace` trả dòng cũ, `add` lần hai → 409 `import_already_applied`. Đơn dự phòng: `UNIQUE (tenant, file_sha256)` → 409 `import_exists`; khóa chống trùng mỗi đơn = `uuidv5(tenant ‖ Mã dòng)` qua `order.Create` | 263, *268* | `count_import_test.go`, `fallback_import_test.go` (nhập lại → 409; chép đơn sang tệp khác → `duplicate 2`; việc chết giữa chừng chạy lại → không trùng) |
| I | Tệp đơn dự phòng (tên, SĐT, địa chỉ) lộ: trên kho tệp, trong payload việc, log, dòng kết quả | Bucket riêng tư, không đường dẫn công khai; payload việc chỉ có mã; `error_codes` chỉ mã lỗi và số dòng; `error_rows` của số đếm không chứa nội dung ô | 263, *268* | `fallback_import_test.go` (payload, log, `fallback_import_rows` không chứa SĐT, địa chỉ, tên của dữ liệu thử), `count_import_test.go` (`error_rows` và log không chứa nội dung ô) |
| I | Tệp đơn dự phòng **nằm lại trên kho mãi** sau khi nhập xong | Kế hoạch chưa có hạn: đề xuất `files.Register`/mục đích `order_fallback_import` có hạn (ví dụ 30 ngày sau `done`) và lượt dọn `MarkDeleted` như tệp xuất của M6 | *268* | **(thêm)** `fallback_import_test.go`: tệp của lô `done` có `expires_at`, sau hạn lượt dọn đánh dấu xóa |
| I | Bảng tính dự phòng đã điền nằm trên máy nhân viên khi CRM ngừng | Ngoài phần mềm: `du-phong.md` dặn lưu ở máy shop, xóa sau khi nhập lại (**(thêm)** nội dung bắt buộc của Task 276, F13); mẫu tải trước chỉ có mã dòng và danh mục hàng (không dữ liệu khách) | *268*, *276* | **(thêm)** `fallback_template_test.go`: trang "Đơn" của mẫu chỉ có Mã dòng, mọi ô khác trống; không trang nào chứa tên, SĐT, địa chỉ khách của dữ liệu thử — phần còn lại là rủi ro chấp nhận |
| E | Người không có quyền nhập đơn hàng loạt, nhập số đếm vào kho không được giao | `order.fallback.import` (`ScopeNone`, chỉ `owner`, `manager`); nhập số đếm cần `inventory.stocktake` trên kho của phiên | 260 (M7-15), 263, *268* | `m7_launch_contract_test.go` (vai trò mẫu), `count_import_test.go` **(thêm)**: người có `inventory.stocktake` ở kho khác → 403 |
| D | Lô nhập đơn khóa lâu, deadlock với nhân viên tạo đơn tay | Mỗi đơn một transaction theo thứ tự khóa của `order.Create`; dòng kết quả chỉ chèn, không khóa `ord.fallback_imports` (C17) | *268* | `fallback_import_test.go` (100 đơn + 20 nhân viên, `deadlocks` không tăng; `FOR UPDATE NOWAIT` không bị chặn) |

## (B7) Dữ liệu ban đầu, đêm mở, theo dõi; worker → Meta; website thử

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| E | Khóa dịch vụ của website thử (có `web.catalog.preview`) dùng để **đặt hàng** sản phẩm nháp | `order.Create` từ chối biến thể không `sellable` (422 `variant_not_for_sale`) bất kể quyền xem trước | 261 (M7-16) | `preview_test.go` (đơn web với A `draft` bằng khóa có `web.orders.create` → 422) |
| I | Website thật thấy sản phẩm chưa mở bán (lộ hàng mới, giá) qua bộ đệm 60 s dùng chung | Khóa thường không bao giờ thấy `draft`; khóa đệm tách theo cờ xem trước (`p=1`) | 261 | `preview_test.go` (khóa thường ngay sau khóa xem trước trong 60 s → vẫn không có A) |
| E | Gán `web.catalog.preview` cho vai trò nhân viên, hay cấp khóa xem trước cho website thật | Quyền chỉ nằm trong `ServiceKeyPermissions`, không thuộc `identity.Permissions`; gán cho vai trò → bị từ chối; tạo khóa cần OK chủ shop (G3) | 260, 261 | `m7_launch_contract_test.go` (không vai trò nào có), `preview_test.go` (gán cho vai trò → từ chối) |
| I | Khóa xem trước của website thử bị lộ → người ngoài thấy hàng chưa mở bán | Chấp nhận: chỉ đọc, không đặt hàng được; thu hồi khóa bằng thao tác khóa dịch vụ của M5; sau đêm mở thu hồi khóa (**(thêm)** nội dung bắt buộc của sổ tay đêm mở, Task 276, F13) | 261, *276* | — rủi ro chấp nhận |
| T, R | Hiện/ẩn hàng loạt nhầm, hoặc chối đã hiện | `catalog.launch.publish` (`ScopeNone`); đánh giá lại điều kiện **dưới khóa**; mỗi sản phẩm một sự kiện và một dòng audit; ẩn lại được | 261 | `launch_test.go` (50 song song cùng khóa → 1 lần; hai khóa khác → A hiện một lần; đánh giá lại dưới khóa), `launch_property_test.go`; **(thêm)** `launch_test.go`: mỗi sản phẩm hiện/ẩn có đúng 1 dòng audit |
| T | Tồn mở sổ khác số đếm, đăng hai lần, có hàng nhập chen giữa (Review Focus 4, MO02) | Chỉ trên kho trống (kiểm lúc tạo và lại lúc đăng, dưới khóa); phải đếm đủ; khóa phiên `FOR UPDATE` rồi `ApplyStocktake` của M1; index một phiên mở sổ mỗi kho | 262 (M7-17) | `opening_test.go` (`on_hand = counted`; **50 `post` cùng khóa + 2 khóa khác → một lần đăng**; phiếu nhập chen giữa → `warehouse_not_empty`), `opening_property_test.go` (rapid) |
| T | Đếm cộng dồn mất lần đếm, ra số âm, hay đổi dòng sau khi phiên đã đăng | Một câu upsert cộng có điều kiện `counted + by >= 0`; khóa chia sẻ phiên `FOR SHARE` chặn đăng chen giữa | 263 | `opening_count_test.go` (**3 người × 100 lần `+1` → 300**; `by = -3` → `negative_count`; `+1` song song với đăng → không dòng nào đổi sau `applied`) |
| T, R | Nhân viên kho "nhập hàng hoàn đơn cũ" giả để tăng tồn (gian lận), hay nhập một kiện hai lần (MO08) | Tham chiếu chuẩn hóa **duy nhất** (409 `legacy_return_exists`); quyền theo kho; audit `inventory.legacy_return` (tham chiếu, kho, dòng); theo dõi 14 ngày đếm số phiếu mỗi ngày | 264 (M7-19), *271 (M7-26)* | `legacy_return_test.go` (`"vtp 1234 5678"` rồi `"VTP12345678"` → 409; hai khóa khác cùng lúc → 1 thành công; 403 kho khác; audit không chứa ghi chú), `watch_test.go` |
| S, D | Webhook hãng của đơn Nhanh cũ (hay webhook giả có chữ ký hợp lệ) gây cảnh báo rác, việc `dead`, tra hãng | Không có vận đơn trong CRM → `unmatched_carrier_events` (đếm theo `(hãng, mã vận đơn)`), việc `done`, không tra hãng, không cảnh báo; chữ ký webhook vẫn do M3 kiểm | 265 (M7-20), M3 | `inbound_m7_test.go` (1.000 sự kiện → 0 cảnh báo, máy chủ hãng giả 0 lần gọi; VC10 vẫn xanh) |
| I | CRM vô tình gọi hay đọc Nhanh (ADR-11) | Test kiến trúc quét chuỗi `nhanh.vn`, `nhanh.group`, `open.nhanh`, `NHANH_` trong mã | 265 | `tests/arch/no_nhanh_test.go` (mã thật → 0; `testdata` → nêu `sample.go`) |
| I | Danh sách sự kiện ngoài hệ thống lộ dữ liệu khách | Chỉ mã vận đơn, hãng, số lần, lần cuối; quyền `fulfillment.unmatched.read` | 265 | `unmatched_test.go` |
| E | Mở gửi Page không được giao; bật tự động khi Page còn chỉ xem | `channel.golive` theo Page; bật quy tắc trên Page `read_only` → 409 `page_read_only`; `setChannelSendMode` sang `enabled` → 409 `use_go_live` | *267 (M7-22)* | `golive_test.go` (P1 gọi cho P2 → 403; bật R1 khi `read_only` → 409; `use_go_live`) |
| T | Mở gửi bắn tin tự động ngược cho khách đã nhắn trong T2, hay hai tin cho một comment (Review Focus 5, MO06) | Sự kiện có `OccurredAt < live_since` → `skipped_before_live`; `UNIQUE (rule, external_ref)` của `automation_runs` | *267* | `golive_test.go` (comment 1 phút trước `live_since` → 0 tự động; cùng webhook hai lần → 1), `golive_property_test.go` (rapid) |
| R | Chối đã tắt tự động ở công cụ cũ khi mở gửi | Ô xác nhận bắt buộc, ghi vào audit `channel.go_live` (`oldToolAutomationsOff: true`) — tự khai, không kiểm được công cụ cũ (chấp nhận) | *267* | `golive_test.go` (`false` → 422; `true` → 1 dòng audit) |
| I, D | Đọc Meta (đối chiếu T2) lộ token, giữ transaction khi gọi mạng, hay đọc quá nhiều | Token giải mã trong transaction ngắn chỉ đọc (`channel.CredentialsFor`), gọi Meta **ngoài** transaction ở worker; tối đa 20.000 mục mỗi khung (`truncated`); lỗi đọc → `not_sent` thử lại, quá 6 giờ → `expired`; cảnh báo không chứa nội dung tin, PSID, tên khách | *266 (M7-21)* | `delivery_audit_test.go` (Meta 500 → `pending` rồi `expired`; 25.000 tin → `truncated`; văn bản cảnh báo) |
| I | Xem báo cáo T2 của Page không được giao | `conversation.t2.read` theo Page | *266* | **(thêm)** `t2report_test.go` hoặc test handler: người có quyền ở P1 đọc báo cáo P2 → 403 |
| E | Người không phải người quyết bấm "đi/dừng", "mở bán", "đóng theo dõi" | Chỉ `decider_user_id` của lượt (403 `not_decider` dù có `reporting.launch.decide`); người quyết phải `active` và có quyền lúc tạo lượt | *270 (M7-25)*, *271* | `launch_test.go` (người khác → 403 `not_decider`), `watch_test.go` (`closeWatch` người khác → 403) |
| T | "Mở bán" khi mốc A/B chưa đạt, đã cũ, hay bấm hai lần | `openSales` đòi lần đánh giá đạt mới nhất của A và B trong 30 phút, bước 1–6 `done`; index một lượt `running`, một lượt `live` `completed` mỗi tenant | *270* | `launch_test.go` (`checkpoint_not_passed`, `checkpoint_stale`; 50 cùng khóa → 1; hai khóa → 1 thành công 1 409), `launch_property_test.go` (rapid: không `point_of_no_return_at` khi mốc chưa đạt) |
| R | Chối đã quyết "đi", "dừng", "mở bán" | Kế hoạch chỉ có audit cho `decision go`; **(thêm, đổi nhỏ thiết kế)** audit cả `decision stop` và `openSales` (người quyết, lượt, quyết định, lý do) — F9 | *270* | **(thêm)** `launch_test.go`: `decision go`, `decision stop`, `openSales` mỗi cái đúng 1 dòng audit có `actor_id = decider` |
| I | Kết quả mốc, báo cáo sẵn sàng, tin `watch:<ngày>` lộ dữ liệu khách hay tên nhân viên | `result` chỉ mã và số đếm; báo cáo sẵn sàng không trả tên (sản phẩm chưa đạt chỉ là số lượng); văn bản theo dõi chỉ số | 269 (M7-24), *270*, *271* | `readiness_test.go` (JSON không chứa email, tên của dữ liệu thử), `launch_test.go` (`result` chỉ mã và số), `watch_test.go` |
| T | Báo cáo sẵn sàng hay mốc "xanh" giả khi nguồn số liệu chưa có | Mục có nguồn thuộc task để sau trả `warn` "chưa có nguồn", không `ok` (Q15: thiếu số liệu không tính là xanh; quyết định điều phối 28/11 cho Task 269) | 269, *271* | **(thêm)** `readiness_test.go`: mỗi mục có nguồn thuộc task để sau (`identity.enrollment_complete`, `identity.no_grant_users`, `conversation.t2_pass`, phần của Task 267) → `warn`, `Value` "chưa có nguồn", không bao giờ `ok` (F12); `watch_test.go` (thiếu đối chiếu COD → `green = false`) |
| T | Chạy `crm seed-staging` nhầm trên production (dữ liệu giả lẫn dữ liệu thật) | Từ chối khi `CRM_ENV=production` (thoát 2, không ghi gì); SĐT giả trong dải `09999xxxxx` | *275 (M7-30)* | `cmd/crm/seed_staging_test.go` |

## Rủi ro chấp nhận

- Đăng nhập chỉ một lớp: lộ mật khẩu là vào được (B1). Hết khi có bước hai.
- Khóa tạm 15 phút có thể bị lợi dụng để chặn **đăng nhập mới** từ máy chưa quen, máy mất cookie, hay người vừa bị đặt lại mật khẩu; một IP giữ
  khóa được khoảng 6 người. Máy quen và người đang có phiên không bị (B3; ADR-53 quyết định 5).
- Tab để mở giữ phiên tới 7 ngày (B4; ADR-53, "Để sau").
- Người có quyền vào máy chủ đặt lại được mật khẩu của bất kỳ ai; mỗi lần là cảnh báo gấp (B5).
- Lừa đảo qua điện thoại để xin đặt lại mật khẩu: chỉ chống bằng quy trình (B5).
- Ô "đã tắt ở công cụ cũ" khi mở gửi là tự khai (B7).
- Khóa xem trước của website thử bị lộ: chỉ thấy hàng chưa mở bán, không đặt được (B7).
- `login_attempts` chỉ ghi thêm, không dọn (B4).

## Chương ASVS 5.0.0 cần soát ở Task M7-35 (280)

Chỉ tên chương, theo trí nhớ của người viết, **chưa xác minh** với bản gốc OWASP ASVS 5.0.0; Task 280 đọc bản gốc
(ghi đường dẫn, ngày đọc), sửa tên chương nếu khác, rồi soát từng yêu cầu mức 2. Thứ tự: kỹ nhất ở năm chương đầu.

| Chương (tên theo bản 5.0.0, chưa xác minh) | Vì sao M7 chạm | Ranh giới |
|---|---|---|
| V6 Authentication | Mật khẩu, argon2id, khóa tạm, đặt lại mật khẩu; chưa có nhiều yếu tố | B2, B3, B5 |
| V7 Session Management | Cookie `__Host-`, hết hạn ngồi không và tuyệt đối, thu hồi, mã mới mỗi lần đăng nhập | B3, B4 |
| V8 Authorization | Quyền mới của M7, đặt lại mật khẩu người quyền cao hơn, người quyết, phạm vi kho/Page, khóa xem trước | B4, B5, B7 |
| V14 Data Protection | Tệp dự phòng có SĐT, hạn giữ tệp, `Cache-Control: no-store` | B1, B2, B6 |
| V16 Security Logging and Error Handling | `login_attempts`, audit, cảnh báo không mang dữ liệu cá nhân, câu lỗi đăng nhập chung | B2–B7 |
| V3 Web Frontend Security | `SameSite`, kiểm `Origin`, không lưu gì vào storage của trình duyệt | B4 |
| V4 API and Web Service | Route công khai `login`, `content-type`, giới hạn tần suất | B3, B4 |
| V5 File Handling | Tệp nhập `.xlsx`: kích thước, bom zip, mục đích tệp, kho riêng tư | B6 |
| V1 Encoding and Sanitization | Công thức trong ô Excel (đọc và ghi) | B6 |
| V2 Validation and Business Logic | Mở sổ một lần, đếm cộng dồn, mốc đi/dừng, mở gửi một lần | B7 |
| V11 Cryptography | argon2id, `crypto/rand`, `sha256` mã phiên | B2–B4 |
| V12 Secure Communication | CRM không còn Access, máy chỉ nhận kết nối qua Cloudflare | B1 |
| V13 Configuration | `STAFF_AUTH`, `ACCESS_*`, `CRM_ENV`, thứ tự gỡ Access | B1 |
| V15 Secure Coding and Architecture | Không gọi mạng trong transaction, thứ tự khóa ADR-46, không gọi Nhanh | B3, B7 |

Không áp dụng (Task 280 xác nhận lại): V9 Self-contained Tokens (thẻ Access thuộc M0), V10 OAuth and OIDC (CRM không
làm nhà cung cấp danh tính), V17 WebRTC.
