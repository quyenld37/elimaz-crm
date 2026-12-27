# Website, phần máy chủ: plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 27/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** mỗi website có banner, bộ phối, hãng giao, trạng thái nhận đơn, cài đặt riêng; khóa kết nối của website nào chỉ đọc được của website đó. Đợt này chỉ có ELIMAZ.

**Cách làm:** thêm bảng `platform.websites`, gắn `website_id` vào các bảng cấu hình đang "một dòng mỗi shop". Mọi API cũ giữ nguyên, không gửi website thì hiểu là website mặc định. **Công nghệ:** Go, pgx, sqlc, ogen, goose. **Spec:** `docs/plan/website.md`. **Làn:** B.

**Hướng chọn:**

| Câu | Chọn | Vì sao | Không chọn |
|---|---|---|---|
| Bảng website ở đâu | `platform`, gói `internal/platform/websites` | `identity`, `content`, `ord`, `fulfillment` đều trỏ tới; module không được gọi nhau | Trong `content`: `identity` phải phụ thuộc ngược |
| Website nhận ra bằng gì | Khóa kết nối gắn với một website | Không thể giả bằng tham số | Website tự gửi mã của nó |
| Khối nào bật | Cột `blocks text[]`, giá trị là hằng trong mã | Đủ dùng | Bảng cấu hình tự do: không kiểm được kiểu |
| Bật hãng riêng từng website | Chưa làm; `show_on_web` vẫn chung cả shop | Mới có một website, một hãng | Bảng nối hãng với website: làm khi có web thứ hai |

## Chỗ dễ sai, người soát xem kỹ

1. Khóa của website này đọc, ghi được dữ liệu website khác. `TestWebKey_ReadsOwnSite` (WS-2).
2. Bộ đệm của hai website lẫn nhau. `TestWebCache_PerSite` (WS-2).
3. Lưu banner của website này xóa mất banner website kia: câu xóa hiện xóa cả shop. `TestSaveBanners_OtherSiteUntouched` (WS-2).
4. Khóa đang dùng, đơn web đang vào bị hỏng lúc chạy migration. `TestMigration_WebsitesBackfill` (WS-1), `TestMigration_WebsiteScoped` (WS-2).
5. Gửi lại đơn cùng mã ngoài mà sinh đơn thứ hai, hoặc đổi website của đơn. `TestCreateFromWeb_ReplayKeepsWebsite` (WS-3).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| WS-1 | Bảng website, khóa gắn website, quyền | Việc 1, 7 | Chủ shop duyệt `website.md` bản 2 |
| WS-2 | Banner, bộ phối, hãng giao, nhận đơn theo website | Việc 2 đến 5 | WS-1 |
| WS-3 | Đơn ghi website | Không | WS-1 |
| WS-4 | Cài đặt website | Việc 6 | WS-1 |

WS-2, WS-3, WS-4 không chờ nhau.

---

## PR WS-1. Bảng website, khóa gắn website, quyền

**Model:** Opus. **Tệp:** tạo `migrations/08xx_platform_websites.sql`, `internal/platform/websites/` và test, `queries/platform/websites.sql`, `internal/httpapi/handlers_websites.go`; sửa `internal/modules/identity/{servicekeys,permissions,functions}.go`, `functions.tsv`, `queries/identity/service_keys.sql`, `internal/httpapi/handlers_servicekeys.go`, `cmd/crm/{seed,servicekey}.go`, `openapi/openapi.yaml`, ADR-46.

```go
type Website struct { ID uuid.UUID; Code, Name, Domain string; Blocks []string; IsDefault bool; Version int }
func Default(ctx context.Context, tx pgx.Tx) (Website, error)
func Get(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Website, error)
func List(ctx context.Context, tx pgx.Tx) ([]Website, error)
func EnsureDefault(ctx context.Context, tx pgx.Tx, tenant uuid.UUID) error
// identity
type AuthUser struct { …; WebsiteID uuid.UUID } // chỉ có ở khóa kết nối
type CreateServiceKeyInput struct { …; WebsiteID uuid.UUID }
```

