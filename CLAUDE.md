# CRM ELIMAZ

CRM bán hàng thời trang: máy chủ Go (`cmd/`, `internal/`), PostgreSQL 18, màn hình nhân viên React trong `console/`.
Đây là dự án riêng; luật của website không áp dụng ở đây. Spec: `../../docs/crm/specs/2026-11-10-crm-rieng/`.

Mở phiên với thư mục làm việc là `apps/crm` hoặc worktree của nó: hook và `.claude/rules/` chỉ chạy khi đó.
Luật riêng từng vùng tệp (Go, migration và SQL, OpenAPI, màn hình) nằm trong `.claude/rules/`, tự nạp khi đọc hay
sửa tệp vùng đó. Màn hình trông thế nào: `DESIGN.md`.

## Lệnh kiểm

- Màn hình, chạy trong `console/`: `npx tsc --noEmit -p .` · `npx vitest run <tệp>` · `npx eslint <tệp>`
- Backend: test chạy trên GitHub khi mở pull request (`.github/workflows/ci.yml`), chia 8 phần chạy song song. Chỉ
  đổi `console/` hay tài liệu thì không chạy test Go. Không chờ test trước khi commit. Sau khi gộp, `main` chạy
  như pull request (chỉ nhóm bị đổi; có đổi backend thì thêm e2e). Trước khi deploy
  (chủ shop 29/12/2026): commit có lượt sau khi gộp chạy đủ mọi nhóm và xanh thì deploy được; thiếu nhóm nào thì chạy
  `gh workflow run ci.yml --ref main -f luot=toan-bo`, xanh mới deploy.
  Bản chỉ đổi màn hình (chủ shop 30/12/2026): `git diff --name-only <bản đang chạy> <bản sắp lên>` chỉ có `console/`,
  `docs/`, `*.md` thì chỉ cần `pr-console` sau khi gộp xanh, không chạy `toan-bo`. Vẫn hỏi chủ shop trước khi deploy.
- Máy Mac chỉ build, typecheck, unit test thuần. Docker, test cần database và e2e chạy trên GitHub. CRM không có
  test trình duyệt.
- Không chạy `golangci-lint` (kể cả một package) hay `go test ./tests/arch/` trên máy Mac; để CI chạy.

## Cách làm việc

Giao diện làm nhanh và gọn. Backend giữ đủ test. Chỉ test ca bị ảnh hưởng.

Hook chỉ còn (chủ shop 24/12/2026): chặn sửa mã sinh, migration đã commit, tệp hook; chặn push đè lịch sử hoặc xóa nhánh
từ xa, `--no-verify`, `pkill`; tự format; quét bí mật lúc commit. Build và vet tự chạy trước khi báo xong phần Go, không còn hook nhắc.

| Việc | Các bước |
|---|---|
| Giao diện | 5 bước ở mục "Làm một module giao diện" ngay dưới |
| Backend Go | Đổi hành vi thì viết test thất bại trước → sửa → commit → mở pull request. CI xanh mới gộp vào `main` |
| Vùng rủi ro: tiền, đơn, tồn, quyền, database (`HIGH_RISK_DIRS` ở `scripts/agent/lib.sh`, `migrations/`, `queries/`, `openapi/`) | Như backend Go. Trước khi mở pull request, chạy agent `reviewer` một lần trên cả nhánh; chép dòng kết luận vào mô tả pull request. ĐẠT mới mở |

### Làm một module giao diện

1. **Chốt nội dung** → `docs/luong-nhanh/<module>.md`. Nhanh có thì theo Nhanh (chỉ xem); không có thì theo yêu cầu
   chủ shop, backend sẵn có và một phần mềm cùng loại. Ghi rõ có gì, làm ngay gì, khóa gì. Chủ shop duyệt.
2. **Viết plan** → `docs/plan/<module>.md` (mẫu: `don-hang.md`). Mỗi việc đủ 6 mục: mở từ đâu, hiện gì, bấm từng
   bước, khóa gì, khi lỗi, API và cách kiểm. Chủ shop duyệt.
