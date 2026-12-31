# Hóa đơn điện tử, phần máy chủ (việc 10 đến 13): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md` (mục "Mọi PR máy chủ"), `docs/plan/hoa-don-dien-tu.md`,
> `console/src/shared/invoiceDemo.ts` (hợp đồng màn hình đang chờ). Tên hàm, số dòng lấy từ `main` ngày 30/12
> (`04ce18b67`): trước khi code đọc lại, khác thì theo mã và ghi vào đây.

Trạng thái: **bản 1, 30/12/2026.** Chủ shop đã duyệt `docs/plan/hoa-don-dien-tu.md` và chốt giao diện việc 1 đến 9.

**Mục tiêu:** các màn Hóa đơn điện tử đang chạy bằng dữ liệu giả chạy được bằng máy chủ thật với một hãng giả: đơn
Thành công ra nháp, phát hành ra số và mã cơ quan thuế, không xuất hai lần; hàng hoàn, hàng trả ra hóa đơn điều chỉnh.

## Cách làm, tóm tắt

- **Module mới `internal/modules/invoice`, schema `invoice`.** Được nhập `order`, `catalog`, `identity`; không module
  nào nhập `invoice` (`tests/arch/boundaries_test.go`, `moduleCalls()`). Không nhập `cash`: hình thức thanh toán "tự
  động" suy từ đơn (`CODAmount > 0` → TM, `PrepaidTotal > 0` → CK, cả hai → TM / CK).
- **Hóa đơn sinh từ sự kiện của đơn**, không sửa module `order`: consumer nghe `order.delivered`,
  `order.delivery_reversed`, `order.returned`, `order.partially_returned` (`internal/platform/events`, mẫu
  `fulfillment/return_received.go`). `Handle` chạy trong transaction của job, không gọi mạng; cần gọi hãng thì xếp lệnh.
- **Gọi hãng qua `internal/platform/commands`** (mẫu `fulfillment/create_shipment.go`): `Execute` chạy ngoài
  transaction, không chắc đã gửi → `in_doubt`, `Lookup` hỏi lại theo mã tham chiếu, không tự gửi lại.
- **Mã tham chiếu là khóa chống trùng ở cả hai phía:** `UNIQUE (tenant_id, ref)` trong CRM và mã gửi hãng. Hóa đơn bán
  của đơn `DH1001` có ref `DH1001`; điều chỉnh là `DH1001-DC1`, `-DC2`.
- **Nội dung hóa đơn dựng bằng hàm thuần** `build(order, items, settings, names, units) → (lines, total, reason)`:
  cùng đầu vào cho cùng kết quả, test bảng và `rapid` không cần database. Nháp lưu dòng đã dựng; "Tạo lại" dựng lại.
- **Hãng giả chạy trong tiến trình**, `internal/adapters/invoice/fake`, giữ chứng từ ở bảng riêng
  `invoice.fake_documents` để api và worker thấy chung và `Lookup` trả lời được. Chỉ bật khi `Env != "production"` và
  có `INVOICE_FAKE=1` (mẫu `carrier.FakeOn`, `internal/adapters/carrier/registry.go:67`). Ca lỗi bật bằng cài đặt
  `invoice.fake_mode` (`platform.settings`), chỉ đọc khi hãng giả bật.
- **Cài đặt** lưu ở `platform.settings` khóa `invoice.settings` (mẫu `fulfillment/auto_dispatch_settings.go`), có
  version. **Pháp nhân và tài khoản hãng** là bảng riêng vì có bí mật: mật khẩu niêm bằng `fieldcrypt.Seal` (mẫu
  `fulfillment/accounts.go:560`).
- **Đơn vị tính** là cột mới `catalog.products.unit`, mặc định "Chiếc" (câu 4 của plan, theo đề xuất).

**Công nghệ:** Go, pgx, sqlc, ogen, goose. Không thêm thư viện.

## Chỗ dễ sai, người soát xem kỹ

1. Sự kiện `order.delivered` tới hai lần, hoặc job chạy lại: một hóa đơn. `TestOnDelivered_Replay` (HD-3).
2. Hai người bấm Phát hành cùng lúc, hoặc bấm hai lần: một lệnh gửi hãng (DedupeKey = id hóa đơn + lần phát hành), một
   số hóa đơn. `TestIssue_Parallel` (HD-4).
3. Hãng không trả lời: hóa đơn ở Đang phát hành, lệnh `in_doubt`; `Lookup` theo ref tìm thấy → Đã phát hành; không
   thấy → về nháp. Không bao giờ gửi lại khi chưa hỏi. `TestIssue_TimeoutThenLookup` (HD-4).
4. Hóa đơn đã phát hành không sửa, không xóa, không dựng lại; chỉ có điều chỉnh. `TestIssued_Immutable` (HD-3, HD-4).
5. Tổng các điều chỉnh giảm không vượt hóa đơn gốc, kể cả hai phiếu trả về cùng lúc. `TestAdjust_NeverExceeds` (HD-5),
   `rapid` trên hàm thuần.
6. Phân bổ giảm giá và phí ship vào dòng: tổng các dòng bằng đúng tổng hóa đơn, không lệch một đồng.
   `TestBuild_SumsToTotal` (`rapid`, HD-3).
7. Đơn tạo trước Ngày bắt đầu áp dụng, đơn `order_type` khác `ship` (đơn trả ADR-52, đơn đổi): không sinh hóa đơn bán.
   `TestOnDelivered_SkipsOldAndReturnOrders` (HD-3). Câu SQL chạm đơn phải nêu `order_type`
   (`tests/arch/return_order_readers_test.go`).
8. `carrier_return`: đơn chưa từng Thành công nên không có hóa đơn; consumer không được lập điều chỉnh cho đơn không có
   hóa đơn gốc. `TestOnReturned_NoOriginal` (HD-5).
9. Sự kiện phát ra trước khi consumer đăng ký không được phát lại: đơn Thành công trước bản này không có nháp tự động,
   tạo tay bằng "Hóa đơn điện tử nháp" ở menu đơn. Ghi vào báo cáo HD-3.
10. Mật khẩu hãng không vào log, audit, câu trả lời API. `TestEntity_NeverReturnsSecret` (HD-1). Tên, SĐT, địa chỉ
    người mua nằm trong bảng hóa đơn nhưng không vào log, audit.
11. Thứ tự khóa (ADR-46): thêm nhóm **12e `invoice`**: `invoice.entities` → `invoice.invoices`. Consumer chỉ đọc đơn
    qua view, không khóa dòng đơn. `tests/arch/lockorder_frame_test.go` thêm bảng mới.
12. Tenant khác không đọc được hóa đơn, tên, ghép. `TestInvoice_TenantIsolation` (mỗi PR có bảng mới).

## Khác với màn giả, nối màn (HD-6) sửa theo máy chủ

| Màn hình đang có | Máy chủ |
|---|---|
| Lưu pháp nhân trả kết quả ngay ("Hãng không nhận tài khoản này") | Lưu xong trạng thái `checking`, lệnh kiểm chạy nền; màn hỏi lại tới khi `active` hoặc `auth_failed` |
| Phát hành chuyển Đã phát hành sau 1,8 giây | Trả 202, hóa đơn ở Đang phát hành; màn tải lại danh sách hoặc bấm Cập nhật thông tin |
| Danh sách hóa đơn, sản phẩm nằm cả trong bộ nhớ | Phân trang `cursor`, `limit`; số trên tab lấy từ API đếm riêng |
| `skipVariants` là mã sản phẩm | Lưu id sản phẩm (màu, size), tối đa 200 |
| Lý do (`reason`) là một giá trị | Giữ một giá trị: lý do đầu tiên theo thứ tự luật chặn |

## Thứ tự và cổng chặn