- Bảng: `code` duy nhất trong shop (`^[a-z0-9-]{2,32}$`), đúng một dòng `is_default` mỗi shop (unique một phần), `blocks` chỉ gồm `banners`, `looks`, `carriers`, `intake`, `settings`, `keys`. RLS như mọi bảng.
- Migration tạo website `elimaz` cho mọi shop đang có, rồi điền `identity.service_keys.website_id` bằng website đó, sau cùng đặt `NOT NULL`. Bảng có RLS bắt buộc: tắt rồi bật lại như migration 0541.
- API: `listWebsites` (`GET /api/v1/websites`), `getWebsite` (`GET /api/v1/websites/{id}`). Kèm `lastSeenAt` là lần dùng cuối lớn nhất của các khóa **còn hiệu lực**, và `paused`. Không có API thêm, sửa, xóa website ở đợt này.
- `listServiceKeys` nhận thêm `websiteId`, `createServiceKey` nhận thêm `websiteId`; không gửi thì là website mặc định.
- Quyền: `listWebsites` cho người có **một trong** `content.read`, `website.manage`, `order.web_intake.manage`, `fulfillment.carrier_accounts.read`, `identity.service_keys.manage`. Thiếu cách khai "một trong" ở OpenAPI thì dùng `x-authenticated` và lọc trong handler.
- Bảng tích: dòng "Quản lý banner" mở cho `content.manage` kèm `content.read` (gồm cả Bộ phối). Thêm hai dòng của CRM dưới module Website: "Cài đặt website" (khóa mới `website.manage`), "Nhận đơn từ website" (`order.web_intake.manage`). Tích sẵn cho Giám đốc. Người sửa banner cần thêm `files.upload` để tải ảnh: đưa vào khóa kèm. `functions_test.go` đang đếm 438 dòng của Nhanh: số này giữ nguyên, dòng của CRM đếm riêng. Bỏ ba khóa này khỏi `ownerOnly()`. `identity.service_keys.manage` vẫn chỉ của chủ.

- [ ] **Bước 1: test thất bại.** `TestMigration_WebsitesBackfill` (2 shop, 3 khóa, một khóa đã thu hồi: đủ website, khóa cũ vẫn xác thực được). `TestWebsites_OneDefault`. `TestWebsites_OtherTenant`. `TestCreateServiceKey_Website` (website của shop khác → 404). `TestVerifyKey_CarriesWebsite`. `TestListWebsites_LastSeen` (khóa thu hồi không tính). `TestListWebsites_Permissions` (từng quyền). `TestPermissions_AllReachable` vẫn xanh.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR WS-2. Banner, bộ phối, hãng giao, nhận đơn theo website

**Model:** Opus. **Tệp:** tạo `migrations/08xx_website_scoped_settings.sql`; sửa `queries/content/{banners,looks}.sql`, `queries/ord/web_intake.sql`, `queries/fulfillment/channel_settings.sql`, `internal/modules/content/{banners,looks}.go`, `internal/modules/order/{webintake,web}.go`, `internal/modules/fulfillment/webcarriers.go`, `internal/httpapi/web/{banners,looks,intake,shipping}.go`, `internal/wiring/webcache/mapping.go`, handler nhân viên, `cmd/crm/import_website*.go`, `openapi/openapi.yaml`.

- Migration thêm `website_id` vào `content.home_banner_sets`, `home_banners`, `look_sets`, `looks`, `ord.web_intake`, `fulfillment.channel_carrier_settings`; điền website mặc định; đổi khóa chính và khóa duy nhất: bốn bảng một dòng mỗi shop thành một dòng mỗi website; `position` duy nhất trong một website. `look_items` giữ nguyên, đi theo bộ phối.
- **Mã cũ không chạy được với khóa mới** (`ON CONFLICT (tenant_id)`): migration và bản mới phải lên cùng lúc. Hiện chỉ có máy dev nên chấp nhận; ghi vào mô tả pull request và báo cáo deploy.
- Mọi câu đọc, khóa, xóa, thêm đều có `website_id`. Đặc biệt `DeleteBanners`, `DeleteLooks`, `UpdateWebIntake`.
- API nhân viên (`getBanners`, `saveBanners`, `previewBanners`, `getLooks`, `saveLooks`, `previewLooks`, `getWebCarrierSettings`, `saveWebCarrierSettings`, `reorderWebCarriers`, `getWebIntake`, `setWebIntake`): thêm tham số `websiteId`, không gửi là website mặc định; website của shop khác → 404.
- API website: lấy website từ `AuthUser.WebsiteID`, **không nhận tham số**. Bộ đệm thêm mã website vào khóa; làm mới vẫn theo cả vùng như cũ.
- `CreateFromWeb` kiểm tạm dừng theo website của khóa. Audit ghi thêm mã website.