3. **Dựng màn thật** theo plan bằng dữ liệu giả (`cd console && npm run dev:gia`, cổng 5163), xong việc nào đánh dấu
   việc đó, tự xem ở 1512 và 375. Chủ shop chốt.
4. **Nối API**, backend thiếu thì bổ sung kèm test.
5. **Chạy thử hết luồng**, báo kết quả, commit.

Khác plan thì dừng và hỏi. Sửa nhỏ trên màn đã chốt: sửa luôn, tự xem, báo lại. Đang trao đổi thì không sửa tệp nào.

## Làm việc với chủ shop

Chủ shop duyệt, không đọc code.

- Báo cáo bằng tiếng Việt, câu ngắn, giữ thuật ngữ tiếng Anh.
- Làm đúng việc được giao. Chưa rõ cần gì mà làm sai thì tốn công: hỏi trước.
- Tự làm tới hết (chủ shop 29/12/2026: "tự động làm hết, có vấn đề gì thì hỏi lại để t chốt, đừng bắt t phải hỏi"):
  - Bước kế đã rõ thì làm luôn: sửa lỗi vừa tìm thấy, bật cờ và cài đặt trên bản thử, nghiệm thu trang thật, dọn dữ
    liệu thử do mình tạo, giao phiên khác phần của họ. Không dừng ở "còn chưa thử" khi tự thử được.
  - Phải chờ (CI, deploy, phiên khác) thì tự canh rồi làm tiếp, không đợi chủ shop nhắn.
  - Xong hay vướng đều tự báo. Cần chốt thì gom một lượt, mỗi điều một câu hỏi kèm đề xuất; phần không vướng vẫn làm
    tiếp. Chỉ hỏi: quyết định sản phẩm, chốt giao diện, deploy, và việc không lùi được hay chạm khách thật, tiền thật.
- Đề xuất nào cũng ghi: được · mất · tốn · cách khác.
- Báo xong kèm kết quả thật (tên test, tên hàm khớp mã thật); chưa kiểm gì thì nói ra.
- Sửa cùng một lỗi 2 lần không được: dừng, hỏi chủ shop.
- Xem, nghiệm thu trang thật `crm.elimaz.com.vn`: mặc định dùng Chrome của chủ shop (Claude in Chrome), chủ shop đã
  đăng nhập sẵn (chủ shop 28/12/2026). Không dùng trình duyệt trong app, không tự nhập mật khẩu; Chrome chưa kết nối
  hay hết đăng nhập thì báo chủ shop.
- CRM mới và web mới (web.elimaz.com.vn) đang là hệ thống thử, chưa chạy thật (chủ shop 29/12/2026):
  - Tự bật, thêm, sửa, xóa cài đặt và dữ liệu, không hỏi từng bước.
  - Chỉ làm với CRM mới và web mới, không tính tới web cũ elimaz.com.vn.
  - Báo cáo không kèm việc "trước khi chạy thật", trừ khi chủ shop hỏi.
  - Chủ shop báo chạy thật thì bỏ mục này; đổi tồn, đơn, tiền lại hỏi trước.
- Gọn nhất đạt yêu cầu (ponytail). Chọn công nghệ so bằng kiến trúc, vận hành, số đo, không vì "quen". Thư viện
  ngoài danh sách ADR-44 (`docs/adr/`): ghi một dòng vào `docs/phu-thuoc.md`.

## Commit, gộp nhánh, đưa lên

- Mỗi nhánh một worktree, luôn bắt đầu từ mã mới nhất (chủ shop 25/12/2026):
  - Mở nhánh mới: `git fetch origin`, rồi tách từ `origin/main`, không từ `main` ở máy: `git worktree add --no-track
    -b <nhánh> .worktrees/<tên> origin/main`.
  - Làm tiếp nhánh đang có (như task màn hình cùng module): ở lại worktree đó, không tách nhánh mới. `git fetch
    origin`, ghép `origin/main` vào nếu `main` đã đổi phần liên quan.
  - Thư mục chính đang ở `main`: `git pull --ff-only`; lệnh báo lỗi thì dừng, hỏi chủ shop.
