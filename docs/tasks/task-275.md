# Task 275 — Dữ liệu giả cho bản thử và 20 kịch bản T1

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (Task 275 = M7-30, Phần D). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: chỉ THÊM `inventory.EnsureWarehouse` (tổng quát hóa `EnsureDefaultWarehouse`, hàm cũ gọi lại hàm mới, chữ ký cũ giữ nguyên; kho thứ hai cho M7-30). Gói mới `internal/testkit/fakedata` (hàm thuần, chưa ai tham chiếu). Trong `cmd/crm` (package main, không xuất): `runSeedStaging` đổi chữ ký (thêm stdout, logger), một chỗ gọi duy nhất ở `import_website.go` `runOneOffCommand`; sửa theo. Gộp phần trùng với `seed_web_fixture.go` (jscpd): thêm `seedCommandExit`, `seedModules` (cmd/crm, không xuất); `seedFixtureExit` và `runSeedWebFixture` gọi lại chúng, hành vi không đổi (test `TestRunSeedWebFixture_*`, `TestRun_SeedWebFixtureCommandLine` vẫn qua).
- Gói phụ thuộc ngược (go list): `inventory` ← catalog, order, fulfillment, httpapi, cmd/crm… (chỉ thêm hàm, không đổi gì cũ nên không gói nào bị ảnh hưởng hành vi); `fakedata` ← chỉ `cmd/crm`; `cmd/crm` không ai nhập.
- Operation OpenAPI bị chạm, oasdiff: không (lệnh CLI, không có route).
- Chỗ dùng trên màn hình: không (lệnh dòng lệnh + tài liệu).
- Câu sqlc, bảng, pha migration: không câu mới, không migration. `queries/inventory/warehouses.sql` `InsertWarehouseIfMissing` đã nhận `code`, `name`; dùng lại cho kho thứ hai. Ghi dữ liệu thử đều qua Writer/hàm công khai của catalog, inventory, customer, identity, order (không INSERT thẳng).
- Test sẽ chạy: `cmd/crm` (`TestSeedStaging*`), `internal/testkit/fakedata` (`TestFake*`), `inventory` (`TestEnsureWarehouse`, chỉ test lẻ); `tests/arch` ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có bộ sinh tên, SĐT thuần ngoài `perfseed`); tìm `fakeName`, `fakePhone` (perfseed/gen.go: không xuất, SĐT dải 090 khác dải `09999` của Task này, nhập testkit/perfseed vào cmd là sai chiều); `EnsureDefaultWarehouse`, `SeedOwner`, `CreateStaff`, `seed_web_fixture_apply.go` (mẫu ghi catalog, tồn qua phiếu điều chỉnh).
- Dùng lại / viết mới vì: dùng lại catalog.Writer.CreateProduct, inventory.CreateDocument/ReplaceLines/PostDocument, customer.Writer.FindOrCreateForOrder, order.Writer.Create/Cancel/SetPackingStatus, identity.SeedOwner/CreateStaff/ReplaceGrants, tenancy.SeedTenant/AddRoute. Viết mới `fakedata` (tên, địa chỉ, SĐT `09999`) vì gói perfseed khác mục đích (COPY thẳng, dải khác) và không xuất; để ở testkit/fakedata theo kế hoạch, không nhập module nên qua TestTestkitNoModules.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x (khớp kiến trúc): lệnh nằm ở `cmd/crm` (nơi nối), ghi chỉ qua public API module; không SQL thẳng, không gói `util`. `fakedata` thuần (không database, không module) → `internal/testkit/fakedata`. Production bị chặn trước mọi việc (`cfg.Env == "production"` → mã 2, trước cả đọc cờ). Không gọi Nhanh, không dữ liệu khách thật: SĐT cố định dải `09999xxxxx`, tên, địa chỉ sinh từ bảng hằng, email nhân viên miền `.invalid`.
- 5 (tiền): giá int64 đồng, tồn nạp bằng phiếu điều chỉnh có sổ; đơn qua `order.Writer.Create` nên sổ tồn, giữ hàng, tổng đơn giữ đúng bất biến. Sổ COD: đơn chưa có vận đơn nên 0 dòng sổ COD (tổng 0); các đơn đã giao/hoàn cần đường hãng, xem "Khác kế hoạch".
- 6 (đồng thời): chạy một tiến trình, tuần tự; mỗi nhóm (sản phẩm, tồn, khách, đơn) là một transaction `tenancy.WithTenant`/`RetryTx` ngắn (nhóm 50–100 dòng); thân transaction không giữ trạng thái giữa các lần chạy lại: chỉ dùng bộ đếm tính lại từ chỉ số, sinh ngẫu nhiên từ `rand` gieo theo (seed, chỉ số) nên chạy lại thân cho cùng kết quả. Thứ tự khóa: nhóm riêng nhau, mỗi lần gọi hàm module đã đúng ADR-46.
- Chạy lại trên tenant đã có sản phẩm: từ chối (errSeedStagingNotEmpty, thoát 1, không ghi) để không nhân đôi dữ liệu và giữ "cùng seed → cùng mã".
- Không áp dụng: migration, OpenAPI, quyền HTTP, hàng đợi lệnh ngoài (lệnh không gọi ra ngoài), log (không log SĐT/địa chỉ; chỉ số đếm).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| production → thoát 2, 0 dòng mới (Q21) | `TestSeedStaging_ProductionWritesNothing`, `TestSeedStaging_Refusals` | `go test -race -count=1 -run '^TestSeedStaging' ./cmd/crm/` | ok; 0 tenant sau lệnh production, cờ sai kể cả `--bậy` vẫn trả errSeedStagingProduction trước |
| cờ sai, vai trò không phải migrate → thoát 2 | `TestSeedStaging_Refusals` (9 ca cờ + sai vai trò) | như trên | ok |
| cùng `--seed 42`, hai database trống → cùng mã mẫu, mã đơn (kèm trạng thái, tổng), tồn | `TestSeedStaging_DataInvariantsAndDeterminism` | như trên | ok: 6 mẫu, 30 đơn, 18 dòng tồn giống từng dòng |
| sổ tồn đạt (`inventory.Reconcile` OK, 18 dòng), tổng sổ COD = 0 | cùng test | như trên | ok |
| mọi SĐT khách và SĐT giao bắt đầu `+849999` (09999) | cùng test | như trên | ok: 40 khách (không nhân đôi khách khi tạo đơn), 0 SĐT ngoài dải |
| đơn đủ nhóm (nháp, mới, chốt, đóng gói, hủy), 5 vai trò nhân viên, kho KHO2 trống | cùng test | như trên | ok |
| chạy lại trên tenant đã seed bị từ chối, không ghi thêm | cùng test (cuối) | như trên | ok: errSeedStagingNotEmpty, thoát 1 |
| đủ 20 kịch bản, mã ca khớp giữa hai tệp | `TestT1Docs_TwentyScenarios` | `go test -count=1 -run 'T1Docs' ./cmd/crm/` | ok |
| SĐT, tên, địa chỉ, mã mẫu giả: xác định, đúng dải, không trùng | `TestFakePhone_RangeAndUnique`, `TestFakeNameAddress_Deterministic`, `TestFakeProduct_StableAndDistinct`, `TestFakeVariantAttrs` | `go test -race -count=1 ./internal/testkit/fakedata/` | ok |
| EnsureWarehouse: tạo, chạy lại cùng kho, không đổi tên, không đụng MAIN, đầu vào rỗng bị từ chối | `TestEnsureWarehouse` (+ `TestDefaultWarehouse` giữ nguyên) | `go test -race -count=1 -run '^(TestEnsureWarehouse\|TestDefaultWarehouse)$' ./internal/modules/inventory/` | ok |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Đơn ở trạng thái Đang giao, Đã giao, Hoàn, Chờ hủy KHÔNG có trong dữ liệu giả: chúng chỉ tới được qua vận đơn và hãng (lệnh `commands`, webhook), không có đường công khai nào đặt thẳng; chèn SQL thì phạm luật "qua public API". Dữ liệu có các nhóm: nháp, mới, đã chốt, đang lấy hàng, đã đóng gói, đã hủy. Người thử tạo phần còn lại ở kịch bản 9–15 (ghi trong `t1-kich-ban.md`).
- Sản phẩm chưa có ảnh mẫu và nhãn kệ: ảnh cần kho tệp (SeaweedFS) và nhãn kệ chưa có API tạo sẵn ở catalog/inventory; ghi "Việc phát hiện thêm".
- Thêm `inventory.EnsureWarehouse` (tổng quát hóa hàm có sẵn, hàm cũ giữ chữ ký) vì không có đường công khai nào tạo kho thứ hai.
- "Tổng sổ COD bằng 0" đúng hiển nhiên (chưa có bút toán nào); test vẫn kiểm để bắt lỗi nếu sau này seed thêm vận đơn.