| PR | Việc | Quyền thêm | Cổng |
|---|---|---|---|
| HD-1 | Schema, pháp nhân, tài khoản hãng, cổng hãng và hãng giả, kiểm kết nối, cài đặt | `invoice.settings.manage` | Không |
| HD-2 | Tên xuất hóa đơn, ghép sản phẩm, đơn vị tính | `invoice.product.manage` | HD-1 |
| HD-3 | Dựng nháp từ đơn, consumer `order.delivered`, danh sách, chi tiết, tạo tay, tạo lại, xóa, thông tin người mua của đơn | `invoice.read`, `invoice.draft.create`, `invoice.draft.delete` | HD-2 |
| HD-4 | Phát hành, hỏi lại, cập nhật thông tin, tải tệp, tự phát hành | `invoice.issue` | HD-3 |
| HD-5 | Hóa đơn điều chỉnh (việc 10) | Không | HD-4 |
| HD-6 | Nối màn, xóa `invoiceDemo.ts`, mở khóa menu ở trang thật | Không | HD-5 |
| HD-7 | Chạy thử trọn luồng trên trang thật (kịch bản việc 13) | Không | HD-6, chủ shop OK deploy |

HD-1 đến HD-5 chạm quyền, database, OpenAPI: **đều qua `reviewer`**. Migration lấy số kế tiếp chưa dùng trên
`origin/main` lúc mở nhánh (lúc viết plan số lớn nhất là 0887) và kiểm lại trước khi gộp.

Mỗi quyền thêm trọn bộ ở PR có API đầu tiên dùng nó (`TestFunctionRows_*` đòi dòng mở phải có route): `permissions.go`,
`roles.go`, dòng `functions.tsv` (dòng 549 đến 556) đổi sang `ready`, `docs/quyen.md`, `phan-quyen-bang-khop.md`,
`console/qa/matrixKeys.ts`, `matrixData.ts` (`node qa/genMatrix.ts`), migration backfill cho nhóm chủ shop và các nhóm
đã chỉnh tay (mẫu `0887_pos_permissions.sql`). Số đếm trong `TestFunctions_CountsMatchNhanh` và `matrixData.test.ts`
đổi theo; ghi số mới vào PR.

`tests/arch/boundaries_test.go`: thêm `"invoice": {"order", "catalog", "identity"}`; luật (n)
`messagingAdapterViolation` (dòng 177) hiện chỉ cho `adapters/carrier/**` nhập module: mở thêm cho
`adapters/invoice/**` nhập `modules/invoice` (HD-1, nêu rõ trong mô tả PR).

---

## PR HD-1. Pháp nhân, hãng giả, cài đặt

**Tệp:** migration schema `invoice`; `internal/modules/invoice/{entity.go, provider.go, check.go, settings.go,
errors.go, module.go, wire.go}` và test; `queries/invoice/*.sql`, `sqlc.yaml`; `internal/adapters/invoice/{registry.go,
fake/}`; `internal/httpapi/{handlers_invoice_settings.go, errors_invoice.go}`; `openapi/openapi.yaml`;
`cmd/crm/{modules.go, main.go}`; `internal/platform/config`; `tests/arch/{boundaries_test.go,
lockorder_frame_test.go}`; `docs/adr/0046-thu-tu-khoa.md`; bộ quyền `invoice.settings.manage`.

```sql
invoice.entities (id, tenant_id, kind CHECK (= 'household'), name, tax_code, address, place, active,
                  provider, username, credential_enc, credential_key_id, credential_updated_at,
                  series, status CHECK (IN ('draft','checking','active','auth_failed')),
                  last_check_at, version, created_at, updated_at)
UNIQUE (tenant_id)                               -- bản 1: một pháp nhân; nhiều pháp nhân là việc 15
invoice.fake_documents (tenant_id, ref, kind, number, tax_auth_code, issued_at, payload jsonb)
UNIQUE (tenant_id, ref)                          -- chỉ hãng giả ghi
```

Cổng, đặt ở phía dùng (`invoice/provider.go`):

```go
type Provider interface {
    Check(ctx, Account) error
    Issue(ctx, Account, Document) (Issued, error)        // Document.Ref là khóa chống trùng phía hãng
    Lookup(ctx, Account, ref string) (Issued, bool, error)
    File(ctx, Account, ref string) (name string, body []byte, err error)
}
// Lỗi: ErrRejected (hãng từ chối, có mã), ErrNotSent (chắc chắn chưa gửi), còn lại là không rõ.
```

Hãng giả: `Issue` chèn `fake_documents` (`ON CONFLICT (tenant_id, ref)` trả lại bản cũ), số hóa đơn tăng dần theo
tenant, mã cơ quan thuế giả. Ca lỗi theo `invoice.fake_mode`: `ok`, `auth_failed`, `reject`, `fail_before_send`,
`timeout_after_send` (đã ghi chứng từ nhưng trả lỗi không rõ), `no_tax_code` (phát hành xong chưa có mã cơ quan thuế).

API (đều `x-permission: invoice.settings.manage`):

| Đường | Việc |
|---|---|
| `GET /api/v1/invoice/entity` | Pháp nhân, không bao giờ trả mật khẩu (`hasCredentials`) |
| `PUT /api/v1/invoice/entity` | Thêm hoặc sửa (version); có mật khẩu mới thì niêm và xếp lệnh kiểm |
| `POST /api/v1/invoice/entity/check` | Kiểm tra kết nối lại |
| `GET /api/v1/invoice/providers` | Danh sách hãng bật ở máy chủ này (bản thử: "Hãng thử") |
| `GET`, `PUT /api/v1/invoice/settings` | Cài đặt, version |

Kiểm tra đầu vào: mã số thuế 10 hoặc 13 chữ số; ký hiệu viết liền, 6 đến 8 ký tự chữ hoa và số; `startDay` là ngày;
`zeroSuffix` tối đa 80 ký tự; `skipVariantIds` tối đa 200. Mã lỗi mới: `invoice_entity_missing`,
`invoice_provider_unknown`, `invoice_tax_code_invalid`, `invoice_series_invalid`; version lệch dùng mã sẵn có.

- [x] Test viết trước: `TestEntity_SaveAndCheck`, `TestEntity_NeverReturnsSecret`, `TestEntity_VersionConflict`,
  `TestCheck_AuthFailed`, `TestCheck_StaleCredentialIgnored`, `TestSettings_Validate` (bảng), `TestSettings_Defaults`,
  `TestFake_IssueIdempotentByRef`, `TestFake_Modes`, `TestInvoice_TenantIsolation`, `TestFakeOff_InProduction`.
- [x] `make gen`, `go build ./...`, `go vet ./...`.

Khác plan, theo mã (phần pháp nhân và hãng giả, migration 0894):

- Tên, mã số thuế, địa chỉ lưu ở `invoice.entities` như bảng trên, không lấy từ `shop.profile.business`.
- `GET /api/v1/invoice/entity` khi shop chưa có pháp nhân trả 404 `invoice_entity_missing`. Ô bắt buộc để trống hay
  quá dài (tên, địa chỉ, địa điểm, tên đăng nhập, mật khẩu) trả 422 `setting_out_of_range` kèm `field`.
- Câu trả lời có `username` (màn cần hiện lại), không bao giờ có mật khẩu; audit và việc nền không có cả hai.
- Lưu mà đổi hãng, tên đăng nhập hay mật khẩu thì pháp nhân về `checking` và xếp lệnh `invoice.check`; bấm "Kiểm tra kết
  nối" không đổi trạng thái lúc xếp lệnh. Lệnh chưa gửi được tới hãng thì tự thử lại; hết hạn 10 phút mà chưa xong thì
  pháp nhân ở `checking` tới lần kiểm sau.
- `invoice.fake_documents` có thêm `id` và `UNIQUE (tenant_id, number)`; số cấp sau `pg_advisory_xact_lock` theo shop.
  SQL của bảng nằm trong module (`invoice.PutFakeDocument`, `FindFakeDocument`, `SetFakeTaxAuthCode`), hãng giả ở
  `internal/adapters/invoice/fake` chỉ giữ hành vi và các ca lỗi.
- `Provider` có thêm `*RejectedError{Code, Text}` (khớp `ErrRejected`; mã `auth_failed` khớp thêm `ErrAuthFailed`).
  `Document` chưa có thông tin người mua (HD-3, HD-4 thêm).
