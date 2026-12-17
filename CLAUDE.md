# CRM ELIMAZ — luật cho mọi phiên làm việc trong `apps/crm`

Viết tay, giữ ngắn: tệp này nạp vào **mọi lượt** của mọi phiên, mỗi dòng thừa tốn hạn mức. Chỉ ghi điều không đọc được
từ code. Chi tiết lệnh, CI, bể máy, module mẫu: `docs/luat-chi-tiet.md` (đọc khi cần).

- Spec (bản 2.1): `../../docs/crm/specs/2026-11-10-crm-rieng/`. ADR-44 là danh sách thư viện được dùng.
- Kế hoạch: thư mục `../../docs/superpowers/plans/` (M0 `2026-11-15-crm-m0-nen-tang-ban-5.md`, M1 `2026-11-18-crm-m1-san-pham-kho.md`, các mốc sau cùng chỗ). Số task: `danh-so-task-toan-cuc.md` cùng thư mục.
- Luật website (Playwright cổng 4175/4176, mockup DESIGN.md website) **không áp dụng** ở đây.
- Mở phiên với thư mục làm việc là `apps/crm` (hoặc worktree của task): hook và `.claude/rules/` chỉ chạy khi đó.

## Người làm và người duyệt

- Claude viết code; chủ shop duyệt, không đọc code: báo cáo tiếng Việt, giữ thuật ngữ tiếng Anh, giải thích một lần.
- Chỉ làm đúng task được giao. Việc ngoài phạm vi ghi vào "Việc phát hiện thêm" của tệp task, không tự làm.
- Commit cục bộ sau mỗi task là được phép. **Không push, không deploy, không vào máy chủ, không tạo tài khoản** khi chưa có OK riêng của chủ shop trong chat.
- CRM không gọi, không đọc dữ liệu Nhanh, trừ ngoại lệ ADR-48: `crm nhanh-snapshot`, `crm nhanh-import-products` (Task 541, chỉ đọc bản chụp), gói `internal/adapters/nhanh` (chỉ đọc, trước và trong đêm mở); `tests/arch/no_nhanh_test.go` cấm nơi khác. Dữ liệu khách thật chỉ ở server, không vào testdata hay nhánh `ci/*`.
- **Gọn nhất đạt yêu cầu** (chủ shop 05/12/2026, plugin ponytail): thay đổi nhỏ nhất giải quyết trọn yêu cầu; không thêm tầng, cấu hình, trừu tượng, tham số chưa ai cần. Riêng vùng tiền, đơn, tồn kho, quyền, migration và vùng rủi ro cao (`HIGH_RISK_DIRS`): làm kỹ, đủ thủ tục như cũ. Chọn công nghệ thì so bằng kiến trúc, vận hành, số đo, không vì "quen". Thư viện ngoài ADR-44: thêm một dòng vào `docs/phu-thuoc.md` (tên, phiên bản, giấy phép, việc nó làm, vì sao thư viện chuẩn không đủ).
- **Tích hợp dịch vụ ngoài** (Zalo, Facebook, hãng vận chuyển…): gọi API thật một lần trước khi thiết kế, ghi kết quả vào tệp task; tài liệu nói một đằng, API thật làm một nẻo thì theo API thật và báo chủ shop.

## Quy trình làm việc (chủ shop chốt 06/12/2026)

**Chia việc**
- Nhỏ (tả trong 1 câu, không đổi hành vi, không chạm vùng rủi ro): làm luôn → test chỗ đổi → commit, không cần tệp task, reviewer.
- Vừa: tệp `docs/yeu-cau/` có các ca có số → chủ shop OK → làm.
- Lớn / API ngoài: phỏng vấn → đặc tả → gọi API thật trước → chia phần.
- Giao diện: chủ shop duyệt ảnh trước, code sau.
- Vùng rủi ro (`HIGH_RISK_DIRS` trong `scripts/agent/lib.sh`, `migrations/`, `queries/`, `openapi/`): luôn từ "vừa" trở lên; cổng commit chặn đường tắt.

**Skill dùng ở đâu** (skill lo cách làm; trái nhau thì "Luật thắng" dưới đây thắng)