## Quyết định thay chủ shop

- Task 275 nằm ngoài danh sách đợt này theo ghi chú điều phối (274–280 để sau) nhưng được giao thẳng cho phiên này; làm theo giao việc trực tiếp, chỉ phần trong máy (lệnh seed + tài liệu), không chạm máy chủ, không tạo tài khoản. Phương án khác: bỏ qua task (bị bác vì giao việc rõ ràng, dễ đảo: nhánh chưa gộp).
- Kịch bản 2, 3, 4 (đăng nhập dự phòng, Task 248–259 để sau) vẫn viết đủ trong `t1-kich-ban.md` như kế hoạch, nhưng chưa chạy được tới khi nhóm D vào; ghi ở "Phụ thuộc task để sau".
- Nhân viên thử dùng email `<vai trò>@thu.elimaz.invalid` (miền `.invalid` không gửi thư được, không dữ liệu thật). Phương án khác: miền `.test`; chọn `.invalid` vì RFC 2606 bảo đảm không tồn tại.
- Chạy lại trên tenant đã seed: từ chối thay vì "bổ sung" (đơn giản, không nhân đôi, đảo được bằng database mới). Dấu đã seed là kho `KHO2`.
- Đơn gắn vào khách đã tạo (theo mã khách), không tạo khách mới theo SĐT, để 2000 khách đúng số; đơn ≤ khách.
- Mặc định cờ lấy đúng ví dụ kế hoạch (200 mẫu, 4 biến thể, 2000 khách, 300 đơn, seed 42); trần: 500 mẫu, 8 biến thể, 100000 khách (dải SĐT 5 chữ số).
- Xã giao hàng lấy từ danh mục địa giới của tỉnh 79 (seed-dev đã nạp xã 26734 cho dev; staging có danh mục thật thì dùng xã thật).

