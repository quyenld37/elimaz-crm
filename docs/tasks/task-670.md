# Task 670 — Zalo: xác thực tên miền trên ingest

Kế hoạch: giao việc `../../docs/giao-viec-zalo-oa-0412.md` (chủ shop OK 04/12: "Làm luôn"), mục "Các task" số 3. Loại việc (quy trình mục 3): A

Zalo đòi xác thực tiền tố URL `https://hooks-thu.13-140-64-56.sslip.io/` trước khi nhận Callback Url và webhook. Ingest
phục vụ `GET /zalo_verifier<MÃ>.html`, mã lấy từ biến `ZALO_SITE_VERIFICATION`; không đặt biến thì không có đường nào.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): thêm mới `config.Config.Zalo`, `config.ZaloConfig` (0 chỗ dùng
  cũ), `zalo.RegisterSiteVerification` (gói mới `internal/adapters/zalo`). Không đổi ký hiệu cũ nào.
- Gói phụ thuộc ngược (go list): `internal/platform/config` được 109 tệp nhập; chỉ thêm trường, không đổi hành vi cũ.
  `internal/adapters/zalo` chỉ `cmd/crm` nhập.
- Operation OpenAPI bị chạm, oasdiff: không có (đường của ingest, không thuộc hợp đồng api).
- Chỗ dùng trên màn hình: không có.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `internal/platform/config` (mới `TestLoad_ZaloSiteVerification`, `TestLoad_ZaloSiteVerificationInvalid`),
  `internal/adapters/zalo` (mới `TestRegisterSiteVerification`, `TestRegisterSiteVerification_Empty`), build `cmd/crm`,
  test kiến trúc (luật (n) cho gói adapter mới).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: không có gì phục vụ tệp tĩnh trên ingest; callback xóa
  dữ liệu của Meta (`cmd/crm/datadeletion.go`) là mẫu đăng ký thêm đường vào mux của ingest.
- Dùng lại / viết mới vì: dùng `http.ServeMux` có sẵn và `reader.optional` của config; viết mới một hàm 10 dòng trong
  gói adapter Zalo (gói này sẽ chứa adapter của Task 671), vì việc này riêng của Zalo.

## Soát thiết kế

- 5.1–5.7, 5.9, 5.10: không áp dụng: không có dữ liệu, bảng, transaction, đường ghi; chỉ một trang tĩnh.
- 5.8: module nghiệp vụ không chạm; `net/http` chỉ ở adapter và `cmd/crm`.
- 5.11: không thêm thư viện (chỉ `html`, `net/http`, `regexp` của thư viện chuẩn).
- 5.12: nối trong `cmd/crm` như callback xóa dữ liệu.
- 6.12 (dữ liệu cá nhân): mã xác thực không phải bí mật (Zalo cho đặt công khai trong thẻ meta); log cấu hình chỉ in
  có/không (`zalo_site_verification_set`).
- An toàn đường dẫn: mã nằm trong pattern của mux, config chỉ nhận `[A-Za-z0-9_-]{8,128}` (không `/`, `.`, khoảng trắng,
  không ký tự đặc biệt của pattern ServeMux); thân trang vẫn `html.EscapeString`.
- 6.1–6.11, 6.13: không áp dụng: không database, hàng đợi, tiền, quyền (trang công khai như mọi đường /hooks).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ingest đọc `ZALO_SITE_VERIFICATION`; vắng → rỗng; worker không đọc | `TestLoad_ZaloSiteVerification` | `go test ./internal/platform/config/` | `ok elimaz.com.vn/crm/internal/platform/config 0.906s` |
| Mã sai dạng (ngắn, dấu cách, `../`, `/`, `.`) → không khởi động, lỗi nêu tên biến | `TestLoad_ZaloSiteVerificationInvalid` | như trên | như trên |
| `GET /zalo_verifier<mã>.html` → 200 `text/html`, có thẻ meta đúng mã; mã khác, thiếu `.html`, POST → không 200 | `TestRegisterSiteVerification` | `go test ./internal/adapters/zalo/` | `ok elimaz.com.vn/crm/internal/adapters/zalo 0.532s` |
| Mã rỗng → không đăng ký đường | `TestRegisterSiteVerification_Empty` | như trên | như trên |
| Test đỏ trước khi viết mã | cả bốn | như trên, trước khi có `zalo.go`/`verify.go` | `cfg.Zalo undefined`, `[build failed]` |
| Cổng kiểm của task | — | `scripts/agent/ci-task.sh` | Lần 2 (sau khi sửa lint noctx, sinh lại danh mục): `CI-TASK XANH (từ xa trên blacksmith, so với điểm tách nhánh 19a6b027…)`, run 47354467599, test (1), (2) success. Lần 1 đỏ ở cổng tĩnh (lint `httptest.NewRequest`, catalog-check), test xanh |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Đánh số: giao việc liệt kê xác thực tên miền là task 3; làm trước (Task 670) để đưa lên crm-thu sớm, Zalo xác thực
  được ngay. Adapter là Task 671, kết nối OAuth là Task 672, mockup màn hình là Task 673.

## Việc phát hiện thêm

- `docker/compose.prod.yml` liệt kê từng biến của `crm-ingest`, chưa có `ZALO_*` (cũng chưa có `META_*`); khi đưa Zalo lên
  production cần thêm biến và cho đường `/zalo_verifier….html` qua tunnel (hiện chỉ `/hooks/*`, `/health`). crm-thu đã
  kiểm: gateway chuyển mọi đường của host hooks-thu sang ingest, không basic auth.

## Reviewer

## Kết luận: ĐẠT (agent reviewer, 04/12, review `git diff --cached` của 9 tệp)

Không có phát hiện phải sửa. Đối chiếu Ảnh hưởng với mã thật: khớp; không ký hiệu cũ nào đổi chữ ký. Bảng bằng chứng: bốn test (`TestLoad_ZaloSiteVerification`, `TestLoad_ZaloSiteVerificationInvalid`, `TestRegisterSiteVerification`, `TestRegisterSiteVerification_Empty`) kiểm đúng điều tiêu chí nêu. Mã chỉ nhận `[A-Za-z0-9_-]{8,128}` nên không có lỗ đường dẫn. Cổng kiểm: ci-task xanh (blacksmith run 47354467599).