- Commit: `git add <tệp>` (không `-A`), không `--no-verify`. Commit không chờ test, không chờ review; vùng rủi ro
  qua `reviewer` một lần trước khi mở pull request.
- Một việc một pull request, không xếp chồng nhiều nhánh (chủ shop 24/12/2026). Agent tự commit, push, mở pull
  request và sửa tới khi CI xanh, không hỏi từng bước; báo ngắn: xong gì, chưa kiểm gì, cần chủ shop quyết gì.
- Gộp vào `main` chỉ qua pull request, GitHub chặn khi `pr-xong` hoặc `imager-vips` chưa xanh (chủ shop 25/12/2026):
  - Mở xong thì bật tự gộp, `gh pr merge <số> --auto --merge`. CI xanh là GitHub gộp.
  - Luôn bật Auto-fix cho pull request vừa mở, không hỏi (chủ shop 28/12/2026): `mcp__ccd_pr__set_monitor` với `url`,
    `auto_fix: true`, `address_comments: true`. Chỉ cho pull request do phiên đó mở trong repo CRM.
  - Vùng rủi ro (bảng trên) cũng tự gộp khi CRM còn ở môi trường dev, sau khi `reviewer` ĐẠT. Trước khi CRM chạy
    thật: hỏi chủ shop có đưa vùng này về chủ shop tự gộp không.
- Xóa hay tắt test Go: ghi `Bỏ test: <tệp> — <lý do>` vào thông điệp commit; CI kiểm dòng này.
- Tối đa 2 phiên viết code cùng lúc.
- Hỏi chủ shop trước ở hai chỗ: quyết định về sản phẩm, deploy. Không deploy, vào máy chủ, tạo tài
  khoản khi chưa có OK riêng của chủ shop trong chat.
- Mã sinh (`internal/httpapi/gen/**`, `**/internal/store/**`, `internal/httpapi/routes_gen.go`, `console/src/api/**`)
  không sửa tay: sửa nguồn (`openapi/openapi.yaml`, `queries/**/*.sql`) rồi `make gen`. Migration đã commit không
  sửa: thêm migration mới. Hook chặn cả hai.
- Lệnh ghi vào `docs/RUNBOOK.md`, kể cả đường lui, chạy thật một lần và trích kết quả vào báo cáo.

## Dữ liệu và dịch vụ ngoài

- Không để SĐT, địa chỉ, nội dung tin, token vào log, dấu vết, cảnh báo hay audit; dữ liệu cá nhân dùng kiểu có
  `LogValue()`.
- Dữ liệu khách thật chỉ ở server, không vào testdata hay nhánh `ci/*`, vì repo công khai.
- CRM là hệ thống mới, chạy độc lập với CRM Nhanh (chủ shop 28/12/2026): dữ liệu chạy thật là dữ liệu sạch, nhập mới
  trong CRM. Thiết kế module nào cũng không tính tới đơn, tồn, khách, mã giảm giá đang nằm bên Nhanh. Nhanh chỉ để xem
  cách làm và giao diện.
- CRM không đọc, không gọi Nhanh, trừ ADR-48 (`crm nhanh-snapshot`, `crm nhanh-import-products`,
  `internal/adapters/nhanh`, chỉ đọc); `tests/arch/no_nhanh_test.go` cấm nơi khác.
- Tích hợp dịch vụ ngoài: gọi API thật một lần trước khi thiết kế; tài liệu khác API thật thì theo API thật và báo
  chủ shop.

## Khi bị sửa cùng một lỗi lần thứ hai

Thêm một dòng vào mục "Bẫy đã gặp" của tệp luật vùng đó (`.claude/rules/go-backend.md` cho backend,
`.claude/rules/console.md` cho màn hình): lỗi gì, cách đúng là gì.