| Lúc | Skill |
|---|---|
| Chưa rõ làm gì / làm cách nào (vừa, lớn, giao diện) | `brainstorming`; đầu ra là tệp `docs/yeu-cau/`, không viết `docs/superpowers/specs` |
| Chia việc lớn thành phần | `writing-plans` (chỉ việc lớn) |
| Sửa lỗi | `systematic-debugging` |
| Viết code | `test-driven-development` + `ponytail` + `golang-*` theo vùng chạm |
| Màn hình | `impeccable`, chỉ làm gọn màn có sẵn; `DESIGN.md` và mockup đã chốt thắng |
| Trước khi báo xong | `verification-before-completion`; bằng chứng là kết quả `scripts/agent/ci-task.sh` |
| Review | agent `reviewer` (chạm vùng rủi ro: gọi với `model: opus`; còn lại Sonnet) |

Không dùng: `subagent-driven-development`, `executing-plans`, `dispatching-parallel-agents` để viết code,
`requesting-code-review`, lệnh `/open-code-review:*` gọi trực tiếp, các lệnh vẽ lại giao diện của impeccable
(`live`, `generate`, `bolder`, `overdrive`, `delight`, `document`).

**Luật thắng khi trái nhau**
- Mọi điểm quyết định ghi 4 dòng vào tệp yêu cầu: được · mất/rủi ro · tốn (dựng một lần / mỗi lần dùng; số ước ghi "ước") · cách khác.
- Sửa cùng một lỗi 2 lần không được: dừng, ghi mục "Dừng để hỏi" trong tệp task, viết lại ca (thắng con số 3 của systematic-debugging).
- Phải đổi kế hoạch giữa chừng: dừng, nêu đánh đổi, chờ chủ shop OK.
- Thấy yêu cầu có rủi ro hay có cách rẻ hơn: nói ra kèm bằng chứng trước khi làm.
- Đổi hành vi thì viết test thất bại trước; đổi chữ, cấu hình, tài liệu thì không cần test.
- Mỗi task một phiên ngang hàng mở từ phiên điều phối, làm liền một mạch, không chia vì ngữ cảnh (lưới an toàn 400 nghìn token). Kết thúc: giữ nhánh và báo (finishing-a-development-branch chỉ lựa chọn giữ nhánh); chỉ phiên điều phối gộp, push, deploy. Tối đa 2 phiên viết code cùng lúc. Agent con chỉ để đọc, soát.

## Cách làm mỗi task

Các bước dưới đây cho việc vừa, lớn (việc nhỏ: xem "Chia việc"). Tệp yêu cầu theo mẫu `docs/yeu-cau/_mau.md`; các ca là tiêu chí và là test.

Quy trình đầy đủ: `docs/quy-trinh-lam-viec.md`.

0. Tạo tệp task: `scripts/agent/new-task.sh NN "Tên task"` (từ mẫu `docs/tasks/_mau.md`, đặt làm task đang chạy; trạng thái lưu ngoài git).
1. Đọc task trong kế hoạch, Interfaces của các task nó dùng, mục spec và ADR liên quan. Spec mơ hồ, mâu thuẫn, cần đổi thiết kế, cần việc ngoài máy: dừng và hỏi chủ shop.
2. **Trước khi viết test**, điền tệp task: **Ảnh hưởng** (ký hiệu Go xuất ra ngoài sẽ đổi và số chỗ tham chiếu qua LSP `findReferences`, gói phụ thuộc ngược `go list`, operation OpenAPI, chỗ dùng trên màn hình, câu sqlc và bảng, pha migration, test sẽ chạy); **Tái dùng** (đã kiểm gì trong `docs/danh-muc-dung-chung.md`, dùng lại cái nào hoặc vì sao viết mới); **Soát thiết kế** (chỉ câu ở mục 5, 6 của quy trình liên quan tới phần sẽ chạm).
3. Viết code theo skill `test-driven-development`. Đổi cấu trúc (dời, đổi tên, tách) và đổi hành vi ở hai commit khác nhau.
4. Sửa định nghĩa một ký hiệu thì sửa mọi chỗ dùng trong cùng task (đổi tên bằng rename của gopls). Chuyển sang cách mới thì **xóa** cách cũ, không bọc trong điều kiện.
5. Trước khi báo xong: hook Stop chạy build và vet của gói đổi và gói phụ thuộc; lint, test, mã sinh, dò trùng do `scripts/agent/ci-task.sh` kiểm (mặc định chạy từ xa). Không qua thì sửa tiếp. Sửa cùng một lỗi 2 lần không qua thì dừng và báo chủ shop, không vượt hook.
6. Điền bảng bằng chứng theo skill `verification-before-completion`: ca → tên test → lệnh đã chạy → trích kết quả.
7. Task có mã: `git add <tệp>` (lệnh riêng, không `-A`), rồi chạy agent `reviewer` (model Sonnet, theo quy trình Open Code Review của Alibaba, luật dự án ở `.opencodereview/rule.json`; review `git diff --cached`; hook ghi dấu duyệt gắn với phần đã stage, sửa sau đó phải stage và review lại). Chép kết luận vào mục Reviewer của tệp task. Chỉ sửa phát hiện ảnh hưởng tính đúng. Task chỉ đổi tài liệu, cấu hình: không cần reviewer.
8. `git commit -m "..."` (không đường dẫn, không `-a`, không `--no-verify`; git hook chặn khi tệp task chưa đủ hoặc chưa có dấu duyệt), rồi `scripts/agent/finish-task.sh`, rồi báo chủ shop bằng tiếng Việt.