- Máy chủ thiếu `FIELD_ENC_KEYS` mà lưu tài khoản hãng: 503 `keys_missing`.
- Thân `PUT /api/v1/invoice/entity` có mật khẩu thì mã băm thân của khóa chống trùng bọc HMAC, như tạo nhân viên.
- `INVOICE_FAKE=1` bật hãng giả ngoài production; production đặt biến này thì máy chủ không khởi động. Chưa thêm vào
  compose, RUNBOOK (HD-7).
- [ ] `reviewer`, mở pull request, CI xanh.

## PR HD-2. Tên xuất hóa đơn, ghép sản phẩm, đơn vị tính

**Tệp:** migration (`invoice.names`, `invoice.variant_names`, cột `catalog.products.unit`, nối cột vào cuối
`catalog.variants_v` và `docs/views.md`); `invoice/{names.go, match.go}`; `internal/modules/catalog` (đọc, ghi `unit`);
`queries/invoice`; `internal/httpapi/handlers_invoice_products.go`; OpenAPI; console `screens/products/FormInfo.tsx` (mở
khóa ô Đơn vị tính); bộ quyền `invoice.product.manage`.

```sql
invoice.names (id, tenant_id, name, name_fold, active, version, created_at)   UNIQUE (tenant_id, name_fold)
invoice.variant_names (tenant_id, variant_id, name_id, matched_at, matched_by) PRIMARY KEY (tenant_id, variant_id)
```

API: `GET`, `POST /invoice/names`, `PATCH /invoice/names/{id}` (tắt tên thì gỡ các ghép trong cùng transaction, trả số
đã gỡ); `GET /invoice/variants?tab=all|unmatched&q=&category=&name=&cursor=&limit=` (đọc `catalog.variants_v` nối
`invoice.variant_names`, có `seller_id`); `PUT /invoice/variants/{variantId}/name`; `POST /invoice/variants/unmatch`
(tối đa 200 id); `GET /invoice/variants/counts`. Mã lỗi: `invoice_name_taken`, `invoice_name_inactive`.

- [x] Test viết trước: `TestNames_DuplicateFolded` (hoa thường, dấu), `TestNames_DisableUnmatches`,
  `TestMatch_InactiveNameRefused`, `TestVariants_PagingStable`, `TestVariants_UnmatchedTab`,
  `TestProduct_UnitDefaultAndUpdate`. Thêm: `TestNames_TenantIsolation`, `TestMatch_RaceWithDisable`,
  `TestInvoiceProducts_HTTP`. Test cần database chạy trên CI.
- [x] `make gen`, build, vet; console `tsc`, `eslint`, `vitest` thư mục đã sửa.
- [ ] `reviewer`, mở pull request, CI xanh.

Khác plan, theo mã (migration 0898, 0901):

- Hai migration, mỗi schema một tệp: 0901 thêm `catalog.products.unit` và nối `unit` vào cuối `catalog.variants_v`;
  0898 tạo `invoice.names`, `invoice.variant_names`. `variant_names.variant_id` không có khóa ngoại sang `catalog` (module
  chỉ nhắc schema của mình); có thêm index `(tenant_id, name_id)`.
- `name_fold` phân biệt dấu (chủ shop chốt 30/12/2026): là `foldName` của tên trong module `invoice` (đưa về NFC, viết
  thường, gộp khoảng trắng, giữ dấu), không phải `textnorm.Fold`. "Váy bò" và "Váy bó" là hai tên; "váy  BÒ" trùng
  "Váy bò". Ô tìm tên xuất hóa đơn (`q` của `listInvoiceNames`) không phân biệt dấu (chủ shop 31/12/2026: bỏ dấu `name_fold`
  bằng `translate` lúc so); ô tìm sản phẩm (`listInvoiceVariants`) cũng không phân biệt dấu (`name_search`).
- Đơn vị tính: tối đa 50 ký tự, rỗng là chưa có (để luật chặn "chưa có đơn vị tính" của HD-3 có nghĩa). Ghi qua
  `createProduct`, `updateProduct` (ô `unit`, cần `catalog.update` như tên); `Product.unit` luôn có trong câu trả lời.
  Mẫu tạo không gửi `unit`, mẫu nhập từ tệp nhận mặc định "Chiếc" của cột.
- Tham số lọc là `categoryId`, `nameId` (mã), không phải `category`, `name`; `cursor` là mã sản phẩm (màu, size) cuối
  trang trước. Thứ tự: mẫu mới trước. Lọc danh mục khớp đúng danh mục đó, chưa gồm danh mục con. Chưa có lọc Cha con,
  Đặc điểm và chưa trả ảnh (HD-6 cần thì thêm).
- Danh sách và số đếm gồm mọi sản phẩm (màu, size) của mẫu chưa xóa, mọi trạng thái bán, của người bán mặc định.
- `GET /invoice/names` có `q`, `active`, `matched`, `cursor`, `limit`; mỗi tên kèm `matchedCount` (đếm như danh sách ghép).
  `PATCH` trả `{name, unmatched}`; `POST /invoice/variants/unmatch` trả `{unmatched}`; `PUT …/name` trả `{variantId, nameId}`.
- Mã lỗi: `invoice_name_taken`, `invoice_name_inactive` đều 409; tên, sản phẩm không có là 404 `not_found`; tên rỗng,
  quá 200 ký tự hay có ký tự điều khiển là 422 `setting_out_of_range` kèm `field: name`.
- Thứ tự khóa (ADR-46 nhóm 12e): `invoice.entities` → `invoice.names` → `invoice.variant_names` → `invoice.invoices`.
  Tắt tên khóa dòng tên `FOR UPDATE` rồi gỡ ghép; ghép giữ dòng tên `FOR SHARE` nên không ghép lọt vào tên đang tắt.
- Quyền `invoice.product.manage`: loại toàn shop, mặc định chỉ Chủ như bảng tích của Nhanh nên không có migration điền
  quyền. `console/qa/matrixData.ts` sửa tay đúng hai dòng (không chạy `genMatrix`). Số đếm: dòng cần khóa 56 → 57;
  "Có sẵn quyền" 18 → 19, "Khóa" 365 → 364.
- Màn hình: chỉ mở ô Đơn vị tính ở form sản phẩm (`FormInfo.tsx`). Dòng "Đơn vị tính" ở trang chi tiết sản phẩm
  (`DetailInfo.tsx`) và tab Sản phẩm của Hóa đơn điện tử vẫn chạy dữ liệu giả tới HD-6.

## PR HD-3. Hóa đơn nháp

**Tệp:** migration (`invoice.invoices`, `invoice.invoice_lines`, `invoice.invoice_events`, `invoice.order_buyers`);
`invoice/{build.go, build_test.go, draft.go, consumer.go, list.go, buyers.go}`; `queries/invoice`;
`internal/httpapi/handlers_invoice.go`; OpenAPI; ba quyền.

```sql
invoice.invoices (id, tenant_id, seller_id, entity_id, ref, order_id, order_code, kind CHECK (IN ('sale','adjust')),
                  origin_id, seq int,             -- điều chỉnh: hóa đơn gốc và số thứ tự DC
                  status CHECK (IN ('todo','draft','issuing','issued','skipped')),
                  action CHECK (IN ('draft','issue','adjust')), reason, error_text,
                  buyer_name, buyer_phone, buyer_address, buyer_tax_code, pay_method,
                  total bigint, sold_at, number, tax_auth_code, issued_at, issue_attempt int, version,
                  created_at, updated_at)
UNIQUE (tenant_id, ref);  UNIQUE (tenant_id, order_id) WHERE kind = 'sale'
invoice.invoice_lines (invoice_id, line_no, variant_id, name, unit, qty, unit_price bigint, amount bigint)
invoice.invoice_events (invoice_id, at, kind, by)            -- chỉ chèn; lịch sử trong popup
invoice.order_buyers (tenant_id, order_id, wants_invoice, name, tax_code, address, email, updated_by, updated_at)
```

`build` (thuần), theo thứ tự:
1. Bỏ dòng thuộc `skipVariantIds`. Hết dòng → `skipped`.
2. Dòng 0đ theo `zero`: `show` giữ (thêm `zeroSuffix`), `hide` bỏ, `full` lấy giá niêm yết rồi thêm dòng chiết khấu
   bằng đúng số đó để tổng không đổi.