## Phụ thuộc task để sau

- Kịch bản 2, 3, 4 của T1 cần đường đăng nhập dự phòng (Task 248–259, nhóm D, để sau); kịch bản 7 cần màn live (Task 269+/LV), 16 cần màn đối soát, 18, 20 cần Task 262, 273 (đã làm trong đợt này).

## Việc phát hiện thêm

- Hai test không ổn định của task khác, gặp khi chạy ALL từ xa (đổi `internal/testkit` kéo cả bộ), không liên quan mã task này: `TestRun_NhanhImportCustomersCommandLine` (Task 542; `cmd/crm/nhanh_snapshot_customers_test.go:93` đòi đầu ra không có chuỗi "0911", mà mốc giờ của dòng log, vd `22:59:50.091110447`, có thể chứa "0911" → đỏ ngẫu nhiên, run 46199157146) và `TestFlashAdmission_LimitsPerSubject` (Task 525, `internal/httpapi/admission_test.go:221`, lượt 3 trả 200 thay vì 429, run 46200098795). Lượt từ xa trước đó (46196057540: cổng tĩnh chỉ đỏ jscpd, đã sửa; 6/6 phần test xanh; 46199157146: cổng tĩnh xanh, 5/6 phần test xanh) đều qua hai test này. Chưa sửa vì ngoài phạm vi; điều phối viên nên giao sửa riêng.

- Ảnh mẫu cho sản phẩm giả (cần kho tệp thử) và nhãn kệ: để task dựng bản thử trên server (Task 274+).
- Đơn ở trạng thái Đang giao/Đã giao/Hoàn trong dữ liệu giả: cần cách đẩy vận đơn qua hãng giả ở seed (có thể làm sau khi có server thử).

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11). Không có phát hiện phải sửa. Đã kiểm: production chặn trước cờ; chạy lại bị từ chối nhờ SeedTenant theo tên + dấu KHO2; mọi ghi qua API module; custIDs chỉ nối sau commit; ảnh hưởng khớp thực tế (EnsureWarehouse, runSeedStaging một chỗ gọi, seedCommandExit/seedModules); bảng bằng chứng khớp test. Lệch kế hoạch (không đơn Đang giao/Đã giao/Hoàn, không ảnh/nhãn kệ, kịch bản 2–4 chờ nhóm D) được đánh giá hợp lý, ghi sẵn ở mục tương ứng. Ghi chú: lệnh lỗi giữa chừng thì phải dùng database mới.