Dấu hiệu chệch hướng, gặp là dừng và báo: sửa đi sửa lại một chỗ; làm thêm thứ không ai yêu cầu; muốn tắt, xóa, nới một test.

## Lệnh (chi tiết: `docs/luat-chi-tiet.md`)

- `scripts/agent/ci-task.sh` — cổng kiểm của một task, chạy trước khi review; mặc định chạy từ xa trên GitHub Actions (chủ shop 05/12: chỉ GitHub; `scripts/ci/pool.py` còn giữ chỗ). Gặp dòng `== DỰ PHÒNG CUỐI: chạy trên máy Mac` thì báo chủ shop.
- Điều phối viên test bản đã gộp: `scripts/ci/merge-test.sh`; gộp mốc thì thêm e2e `CRM_CI_E2E=1`.
- `make ci` — toàn bộ cổng kiểm. Một gói: `go test -race ./internal/platform/queue/...`. Chỉ test gói vừa đổi và gói nhập chúng; chạm vùng rủi ro cao (`HIGH_RISK_DIRS` trong `scripts/agent/lib.sh`) thì chạy cả bộ của vùng đó.
- `make gen` — sinh lại ogen, sqlc, bảng route. PostgreSQL dev: `make db-up` (5442). Không dùng cổng 4175, 4176, 4180, 4181. Nhiều database song song: `COMPOSE_PROJECT=crm-tNN CRM_PG_PORT=54x2`, chỉ xóa container, volume của mình.
- Test mới của gói lớn (order, fulfillment, inventory, customer, catalog…) gọi `t.Parallel()` khi có database riêng (`testkit.OpenStaff`) và không dùng trạng thái chung của tiến trình.
- Màn hình: `cd console && npm test`, `npx tsc --noEmit`, `npx eslint .`
- **Component bắt buộc lấy từ shadcn/ui** (chủ shop 16/12, 17/12), theo thứ tự: (1) shadcn có thì `npx shadcn add <tên>` vào `console/src/components/ui/` và dùng nó, không sửa mã gốc (chạy lại lệnh với `--overwrite` phải không đổi gì); chỉnh màu, cỡ chữ, góc bo qua theme (`src/theme.css`), chỉnh cỡ/biến thể qua `className` ở lớp bọc `console/src/ui/`; (2) shadcn không có hoặc không chỉnh được tới mockup thì tự viết, ghép từ component shadcn + Tailwind; (3) chỉ một màn dùng thì viết ngay trong màn đó, từ hai màn trở lên thì đặt ở `console/src/ui/`. Trước khi tự viết, kiểm `npx shadcn view <tên>` (vd. `combobox`, `calendar`, `sidebar`).
- **Kiểu viết bằng lớp Tailwind ngay trên phần tử** (chủ shop 17/12), chỉnh màu, cỡ, góc bo qua biến của `src/theme.css`. Chỉ viết tệp `.css` cho trường hợp Tailwind không làm được (vd. kiểu cho nội dung HTML ngoài, `@keyframes` riêng), kèm một dòng chú thích vì sao. Làm đúng một lần cho xong, không để sửa đi sửa lại.
- **Màn chỉ dùng `console/src/ui/`**: không viết tay `<dialog>`, `<table>`, class `btn`, chip, trạng thái tải/rỗng/lỗi (lint chặn ngoài `src/ui`); thiếu thì thêm vào `ui/` kèm test và mục trang "Bộ component". Chuẩn: `DESIGN.md` (thắng khi khác), mockup `docs/mockups/ux-ctv/` (khung màn chuẩn 16/12, mục "Mẫu màn làm việc" của DESIGN.md), `ux-1612`, `ux-0312`. Phân trang: bảng qua `DataTable more`, danh sách phụ `ui/LoadMore`. Khoảng cách giữa khối dùng `ui/Stack`.
- **Giao diện theo quy trình** (chủ shop 03/12, đổi 05/12): task chạm `console/src` theo `docs/quy-trinh-giao-dien.md`: phân loại M/N (M cần mockup chốt trước); dùng skill **impeccable** (`.claude/skills/impeccable`, chạy `critique`/`audit`/`polish` theo `DESIGN.md`) thay agent `design-critic`; `check-ui` trước/sau; gửi chủ shop sau khi impeccable không còn lỗi nặng; `task-check` chặn khi thiếu mục "Giao diện".