3. Đơn giá dòng = `NetAmount / Qty`; phần dư dồn vào dòng cuối để tổng khớp.
4. Phí ship khách trả theo `ship`: `none` bỏ, `spread` chia theo tỷ lệ tiền hàng (dư dồn dòng cuối), `line` thêm dòng
   "Phí vận chuyển".
5. Tên dòng là tên xuất hóa đơn đã ghép; tên cha, mã cha theo cài đặt.
6. Luật chặn đang bật, theo thứ tự `noName`, `noUnit`, `belowCost`, `negativeStock`, `zeroTotal`: vi phạm → `todo` kèm
   `reason`. `negativeStock` đọc view tồn đã công bố của `inventory`; không có view phù hợp thì dừng, báo.
7. Người mua: `order_buyers` nếu `wants_invoice`; không thì mẫu mặc định với từ khóa `ORDER_ID`, `CUSTOMER_NAME`,
   `CUSTOMER_MOBILE`, `CUSTOMER_ADDRESS`.

Consumer `order.delivered`: bỏ qua khi dòng Đơn hàng tắt, `apply = manual`, đơn tạo trước `startDay`, `order_type` khác
`ship`, kênh `store` (Bán lẻ đang khóa), chưa có pháp nhân `active`. Chèn `ON CONFLICT (tenant_id, ref) DO NOTHING`.

API: `GET /invoice/invoices` (lọc `tab`, `ref`, `reason`, `action`, `number`, ba khoảng ngày; `cursor`, `limit`),
`GET /invoice/invoices/counts`, `GET /invoice/invoices/{id}` (`invoice.read`); `POST /invoice/invoices` `{orderId}`,
`POST /invoice/invoices/rebuild` `{ids}` (`invoice.draft.create`); `POST /invoice/invoices/delete` `{ids}`
(`invoice.draft.delete`); `GET`, `PUT /orders/{id}/invoice-buyer` (`invoice.draft.create`); `GET /orders/{id}/invoices`
(`invoice.read`). Lệnh nhiều dòng trả `{done, skipped: [{ref, code}]}`, tối đa 100 id. Mã lỗi: `invoice_order_not_delivered`
(câu của plan: "Đơn phải ở trạng thái Thành công mới tạo được hóa đơn"), `invoice_not_draft`, `invoice_issued_locked`.

- [x] Test viết trước: `TestBuild_*` (bảng: ba kiểu 0đ, ba kiểu ship, năm luật chặn, bỏ sản phẩm, người mua),
  `TestBuild_SumsToTotal` (`rapid`), `TestOnDelivered_Replay`, `TestOnDelivered_SkipsOldAndReturnOrders`,
  `TestCreate_NotDelivered`, `TestRebuild_AfterMatch`, `TestDelete_OnlyDraftAndTodo`, `TestIssued_Immutable`,
  `TestList_FiltersAndCounts`, `TestInvoiceDraft_TenantIsolation`, `TestPartialDelivery_DraftByDeliveredPart`.
- [x] `make gen`, build, vet (máy Mac; test cần database chờ CI).
- [ ] `reviewer`, mở pull request, CI xanh.

Khác plan, theo mã (migration 0902):

- Tệp test: `build_internal_test.go` (test trong gói, theo cách đặt tên của repo), `draft_test.go`,
  `internal/httpapi/handlers_invoice_test.go` (`TestInvoiceAPI_DraftFlow`, `TestInvoiceAPI_Permissions`). Test cô lập
  tenant tên `TestInvoiceDraft_TenantIsolation` vì HD-1 đã có `TestInvoice_TenantIsolation`.
- Cột thêm so với khung: `invoices.channel` (kênh của đơn, cho lọc và HD-4); `invoice_lines.kind`
  (`item`, `shipping`, `discount`) và `code`; `invoice_events.id`, `tenant_id`; `order_buyers.kind`
  (`company`, `household`, `person`, `sole`), `receiver`, `phone` theo form của màn. `variant_id` của dòng phí ship, dòng
  chiết khấu là NULL. CHECK: hóa đơn chỉ có `reason` khi ở `todo`; `adjust` phải có `origin_id`, `sale` thì không.
- `invoice.invoices` không có cột `seller_id` (khung của plan có): ADR-29 đòi mọi unique của bảng có `seller_id` phải mang
  nó ngay sau `tenant_id`, trong khi `ref` và "một đơn một hóa đơn bán" phải duy nhất theo cả shop. Người bán lấy từ bên
  gọi (người bán mặc định) khi đọc đơn; `Rebuild` nhận thêm `sellerID`. Bộ lọc danh sách tên `invoice.Filter`.
- Tiền dòng = `NetAmount` của dòng đơn, nguyên đồng; đơn giá = tiền dòng chia số lượng, làm tròn xuống. Vì tiền dòng
  không tính lại từ đơn giá nên không có phần dư phải dồn vào dòng cuối. Phí ship `spread` chia theo tiền dòng, dư dồn
  dòng cuối; mọi dòng 0đ thì dồn cả vào dòng cuối. Dòng phí ship tên "Phí vận chuyển", đơn vị "Lần"; dòng chiết khấu của
  kiểu `full` tên "Chiết khấu thương mại", số tiền âm.
- Luật chặn `negativeStock` đọc `inventory.stock_available_v` (có dòng `on_hand < 0` ở bất kỳ kho nào); khai trong
  `viewReadExceptions` và `docs/views.md`.
- Từ khóa `CUSTOMER_MOBILE` chỉ nhận ở ô SĐT người mua của cài đặt (rà soát bảo mật 30/12/2026): tên và địa chỉ người
  mua trả nguyên văn cho cả người không có quyền xem SĐT. `putInvoiceSettings` có từ khóa này ở `buyerName`,
  `buyerAddress` → 422 `setting_out_of_range` kèm `field`; `buyerOf` không thay nó ở hai ô đó (cài đặt đã lưu từ trước
  thì hóa đơn giữ nguyên chữ). Plan màn (`docs/plan/hoa-don-dien-tu.md` việc cài đặt, `docs/luong-nhanh/hoa-don-dien-tu.md`)
  liệt kê bốn từ khóa chung cho cả ba ô: màn hình HD-6 cần ghi rõ giới hạn này. Câu trả lời phát lại theo
  Idempotency-Key của `createInvoice` vẫn che SĐT theo quyền lúc trả (`phoneGate` nằm ngoài `idempotent`, như `createOrder`).
- Thêm lý do `noBuyer` (luôn xét, sau năm luật chặn): tên người mua rỗng sau khi thay từ khóa thì hóa đơn vào `todo`.
  `Buyer`, `OrderBuyer` có `LogValue()`; audit chỉ ghi mã, ref, trạng thái, số dòng.
- Consumer tên `invoice_draft` (tên consumer trong repo dùng gạch dưới). Đơn không đạt điều kiện thì không tạo dòng nào
  (không có dòng `skipped` cho đơn cũ); `skipped` chỉ dành cho đơn mà mọi dòng đều thuộc "bỏ sản phẩm" hoặc bị ẩn hết.
- Đơn giao một phần (sửa theo reviewer): `MarkDeliveredPartial` đưa đơn sang Thành công ngay và phát `order.delivered`
  (`partial: true`), phiếu `partial_delivery` tạo trong cùng transaction. Hóa đơn dựng theo phần khách đã nhận, cho cả
  consumer, tạo tay và Tạo lại: `undeliveredOf` đọc phiếu `partial_delivery` chưa hủy của đơn qua `order.ListReturns`
  (lọc `Kind`, `OrderID`), `deliveredItems` (thuần) trừ số lượng theo dòng đơn, tiền dòng còn lại = tiền dòng trừ phần
  của số không nhận (chia theo tỷ lệ số lượng, làm tròn xuống), dòng hết thì bỏ. Test: `TestDeliveredItems` (bảng),
  `TestDeliveredItems_KeepsTotals` (`rapid`), `TestPartialDelivery_DraftByDeliveredPart` (chuyển từ HD-5 sang).
  **Giả định chờ chủ shop chốt:** phí ship của đơn giao một phần giữ nguyên, xử lý theo cài đặt `ship` như đơn giao đủ.
