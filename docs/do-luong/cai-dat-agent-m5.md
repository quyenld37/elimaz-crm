# Đo cách cài đặt agent cuối M5 (Task 221, M5-38)

Ngày đo: 29/11/2026, trên nhánh `task-221` (= `main` a719edf4 sau khi gộp M5 task 183–209, 218–220, 450–462, 467, 468,
kèm phần M6, M7 đã gộp song song), theo mục 12 của `docs/quy-trinh-lam-viec.md` và cùng lệnh với
`docs/do-luong/cai-dat-agent-m4.md`. Ô "—" là chưa đo. Giải thích từ tiếng Anh (agent, hook, lint, jscpd, mutation,
reviewer…): xem đầu tệp đo M0.

Phần website của M5 (Task 210–217, 222, 463–466) nằm ở repo website (nhánh `crm/m5`, `crm/remove-nhanh`), không đo ở
đây.

## 1. Tóm tắt, so với M4

| Chỉ số | M4 (28/11) | M5 (29/11) | Lệnh |
|---|---|---|---|
| Cỡ mã M5 | 42.810 dòng Go (M4) | 42.808 dòng Go (bỏ mã sinh) trong 182 tệp có tên `flash*`, `web*`, `servicekey*`, `admission*`, `birthday*`, module `content`, lệnh `verify-flash`, `import-website-data`, `seed-web-fixture`; trong đó 24.046 dòng test | `git ls-files 'internal/**/*.go' 'cmd/**/*.go' \| grep -E 'flash\|/web\|servicekey\|admission\|birthday\|modules/content/\|verify_flash\|import_website\|seed_web' \| xargs wc -l` |
| Mã trùng (jscpd) | 0 đoạn mới | 0 đoạn mới (cổng `jscpd` của ci-task Task 221 xanh với mốc nền của repo) | `make jscpd` (trong ci-task) |
| Điểm mutation vùng cao | thấp nhất 86,05% (sau test thêm) | mục 2 | gremlins (mục 2) |
| `//nolint` (bỏ mã sinh) | 3.825 (2.037 test) | **4.150** (2.234 test); **0** chỗ không ghi lý do | mục 3 |
| Task M5 có tệp task | 39 tệp (M4) | 45 tệp phía CRM (183–209, 218–220, 450–462, 467, 468) | `ls docs/tasks/task-*.md` |
| Kết luận reviewer | 37/39 ĐẠT | 45/45 ĐẠT (mỗi commit có mã); 17 tệp có ít nhất một vòng **CẦN SỬA** trước khi ĐẠT (183, 186, 189, 191, 193, 196, 200, 202, 205, 208, 218, 220, 450, 451, 452, 459, 460) | mục `## Reviewer` của từng tệp; `grep -c 'CẦN SỬA'` |
| Review độc lập cuối mốc | 0 nặng, 2 trung bình, 4 thấp | `docs/nghiem-thu/m5.md`, mục "Review độc lập" | — |
| Độ dài `CLAUDE.md` | 129 dòng | **129 dòng** (giới hạn 200) | `wc -l CLAUDE.md` |
| Số lần hook Stop chặn mỗi task | — | — (hook không ghi sổ đếm; chưa đo) | — |

## 2. Mutation testing vùng cao M5

Vùng (kế hoạch M5, "Vùng rủi ro cao của M5"): `internal/modules/order/{flashbuy,flashrelease,flashcomplete,web*}.go`,
`internal/modules/promotion/{flash*,webbatches,webcampaign*,birthday_run}.go`, `internal/modules/inventory/flash*.go`,
`internal/modules/identity/servicekeys.go`, `internal/httpapi/{servicekey,admission}.go`. Cách chạy, kết quả từng nhóm và
lý do mỗi đột biến còn sống: `docs/mutation.md`, mục "Lần chạy M5".

## 3. `//nolint`

Lệnh như M4: `git grep -n "//nolint" -- '*.go' ':!internal/httpapi/gen/**' ':!**/internal/store/**'
':!internal/httpapi/routes_gen.go' | wc -l` → 4.150; chỉ `*_test.go` → 2.234. Chỗ không ghi lý do:
`git grep -nE "//nolint:[a-zA-Z0-9,]+ *$" -- '*.go' ':!internal/httpapi/gen/**' ':!**/internal/store/**'` → 0. Số tăng
theo cỡ mã (M5, M6, M7 cùng gộp từ 21/11).

## 4. Nhận xét

- Khoảng 38% tệp task M5 (17/45) có một vòng CẦN SỬA; phần lớn là màn hình (bản nháp gửi `version` cũ, kiểm "đang lưu"
  luôn đúng — Task 208, 460) và test không chứng minh điều nó nói (Task 218: lỗi xảy ra trước câu ghi đầu tiên nên
  "lùi trọn" không được kiểm). Cả hai loại đã có dòng trong "Bẫy đã gặp" của `CLAUDE.md` (màn hình đang lưu; test không
  lấy ca "chưa làm"), nên không thêm dòng mới.
- Đo tải thật làm lộ một mâu thuẫn giữa hai quyết định của kế hoạch (QĐ23: 1.200 yêu cầu/phút mỗi khóa, so với 1.000 lượt
  bấm/giây của flash sale) mà reviewer theo task không thấy (Task 219). Bài học: số giới hạn của kế hoạch phải được bài
  thử tải đọc lại trước khi chốt; đề xuất sửa spec dòng 11 (`docs/m5/de-xuat-sua-spec.md`).
- Máy Mac không chạy test nặng: mutation chạy trên GitHub Actions bằng bộ chạy tạm như M4, thêm bộ lọc `-run` qua
  `GOFLAGS` để mỗi đột biến chỉ chạy test của tệp bị đột biến (gói `order` chạy cả gói mất 3–7 phút, không chạy nổi
  mỗi đột biến một lần).