## Không được sửa tay

- Mã sinh: `internal/httpapi/gen/**`, `**/internal/store/**`, `internal/httpapi/routes_gen.go`, `console/src/api/**`. Sửa nguồn (`openapi/openapi.yaml`, `queries/**/*.sql`) rồi `make gen`.
- Migration đã commit: thêm migration mới, không sửa tệp cũ. Lệnh thu hẹp (`DROP`, `RENAME`, đổi kiểu, `SET NOT NULL`) cần dòng `-- contract: <bản đã ngừng dùng>` ngay phía trên.
- Hook PreToolUse chặn hai loại trên; bị chặn nghĩa là đang làm sai chỗ, không phải lỗi của hook.

## Dùng lại trước khi viết mới

- Trước khi viết một hàm hay kiểu có thể dùng chung: đọc `docs/danh-muc-dung-chung.md` (sinh tự động từ `go doc`, có dòng "khi nào không dùng"), rồi tìm theo tên và theo việc nó làm.
- Mã chung chỉ nằm trong `internal/platform/<việc>`, tên gói là danh từ nói rõ việc (`tenancy`, `queue`, `idempotency`). Không tạo gói `util`, `common`, `helpers`, `shared`.
- Logic nghiệp vụ của một module ở lại trong module đó, kể cả khi trông giống module khác. Chỉ gộp hai đoạn khi chúng cùng mục đích **và** cùng lý do thay đổi.
- Cảnh báo trùng của `dupl` hay jscpd là câu hỏi phải trả lời trong mục Tái dùng (gộp, hoặc giữ kèm lý do), không phải lệnh gộp.

## Lỗi và log

- Lỗi nghiệp vụ là sentinel (`var ErrX = errors.New(...)`) hoặc kiểu lỗi đặt trong module sinh ra nó. Bọc một lần bằng `fmt.Errorf("<việc đang làm>: %w", err)`, kiểm bằng `errors.Is`/`errors.As`, không so chuỗi.
- Đổi lỗi sang mã HTTP ở **một chỗ**: nhóm tệp `internal/httpapi/errors*.go`. Body lỗi luôn `{"error": "<mã>", "request_id": "<id>"}`, không bao giờ có vết lỗi.
- Thêm lỗi cho một vùng (Task 441): chỉ sửa `internal/httpapi/errors_<vùng>.go` (dòng `errorMapping` đúng thứ tự kiểm; mã chỉ vùng đó trả khai ở const của tệp đó, mã nhiều vùng dùng ở `errors.go`), thêm mã vào `x-error-codes` của `openapi.yaml` và dòng vào `errors_snapshot_test.go`; vùng mới thêm hàm vào `domainErrorMappers` (errors.go).
- Log chỉ bằng `log/slog`, ghi **một lần** ở mép (handler HTTP, worker), không vừa log vừa trả lỗi.
- Không bao giờ để SĐT, địa chỉ, nội dung tin, token vào log, dấu vết, cảnh báo hay audit. Dữ liệu cá nhân dùng các kiểu có `LogValue()` tự che.

## Cơ sở dữ liệu

- Mọi truy vấn của tiến trình ứng dụng chạy bằng role `crm_app`, trong `tenancy.WithTenant` khi chạm bảng có `tenant_id`.
- SQL tĩnh nằm trong `queries/**/*.sql` qua sqlc. SQL dựng lúc chạy chỉ nằm trong tệp `*_dynsql.go`, có `*_dynsql_test.go` chạy trên PostgreSQL thật.
- Cấm chế độ simple protocol của pgx. Tiền là `int64` đồng.

## Module mẫu (chi tiết: `docs/luat-chi-tiet.md`)