- Khóa tư vấn theo đơn (`LockOrderInvoice`, ADR-46 mục Khóa tư vấn): lập hóa đơn của đơn và `PUT …/invoice-buyer` chạy
  lần lượt, nên nháp không mang người mua mặc định khi nhân viên lưu thông tin đúng lúc consumer đang lập.
- Tạo tay (`POST /invoice/invoices`) không xét công tắc dòng Đơn hàng và `apply`, vẫn xét: đơn Thành công, loại `ship`,
  kênh khác `store`, ngày tạo đơn (giờ Việt Nam) từ `startDay`, có pháp nhân `active`. Đơn đã có hóa đơn thì trả hóa đơn
  đó (200), không báo lỗi. Thêm ba mã 409: `invoice_order_before_start`, `invoice_order_unsupported`,
  `invoice_entity_inactive`. `startDay` rỗng coi như chưa tới ngày áp dụng.
- Tạo lại (`rebuild`) nhận hóa đơn ở `todo`, `draft`, `skipped`; `issuing`, `issued` vào `skipped` với mã
  `invoice_issued_locked`. Xóa chỉ nhận `todo`, `draft`; `skipped` → `invoice_not_draft`. Mã không có → `not_found`.
  Quá 100 mã → 400 (OpenAPI chặn), gọi thẳng module → `setting_out_of_range`.
- `PUT /orders/{id}/invoice-buyer` dựng lại luôn hóa đơn `todo`, `draft`, `skipped` của đơn; hóa đơn đã `issuing`,
  `issued` → 409 `invoice_issued_locked`. Mã số thuế sai dạng → 422 `invoice_tax_code_invalid`.
- Ba khoảng ngày là tham số `date-time`: `soldFrom/To`, `createdFrom/To`, `issuedFrom/To`. `counts` trả
  `{all, todo, draft, issuing, issued, skipped}`. Danh sách, số đếm, chi tiết theo giới hạn xem đơn (PQ-5,
  `ord.order_visible`); SĐT người mua che theo quyền xem SĐT như các route khác.
- Không câu SQL nào của `invoice` chạm bảng đơn: đơn đọc qua `order.Get` (không khóa dòng đơn), nên không có dòng nào
  trong `return_order_readers_test.go`. Module `order` không đổi.
- Thứ tự khóa (ADR-46 nhóm 12e) nối thêm: `invoice.invoices` → `invoice_lines` → `invoice_events` → `order_buyers`.
  Lệnh nhiều dòng khóa hóa đơn theo thứ tự mã.
- Ba quyền loại toàn shop, mặc định chỉ Chủ nên không có migration điền quyền. `matrixData.ts` sửa tay. Số đếm: dòng
  cần khóa 57 → 60; "Có sẵn quyền" 19 → 22, "Khóa" 364 → 361.
- Đơn Thành công trước bản này không có nháp tự động (sự kiện không phát lại): tạo tay ở menu đơn.

## PR HD-4. Phát hành

**Tệp:** `invoice/{issue.go, issue_command.go, poll.go, file.go}`; consumer thêm nhánh `apply = issue`; handler; OpenAPI;
quyền `invoice.issue`.

- `POST /invoice/invoices/issue` `{ids}`: trong transaction, nháp → `issuing`, `issue_attempt + 1`, xếp lệnh
  `invoice.issue` với DedupeKey `<id>:<attempt>`. Trả 202 `{done, skipped}`.
- Lệnh: `AutoRetryNotSent() = false`. `Execute` đọc và giải niêm tài khoản trong transaction ngắn, gọi `Provider.Issue`.
  `OnDone`: ghi số, ngày, mã cơ quan thuế → `issued`. `ErrRejected` → về `todo`, `error_text` là câu hãng trả.
  `ErrNotSent` → về `draft`. Không rõ → `in_doubt`; `Lookup` theo ref.
- `POST /invoice/invoices/refresh` `{ids}` (Cập nhật thông tin, `invoice.issue`): xếp lệnh `invoice.lookup`; cũng dùng
  để lấy mã cơ quan thuế về sau.
- Lịch `invoice.poll` mỗi 600 giây (mẫu `fulfillment/track_poll.go:76`): hỏi lại hóa đơn `issuing` quá 2 phút và
  hóa đơn `issued` chưa có mã cơ quan thuế, mỗi lượt tối đa 50.
- `GET /invoice/invoices/{id}/file` (`invoice.read`): tệp hãng trả; hãng giả trả PDF một trang.
- Hãng trả `auth_failed`: pháp nhân sang `auth_failed`, hóa đơn về `draft`, cảnh báo cho người có
  `invoice.settings.manage`.

- [x] Test viết trước: `TestIssue_HappyPath`, `TestIssue_Parallel`, `TestIssue_TimeoutThenLookup`,
  `TestIssue_RejectedGoesTodo`, `TestIssue_NotSentBackToDraft`, `TestIssue_AuthFailedMarksEntity`,
  `TestRefresh_FillsTaxCode`, `TestPoll_PicksStuckOnly`, `TestAutoIssue_OnDelivered`.
- [x] `make gen`, build, vet (máy Mac; test cần database chờ CI).
- [ ] `reviewer`, mở pull request, CI xanh.

Khác plan, theo mã (không thêm migration: quyền trên ba bảng hóa đơn và `invoice.entities` của 0894, 0902 đã đủ):

- Tệp thêm: `invoice/alert.go` (lệnh cảnh báo), `internal/httpapi/handlers_invoice_issue.go`. Test:
  `invoice/issue_test.go` (chín test của plan, thêm `TestIssue_TimeoutNotFoundBackToDraft`, `TestIssue_SendsSavedContent`,
  `TestIssue_ManualRetryAsksFirst`, `TestIssue_LookupErrorStaysInDoubt`, `TestEntity_AccountLockedWhileIssuing`,
  `TestRefresh_AbandonedCommandBackToDraft`, `TestPoll_RotatesAndPausesOnAuthFailed`,
  `TestFile_FromProvider`, `TestAuthAlertCommand`), `internal/httpapi/handlers_invoice_issue_test.go`
  (`TestInvoiceAPI_IssueFlow`, `TestInvoiceAPI_IssuePermissions`). Mỗi ca của hãng giả có một test.
- Không bao giờ gửi khi chưa hỏi (sửa theo rà soát bảo mật): mọi lượt chạy của lệnh `invoice.issue`, kể cả lượt đầu và
  lượt người bấm chạy lại lệnh `in_doubt` ở màn việc nền (`queue.RetryJob` đặt lại số lượt, nên không suy "đã từng gửi"
  từ bộ đếm nào), đều `Lookup` theo mã tham chiếu trước; hãng đã có thì nhận kết quả đó, không gọi `Issue`. Lần hỏi lỗi
  bất kỳ (kể cả "chưa gửi được"; riêng hãng không nhận tài khoản xem dòng `auth_failed` dưới), pháp nhân hay tài khoản
  không đọc, không mở được lúc lệnh chạy → lệnh `in_doubt`, hóa đơn giữ `issuing`, không gửi; chỉ khi hãng trả lời "chưa có" mới gửi mới hoặc về nháp.
  Lệnh mang `{invoiceId, attempt}`; lệnh của lần phát hành cũ, hay hóa đơn không còn `issuing`, kết thúc mà không gọi
  hãng. Mọi câu ghi kết quả có điều kiện `status = 'issuing'` và đúng `issue_attempt`. Test:
  `TestIssue_ManualRetryAsksFirst`, `TestIssue_LookupErrorStaysInDoubt`.
- Khóa đơn vị ở hãng khi còn hóa đơn `issuing` (rà soát bảo mật): `PUT /invoice/entity` đổi hãng hay mã số thuế → 409
  `invoice_issuing_in_progress` (mã mới), để lần hỏi lại luôn tới đúng sổ của đơn vị đã gửi. Khác lời rà soát (chặn cả
  tên đăng nhập, mật khẩu): hai ô này vẫn đổi được, vì tên đăng nhập và mật khẩu là người dùng trong cùng đơn vị (hãng +
  mã số thuế), còn chặn thì hãng khóa tài khoản lúc có hóa đơn chờ hỏi lại là hết đường nhập tài khoản mới. Đường
  đưa hóa đơn sang `issuing` giữ `FOR SHARE` trên dòng pháp nhân trước khi chạm hóa đơn, nên lệnh lưu pháp nhân chạy
  song song phải chờ rồi mới xét (không lọt khe giữa lúc xét và lúc ghi). Test:
  `TestEntity_AccountLockedWhileIssuing`.