- [ ] **Bước 1: test thất bại.** Với hai website trong một shop: `TestSaveBanners_OtherSiteUntouched`, `TestSaveLooks_OtherSiteUntouched`, `TestWebIntake_PerSite` (dừng A, đơn vào B vẫn nhận), `TestWebCarrierSettings_PerSite`, `TestWebKey_ReadsOwnSite`, `TestWebCache_PerSite` (đọc A rồi B rồi A). `TestStaffAPI_DefaultSite` (không gửi `websiteId` → như trước). `TestStaffAPI_ForeignSite` → 404. `TestMigration_WebsiteScoped`: có sẵn 8 banner, 6 bộ phối: giữ đủ, đúng thứ tự, đúng `revision`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR WS-3. Đơn ghi website

**Model:** Opus. **Tệp:** tạo `migrations/08xx_order_website.sql`; sửa `queries/ord/create.sql`, `internal/modules/order/{create,web,flashbuy}.go` và test, `docs/views.md`.

- `ord.orders.website_id` cho phép trống. Đơn `channel = 'web'` cũ điền website mặc định; đơn khác để trống. View chỉ nối cột vào cuối.
- Giá trị lấy từ khóa kết nối, không lấy từ thân yêu cầu. Đơn đổi hàng, đơn trả, đơn copy từ đơn web: để trống, vì nhân viên lập.
- Chưa thêm bộ lọc và cột ở màn Đơn hàng: có một website thì lọc không có tác dụng.

- [ ] **Bước 1: test thất bại.** `TestCreateFromWeb_Website`. `TestCreateFromWeb_ReplayKeepsWebsite` (gửi lại cùng mã ngoài → cùng đơn). `TestFlashOrder_Website`. `TestCreateOrder_StaffNoWebsite`. `TestMigration_OrderWebsite`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR WS-4. Cài đặt website

**Model:** Sonnet. **Tệp:** tạo `migrations/08xx_website_settings.sql`, `internal/platform/websites/settings.go` và test, `internal/httpapi/web/site.go`; sửa `internal/httpapi/handlers_websites.go`, `internal/wiring/webcache/mapping.go`, `openapi/openapi.yaml`.

```go
type Settings struct { Hotline, Email, SupportHours, ZaloURL, FacebookURL, InstagramURL, TiktokURL string
	Household bool; BusinessName, TaxCode, RegisteredOn, RegisteredAt, Address, Representative, MoitURL string; Version int }
```

- Bảng `platform.website_settings`, một dòng mỗi website, cột có kiểu rõ ràng, không dùng JSON tự do.
- API: `getWebsiteSettings`, `saveWebsiteSettings` (`GET`, `PUT /api/v1/websites/{id}/settings`, quyền `website.manage`, `version` lệch → 409 `version_conflict`); `webSite` (`GET /api/v1/web/site`, khóa kết nối quyền `web.catalog.read`, có ETag, bộ đệm 60 giây).
- Kiểm: link phải `https://`; link Bộ Công Thương phải thuộc `online.gov.vn`; email đúng dạng; mỗi ô tối đa 300 ký tự; bỏ khoảng trắng hai đầu. Sai → 422 `invalid_input` kèm tên ô.
- Không có mốc miễn phí giao hàng: website đang đọc số này từ cấu hình máy chủ và nó phải bằng mức tính ở thanh toán.

- [ ] **Bước 1: test thất bại.** `TestWebsiteSettings_SaveRead`, `TestWebsiteSettings_Conflict`, `TestWebsiteSettings_Validate` (từng luật), `TestWebSite_OwnSiteOnly`, `TestWebSite_ETag`, `TestWebSite_EmptyFieldsOmitted`, `TestWebSite_RefreshedAfterSave`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.