Module và đường mới làm theo đúng mẫu: module, đường đọc `internal/modules/identity` + `GET /api/v1/me` (Task 7);
chiều người bán `catalog` (Task 27); số dư và sổ chỉ ghi thêm `inventory` (Task 28); đường ghi
`POST /api/v1/platform/jobs/{id}/retry` (Task 12); lệnh nhiều module `order` (`create_m2.go`, `transition.go`, Task 73);
gọi dịch vụ ngoài: adapter `internal/adapters/<tên>` (mẫu `cfaccess`) + lệnh `commands` (`Enqueue` trong transaction,
không chắc đã gửi → `in_doubt`, không tự gửi lại). Module không nhập `net/http`.

## Bẫy đã gặp

Thêm một dòng mỗi khi chủ shop hoặc reviewer phải sửa cùng một lỗi lần thứ hai. Ghi lỗi gì, cách đúng là gì.
(Gom ngày 18/11 từ kết luận reviewer của Task 1–326.)

- RLS áp cả cho chủ bảng: mọi câu chạm bảng có `tenant_id` (kể cả câu kiểm trong test) chạy trong `tenancy.WithTenant` / transaction có `set_config('app.tenant_id', …, true)`; không thì ra 0 dòng mà không lỗi.
- `sum()`, `max()` trên tập rỗng trả NULL: dùng `coalesce(…, 0)` và có ca test tập rỗng.
- Hàm chạy trong `db.RetryTx` có thể chạy lại: gán lại mọi biến kết quả trong thân hàm, không cộng dồn, không gửi ra ngoài.
- Khóa nhiều bảng: đúng thứ tự `docs/adr/0046-thu-tu-khoa.md`; có test hai đường song song không deadlock.
- Mốc thời gian "đã gửi/đã xong" ghi khi việc thật sự xong, không ghi lúc bắt đầu (việc kết thúc giữa chừng bị bỏ sót).
- Đổi tên hay chữ ký: grep mọi chỗ gọi (cả test, console, tài liệu `docs/views.md`, `docs/quyen.md`) trước khi stage.
- Mục Ảnh hưởng, bảng bằng chứng: số ca, tên test, tên hàm phải khớp mã thật; reviewer đối chiếu từng dòng.
- Màn hình: chỉ vẽ hành vi mà máy chủ thật sự làm (quyền, chặn, lỗi); ca lỗi của API có trạng thái hiện riêng; mock trong test khớp quyền thật.
- Lỗi pgx tạm thời (57014, 57P01, 57P03, 53300, lỗi lúc nối): phân loại đúng là tạm thời, có test.
- Màn hình đọc dữ liệu phân trang: còn `nextCursor` thì chưa được coi là "hết"/"0" (Task 84); sửa (PATCH) chỉ gửi trường người dùng đổi (Task 85).
- Test không lấy một route, một ca "chưa làm" cụ thể của mã thật làm mẫu (gãy khi task khác làm nó): dò tự động hoặc dùng handler giả (Task 69, 82, 427).
- (M1, gom 21/11 ở Task 405.) Lượt thử và kết quả không chắc: bận/429/503 chờ theo `Retry-After`, không tiêu lượt nhưng có trần; mọi đường lỗi (kể cả khi ghi trạng thái lỗi cũng lỗi) phải tới `dead` có cảnh báo; không chắc đã gửi thì `in_doubt`, không tự hủy hay gửi lại; mỗi nhánh một test (Task 35, 43, 48, 408, 409).
- Chỉ đưa kết quả của transaction vào biến, bộ nhớ sau khi commit thành công (tx lùi thì giữ bản đã đọc); bản kê, `manifest` chỉ tin khi đối chiếu được với kho thật (Task 46, 409).
- Test so thời gian chỉ dùng một đồng hồ (không so `now()` của database với `time.Now()` của máy test); đúng/sai chờ theo sự kiện, giờ thật chỉ làm chốt chống treo (Task 400, 403, 420).
- Màn hình lúc đang tải, đang lưu, vừa lỗi 403: không vẽ như dữ liệu rỗng hay bảng cũ; khóa mọi thao tác (cả kéo thả) khi một lần ghi đang chạy (Task 48, 325, 330).
- Lệnh trong `RUNBOOK.md`, kể cả đường lui, chạy thật một lần và trích kết quả vào bảng bằng chứng (SQL trong ngữ cảnh tenant, biến compose bắt buộc) (Task 33, 410).