- Lệnh `invoice.issue` bị bỏ tay ở màn việc nền (`queue.AbandonJob` → `expired`, không qua `OnTerminal`, tra lại
  `in_doubt` không thấy nữa): Cập nhật thông tin và lịch `invoice.poll` đều ghi lệnh `invoice.lookup`; hãng có → `issued`;
  hãng trả lời "chưa có" mà hóa đơn còn `issuing` thì xét lệnh phát hành của lần đó (tìm theo DedupeKey
  `<mã>:<lần>`): đã `expired` hoặc `dead` → về `draft` kèm câu báo; không có lệnh → ghi lại lệnh; còn chờ, đang chạy,
  `in_doubt` → để lệnh tự kết thúc. An toàn vì lần phát hành sau luôn hỏi trước khi gửi. Test:
  `TestRefresh_AbandonedCommandBackToDraft`.
- Lịch hỏi lại không bỏ đói: migration `0903` thêm cột `invoice.invoices.polled_at`; `PollInvoices` chọn hóa đơn chưa
  từng được chọn hoặc được chọn lâu nhất trước và ghi mốc này (không đổi `version`, `updated_at`). Pháp nhân
  `auth_failed` thì lịch không chọn gì; lệnh `invoice.lookup` gặp hãng không nhận tài khoản thì đánh dấu pháp nhân
  `auth_failed` (một cảnh báo) và xong, không `dead` theo từng hóa đơn. Test: `TestPoll_RotatesAndPausesOnAuthFailed`.
- Chưa gửi được (`Issue` trả `ErrNotSent` sau khi hãng đã trả lời "chưa có"): lệnh `dead`, không tự gửi lại, hóa đơn về
  `draft` kèm câu báo.
- `auth_failed`: một transaction ngắn sửa pháp nhân (có điều kiện `credential_updated_at`, nên tài khoản vừa nhập lại
  không bị đánh dấu), đưa hóa đơn về `draft` kèm câu báo, ghi lệnh `invoice.auth_alert`; áp cho cả lần hỏi trước khi gửi
  lẫn lần gửi. Ngoại lệ: hóa đơn đã có lần gửi không rõ kết quả (ô Lỗi đang là câu "Chưa rõ kết quả…", `StartIssue` xóa ô
  này mỗi lần phát hành) mà lần hỏi gặp `auth_failed` thì giữ `issuing`, lệnh `in_doubt`; shop nhập lại tên đăng nhập,
  mật khẩu, lượt tra lại kế tiếp ra `issued` hoặc về `draft`. Cảnh báo đi theo mẫu sẵn có của hãng vận chuyển: tin
  Telegram vận hành qua `Alerter` chung (khóa `invoice-auth:<pháp nhân>`, chỉ có mã pháp nhân), không phải thông báo
  trong màn cho người có `invoice.settings.manage`: repo chưa có kênh thông báo theo quyền. Trạng thái `auth_failed`
  hiện ở tab Cài đặt. Mọi lệnh `dead` còn có cảnh báo chung `dead:<loại>` của hàng đợi.
- Cập nhật thông tin nhận hóa đơn `draft`, `issuing`, `issued`; `todo`, `skipped` → bỏ qua với mã mới
  `invoice_not_issued`. Hãng chưa có thì lệnh hỏi không đổi gì, trừ hóa đơn `issuing` có lệnh phát hành đã bị bỏ tay
  (dòng "bỏ tay" ở trên): còn lệnh thì về nháp là việc của lệnh phát hành (tra lại `in_doubt`). Cần pháp nhân có tài khoản hãng (không đòi `active`, để còn hỏi được khi
  pháp nhân vừa tắt).
- Lịch `invoice.poll` so `updated_at` của hóa đơn với đồng hồ của worker (`Deps.Now`); lệnh hỏi có DedupeKey
  `poll:<id>:<kỳ>`. Lịch nối ở `cmd/crm/main.go` (`mods.Invoice.Schedules()`), không qua `modules.Schedules`.
- Tệp: 409 `invoice_not_issued` khi chưa phát hành, 502 `invoice_provider_unavailable` khi hãng không trả (không chép
  lỗi của hãng). Tệp do hãng dựng nên cổng che SĐT không áp được: người không có quyền xem SĐT khách tải hóa đơn có SĐT
  người mua → 403 `forbidden`; hóa đơn không có SĐT thì tải được (`phoneExempt` ghi lý do). **Chờ chủ shop chốt** cách
  này hay cho mọi người có `invoice.read` tải.
- `Document` thêm người mua (tên, mã số thuế, địa chỉ, SĐT), hình thức thanh toán, ngày bán; dòng thêm loại và mã.
  `Document` có `LogValue()` chỉ ghi mã tham chiếu, loại, số dòng. Payload lệnh chỉ có mã.
- Tự phát hành (`apply = issue`): consumer `order.delivered` xếp lệnh ngay trong transaction lập hóa đơn, chỉ cho hóa đơn
  vừa lập và là nháp; hóa đơn `todo` không tự phát hành. Dòng lịch sử `issue_requested` không có người làm.
- Lịch sử hóa đơn thêm loại: `issue_requested`, `issued`, `issue_rejected`, `issue_not_sent`, `issue_unknown`, `tax_code`.
- Thứ tự khóa: ADR-46 nhóm 12e đã ghi đường phát hành (không thêm bảng).
- Quyền `invoice.issue` loại toàn shop, mặc định chỉ Chủ, không có migration điền quyền. Số đếm: dòng cần khóa 60 → 61;
  "Có sẵn quyền" 22 → 23, "Khóa" 361 → 360.
- Chưa làm ở PR này (plan màn có nhắc): xóa hóa đơn bên hãng trước khi xóa nháp; tài khoản không ký từ xa.

## PR HD-5. Hóa đơn điều chỉnh

**Tệp:** `invoice/{adjust.go, adjust_test.go}`, consumer thêm ba topic.

Theo bảng 12 ô của việc 10. Dữ liệu trả lấy từ `order.GetReturn` theo `returnId` của sự kiện (`order.ReturnReceived`,
`returns.go:138`). Khác plan module, theo mã thật:

- `carrier_return`: đơn chưa từng Thành công (trừ khi đã lùi trạng thái), nên thường rơi vào cột "Chưa có hóa đơn".
- `partial_delivery`: đơn phát `order.delivered` với `Partial = true` trước; nháp lúc đó dựng theo phần đã giao (đọc
  phiếu `partial_delivery` của đơn), nên khi kho nhận phần hoàn thường không còn gì để điều chỉnh. Vẫn giữ nhánh điều
  chỉnh cho ca hóa đơn đã phát hành đủ cả đơn.
- `customer_return`, `exchange`: đơn vẫn `delivered`; tiền giảm của mỗi dòng tính theo đơn giá trên hóa đơn gốc nhân số
  lượng trả, không lấy `refundAmount` (đã trừ phí trả hàng).
- Điều chỉnh: `kind = 'adjust'`, `seq` kế tiếp (khóa dòng hóa đơn gốc `FOR UPDATE`), số âm, đi qua nháp rồi phát hành
  như hóa đơn bán. Hóa đơn gốc chưa có mã cơ quan thuế → điều chỉnh ở `todo`, lý do `noTaxCode`.

Ghi chú của reviewer HD-3, HD-5 phải tính:

- Tạo tay cho đơn đã nhận hàng khách trả (`customer_return`, `exchange` đã `received`): HD-3 dựng nháp theo cả đơn (chỉ
  trừ phần giao một phần). HD-5 quyết định nháp tạo sau khi trả phải trừ phần đã trả, hay lập đủ rồi sinh điều chỉnh.
- `order.delivery_reversed` (lùi Thành công): HD-3 chưa xử lý, nháp `todo`/`draft` của đơn vẫn nằm đó. HD-5 xử lý cả
  nháp chưa phát hành (xóa hoặc đưa về `skipped`) chứ không chỉ hóa đơn đã phát hành (`TestOnReversed_IssuedGoesTodo`).

- [x] Test viết trước: `TestAdjust_Matrix` (12 ô), `TestAdjust_TwoReturnsDC1DC2`, `TestAdjust_NeverExceeds` (`rapid`),
  `TestAdjust_NoTaxCodeGoesTodo`, `TestOnReturned_NoOriginal`, `TestOnReversed_IssuedGoesTodo`.
  (`TestPartialDelivery_DraftByDeliveredPart` đã làm ở HD-3.) Thêm: `TestAdjust_ParallelReturns`,
  `TestAdjust_OriginIssuingThenIssued`, `TestAdjust_OriginIssuingThenBack`, `TestAdjust_AutoIssue`,
  `TestAdjust_PartialThenReturn`, `TestCreate_AfterReturnExcludesReturned`, `TestAdjust_DeleteAndRebuild`,
  `TestRebuild_ReturnedOrderDropsBlockedSale`,
  `TestAdjust_TenantIsolation`; hàm thuần `TestAdjustLines`, `TestFullAdjustLines`, `TestAfterReturns`,
  `TestAdjustStatus`, `TestAdjust_MatchesRefund` (`rapid`). Test hàm thuần đã chạy trên máy; test cần database chạy trên CI.
- [x] build, vet.
- [ ] `reviewer`, mở pull request, CI xanh.

Khác plan, theo mã (migration 0905):

- Tiền giảm của từng dòng lấy tiền hàng của dòng phiếu trả (`ReturnItem.RefundAmount`: `order` tính bằng
  `pricing.RefundFor`, là số `cash` hoàn; chưa trừ phí trả hàng, món thiếu không tính), không lấy "đơn giá × số lượng":
  đơn giá trên hóa đơn đã làm tròn nên nhân lại lệch vài đồng so với tiền hoàn. Phiếu giao một phần: tiền dòng × số
  không nhận ÷ số mua, làm tròn xuống (như `deliveredItems`). Mỗi dòng bị chặn ở phần còn lại của dòng hóa đơn gốc và
  của cả hóa đơn gốc (`adjustLines`), có chốt cuối `errAdjustExceeds` trước khi ghi.
- Hai cột mới: `invoice.invoices.return_id` (unique theo shop: mỗi phiếu trả tối đa một hóa đơn điều chỉnh, sự kiện tới
  lại không lập thêm, chèn bằng `ON CONFLICT DO NOTHING`) và `invoice.invoice_lines.order_item_id` (khớp dòng phiếu trả
  với dòng hóa đơn gốc). Dòng điều chỉnh giữ `line_no` của dòng gốc, số lượng dương, tiền âm. Dòng hóa đơn lập trước
  0905 không có `order_item_id`: phiếu trả của các hóa đơn đó không khớp được dòng, không sinh điều chỉnh (hệ thống đang
  thử, chưa có hóa đơn thật).
- Hàng trả đã nằm trong nội dung hóa đơn thì không điều chỉnh lần nữa: số giảm của một dòng không quá số hóa đơn còn ghi
  thừa so với số khách còn giữ (`heldOf`).
- Ghi chú reviewer 1: mọi lần dựng hóa đơn bán (consumer, tạo tay, Tạo lại, lưu người mua) trừ phần không giao **và**
  hàng khách trả kho đã nhận (`goneOf`, `afterReturns`). Không lập đủ rồi sinh điều chỉnh.
- Ghi chú reviewer 2: `order.delivery_reversed` xóa hóa đơn bán `todo`/`draft` (dòng `skipped` để nguyên). Hóa đơn bán
  đang hoặc đã phát hành thì không đổi; lập một hóa đơn điều chỉnh giảm toàn bộ ở `todo` kèm câu "Đơn đã lùi trạng thái
  sau khi phát hành…" (chưa gắn phiếu trả, chưa phát hành được). Kiện hoàn về kho (`carrier_return` đã nhận) thì chính
  hóa đơn đó gắn phiếu và sang nháp; đơn giao lại (`order.delivered`) thì bị xóa. Plan màn ghi "đưa về Cần xử lý": hóa
  đơn gốc đã phát hành không sửa được nên dòng nằm ở Cần xử lý là hóa đơn điều chỉnh.
- Hóa đơn gốc còn `issuing` lúc phiếu trả về: vẫn lập hóa đơn điều chỉnh, ở `todo` kèm câu "Hóa đơn gốc đang phát
  hành…". Gốc phát hành xong, hoặc có mã cơ quan thuế → các điều chỉnh chờ tự sang nháp (`PromoteAdjusts`, cùng
  transaction ghi kết quả; plan ghi bấm Tạo lại, vẫn bấm được). Gốc quay về nháp (hãng chưa nhận) → hóa đơn gốc bị giữ ở
  `todo` kèm câu "Đơn có hàng trả…" (`BlockSaleWithAdjusts`), Tạo lại dựng theo phần khách còn giữ và xóa điều chỉnh chờ.
- Điều chỉnh được lập cả khi `apply = manual` hay shop đã tắt xuất theo đơn: đó là việc phải làm tiếp của hóa đơn đã phát
  hành. Tự phát hành điều chỉnh chỉ khi `orders` bật, `apply = issue`, pháp nhân dùng được, và hóa đơn vừa lập là nháp;
  điều chỉnh tự sang nháp sau (`PromoteAdjusts`) không tự phát hành.
- Phiếu không còn gì để giảm thì không lập hóa đơn 0đ.
- Tạo lại: đơn không còn Thành công (không còn gì để xuất) → người gọi có thêm quyền `invoice.draft.delete` thì hóa đơn
  bán nháp, cần xử lý bị xóa cùng điều chỉnh chờ và ghi thêm một dòng audit `invoice.draft.delete` cùng dạng với lệnh
  Xóa (`Rebuild` nhận cờ `canDelete` từ handler, module không tự đọc quyền); người chỉ có `invoice.draft.create`, và
  dòng Không xuất hóa đơn: giữ nguyên, bỏ qua với `invoice_order_not_delivered`
  (`TestRebuild_ReturnedOrderDropsBlockedSale`, `TestInvoiceAPI_RebuildDeletesOnlyWithDeletePermission`). Hóa
  đơn điều chỉnh mà hóa đơn gốc chưa phát hành → `invoice_blocked`. Tạo lại, Xóa hóa đơn bán xóa luôn các hóa đơn điều
  chỉnh chưa gửi hãng của nó.
- Hóa đơn điều chỉnh không xóa riêng được: Xóa bỏ qua với `invoice_not_draft`. Phiếu trả không phát lại sự kiện, Tạo lại
  hóa đơn gốc đã phát hành bị bỏ qua, tạo tay chỉ trả hóa đơn bán, nên xóa là mất hẳn phần phải điều chỉnh. Điều chỉnh
  chỉ bị xóa cùng hóa đơn bán của nó (`dropSales`); nằm cùng lô với hóa đơn bán đó thì tính là đã làm, không liệt kê
  ở danh sách bỏ qua (`TestDelete_SaleWithAdjustInLot`).
- Không thêm API, không thêm quyền: danh sách và `GET /orders/{id}/invoices` đã trả `origin {ref, number}` từ HD-3.
  openapi chỉ đổi mô tả của Tạo lại. Hãng giả nhận chứng từ `adjust` như chứng từ bán (không đổi).
- Thứ tự khóa: ADR-46, mục riêng của HD-5 dưới nhóm 12e.
- `order.cancelled` sau Thành công không xảy ra được: `state.Check` của `order` không có cạnh `delivered → cancelled`,
  nên consumer không nghe topic này.
- Deploy: không đưa lên bản có HD-3 mà thiếu HD-5. Dòng hóa đơn lập trước migration 0905 không có `order_item_id`, phiếu
  trả của các hóa đơn đó sẽ bị bỏ sót điều chỉnh.

## PR HD-6. Nối màn

**Tệp:** `console/src/screens/hoa-don-dien-tu/*`, `console/src/shared/OrderInvoice.tsx`, `console/src/app/menu.ts`,
`screens/don/*`; xóa `console/src/shared/invoiceDemo.ts`; dữ liệu giả cho `dev:gia` chuyển sang handler giả của `qa/`.

- Bỏ cờ `INVOICE_DEMO`; route dùng quyền thật; tab, nút ẩn theo sáu quyền; bỏ dòng khóa "Hóa đơn điện tử" ở menu.
- Mọi lệnh ghi mang `Idempotency-Key`; đang lưu thì khóa nút; 403, lỗi tải có trạng thái riêng.
- Làm nốt phần màn giả chưa có: ba ô lọc ngày, ô tích chọn cả trang, tab Xuất hóa đơn ở form sửa đơn, thông tin Xuất
  hóa đơn đi theo đơn.
- Ghi chú của reviewer HD-3: người không có quyền xem SĐT mở tab Xuất hóa đơn nhận SĐT đã che (`******4567`); gửi lại
  nguyên số đã che ở `PUT /orders/{id}/invoice-buyer` thì máy chủ trả 422 `phone_masked`. Màn phải giữ ô SĐT ở trạng thái
  chỉ đọc hoặc không gửi trường này khi người dùng không sửa, và có câu báo riêng cho mã lỗi đó.
- Ô tên, ô địa chỉ người mua ở Cài đặt không nhận từ khóa `CUSTOMER_MOBILE` (422 `setting_out_of_range`); gợi ý từ khóa
  trên màn ghi rõ từ khóa này chỉ dùng cho ô Số điện thoại.
- [x] `tsc`, `eslint`, `vitest` thư mục đã sửa; tự xem 1512 và 375. (31/12: `tsc` sạch; `eslint` các tệp đã sửa sạch;
  `vitest run` 245 tệp, 2218 test đạt, có `src/shared/invoice.test.ts` 32 test; `make jscpd` 0 clone; xem bằng API giả
  cổng 5186 ở 1512 và 375.)
- [ ] Mở pull request, CI xanh.

**Khác plan (HD-6).** Máy chủ không đổi; chỗ màn chốt không khớp API thì giữ giao diện, chọn cách gọn nhất:

| Chỗ | Màn chốt | API thật | Đã làm |
|---|---|---|---|
| Pháp nhân, cài đặt, danh sách hãng | Tab nào cũng đọc | Chỉ quyền `invoice.settings.manage` đọc được | Khối "Chưa có pháp nhân" ở tab Sản phẩm, Hóa đơn và ô Người bán, Ký hiệu trong popup hóa đơn chỉ hiện với người có quyền Cài đặt; người khác thấy "–" |
| Lưu pháp nhân | Lưu là biết hãng nhận hay không | Lưu trả `checking`, việc nền kiểm sau | Popup giữ trạng thái bận, hỏi lại mỗi 2 giây tới `active` (đóng, báo xong) hoặc `auth_failed` (chữ đỏ dưới ô Mật khẩu); quá 20 giây thì đóng, báo xem trạng thái ở tab Cài đặt |
| Kiểm tra kết nối | Báo kết quả ngay | Chỉ xếp việc nền, trả 202 | Báo "Đang kiểm tra", hỏi lại tới khi `lastCheckAt` đổi; kết quả hiện ở nhãn Trạng thái và dòng "Kiểm tra lần cuối" |
| Nhãn trạng thái pháp nhân | Hoạt động / Không hoạt động | Thêm `checking`, `auth_failed`, `draft` | Thêm ba nhãn: Đang kiểm tra kết nối, Hãng không nhận tài khoản, Chưa có mật khẩu hãng |
| Sản phẩm "không tạo hóa đơn" | Ô chọn từ danh sách, hiện tên | Lưu `skipVariantIds`; `GET`, `PUT /invoice/settings` trả kèm tên ở `skipVariants` (chỉ đọc) | Ô tìm sản phẩm dùng chung (`VariantSearch`, cần quyền xem hàng); tên lấy từ máy chủ nên máy nào cũng hiện. Mã không còn trong danh mục: máy chủ không trả tên, màn hiện "Sản phẩm …6 ký tự cuối", vẫn bỏ được |
| Tên xuất hóa đơn: ô tìm "Id" | Ô gõ | Không có lọc theo id | Đổi thành mục khóa; cột ID hiện 6 ký tự cuối của mã |
| Tab Ghép: lọc "Tên sản phẩm xuất hóa đơn" | Ô gõ chữ | Lọc theo `nameId` | Ô chọn một tên đang Hoạt động; bấm "N sản phẩm" ở tab tên là sang tab Ghép đã lọc |
| Số đếm ba tab con của Sản phẩm | Luôn hiện | Không có đếm tên | Đếm tên bằng một trang 200; quá 200 tên thì ba tab không hiện số |
| Danh sách hóa đơn, tab Ghép | Một trang | Phân trang con trỏ | Thêm chân trang dùng chung (`ListPager`) và ô tích chọn cả trang |
| Xóa hóa đơn | Câu "CRM xóa bên hãng trước" | Máy chủ chỉ xóa trong CRM (HD-4 chưa làm) | Bỏ câu đó khỏi popup xác nhận |
| Lý do Cần xử lý | Sáu lý do | Có thêm `zeroTotal` | Thêm "Tổng tiền hóa đơn bằng 0đ" vào ô lọc |
| Tab Xuất hóa đơn ở form sửa đơn | Tab trong form sửa | Thông tin người mua lưu riêng (`PUT /orders/{id}/invoice-buyer`), không theo lệnh sửa đơn | Nút "Xuất hóa đơn" nằm ở dòng Hóa đơn điện tử của chi tiết đơn, mở cùng hộp, lưu thẳng. Đơn đang soạn: điền trước, lưu đơn xong màn tự ghi; ghi hỏng thì báo, đơn vẫn lưu |
| SĐT người mua đã che | Chỉ đọc hoặc không gửi | `PUT` bắt buộc đủ trường, kể cả `phone` | Ô SĐT còn dấu `*` thì báo câu `phone_masked` và không gửi; người không có quyền xem SĐT phải gõ lại đủ số hoặc xóa trống ô mới lưu được |
| Menu đơn | Biết ngay đơn có hóa đơn chưa | Phải hỏi `GET /orders/{id}/invoices` | Mở menu lần đầu mới hỏi; điều kiện tạo (Thành công, ngày áp dụng) để máy chủ trả lời, màn hiện câu của `errors.ts` |
| Tải hóa đơn | Luôn tải được | 403 khi hóa đơn có SĐT mà người tải không có quyền xem SĐT | Báo "Hóa đơn này có số điện thoại người mua. Cần quyền xem số điện thoại khách mới tải được." |
| Tạo lại, đơn không còn Thành công | Chỉ có "Đã tạo lại N" | Có quyền xóa nháp thì máy chủ xóa hóa đơn, trả `deleted` (nằm trong `done`); không có thì bỏ qua `invoice_order_not_delivered` | Câu tổng kết tách "Đã tạo lại N, xóa M hóa đơn" kèm lý do; `deleted` đọc tùy chọn tới khi sinh lại client |
| Ô SĐT người mua đang che | Không có gợi ý | `phone_masked` khi gửi số còn dấu `*` | Hiện gợi ý dưới ô: "Số đang che. Gõ lại đủ số, hoặc xóa trống ô này rồi lưu." |

Tự đọc lại: còn dòng Đang phát hành thì danh sách, số đếm và popup hỏi lại mỗi 4 giây trong 2 phút đầu, sau đó 30 giây;
hết dòng Đang phát hành thì dừng và đọc lại pháp nhân (bắt ca `auth_failed`). Luật nằm ở `pollMs`, `entityPollMs`
(`console/src/shared/invoice.ts`), có test.

## PR HD-7. Chạy thử trên trang thật

Sau khi chủ shop cho deploy: bật `INVOICE_FAKE=1` trên bản thử, chạy bảy bước của việc 13, ghi bằng chứng vào
`bang-chung/hoa-don-dien-tu/`, ghi lệnh bật và đường lui vào `docs/RUNBOOK.md`, ghi `trang-thai.md`.
