# Đo cách cài đặt agent cuối M3 (Task 140, M3-49 Step 4)

Ngày đo: 29/11/2026, trên nhánh `task-140` (= `main` sau khi gộp M3 task 91–139 và các task sửa M3 về sau 431, 448,
524, 527, 530, 531, 536; M4–M7 đã gộp song song), theo mục 12 của `docs/quy-trinh-lam-viec.md` và cùng lệnh với
`docs/do-luong/cai-dat-agent-m4.md`. Giải thích từ tiếng Anh (agent, hook, lint, jscpd, mutation, reviewer…): xem đầu
tệp đo M0.

Như M4: máy Mac 16 GB không chạy test nặng (chủ shop 27/11), nên mutation testing chạy trên GitHub Actions bằng bộ chạy
tạm (`docs/mutation.md`, mục "Lần chạy M3") và jscpd, golangci-lint lấy từ cổng tĩnh của `scripts/agent/ci-task.sh`.

## 1. Tóm tắt, so với M4

| Chỉ số | M4 (28/11) | M3 (29/11) | Lệnh |
|---|---|---|---|
| Cỡ mã M3 | — | 46.320 dòng Go (bỏ mã sinh) trong `fulfillment`, `cash`, `adapters/carrier/**`, `tools/fakecarrier`, trong đó 23.691 dòng test | `git ls-files 'internal/modules/fulfillment/*.go' 'internal/modules/cash/*.go' 'internal/adapters/carrier/*.go' 'tools/fakecarrier/*.go' \| grep -v /internal/store/ \| xargs cat \| wc -l` |
| Mã trùng (jscpd) | 0 đoạn mới | 0 đoạn mới (cổng `jscpd` của ci-task) | `make jscpd` (trong ci-task) |
| Điểm mutation vùng cao | thấp nhất 86,05% (sau test thêm) | xem `docs/mutation.md`, mục "Lần chạy M3" | gremlins (bộ chạy tạm trên GitHub Actions) |
| `//nolint` (bỏ mã sinh) | 3.825 (2.037 test) | **4.209** (2.270 test); 378 trong các vùng M3 trên; **0** chỗ không ghi lý do | mục 3 |
| Task M3 có tệp task | 39 | 45 tệp (91–126, 131–139; 127–130 Best/SPX tạm dừng, không có tệp) | `ls docs/tasks/task-{91..139}.md \| wc -l` |
| Kết luận reviewer | 37/39 ĐẠT | 45/45: 44 ĐẠT (nhiều task ĐẠT từng commit; 111 vòng 1 CẦN SỬA rồi ĐẠT), 91 chỉ tài liệu (không cần reviewer) | mục `## Reviewer` của từng tệp |
| Review độc lập cuối mốc | 0 nặng, 2 trung bình, 4 thấp | **1 nặng** (thuộc phần hãng thật tạm dừng), **2 trung bình** (đã sửa), **4 thấp** (2 sửa, 2 ghi lại) | `docs/nghiem-thu/m3.md` |
| Độ dài `CLAUDE.md` | 129 dòng | 129 dòng (giới hạn 200) | `wc -l CLAUDE.md` |

## 2. Mutation testing vùng cao M3

Vùng (kế hoạch M3, "Vùng rủi ro cao"): `fulfillment/internal/{shipstate,create,cancel,correction}`, `fulfillment/apply_*.go`,
`cash/**`, phần M3 của `order` (`shipping.go`, `returns_qty.go`, `partial.go`), `inventory` (`transit_m3.go`, `loss.go`),
`platform/commands/manual.go`. Cách chạy, kết quả từng gói và lý do mỗi đột biến còn sống: `docs/mutation.md`, mục
"Lần chạy M3".

## 3. `//nolint`

Lệnh như M4: `git grep -n "//nolint" -- '*.go' ':!internal/httpapi/gen/**' ':!**/internal/store/**'
':!internal/httpapi/routes_gen.go' | wc -l` → 4.209; chỉ `*_test.go` → 2.270; các vùng M3 → 378. Chỗ không ghi lý do:
`git grep -nE "//nolint:[a-zA-Z0-9,]+ *$" -- '*.go'` → 0.

## 4. Nhận xét

- Review độc lập tìm được 2 chỗ sai giữa hai task mà reviewer theo task không thấy: (1) Task 431 cho đơn nhận "đã giao"
  khi đang yêu cầu hủy nhưng bảng cạnh của máy trạng thái vận đơn (Task 98) không có cạnh đó — mỗi phía đúng kế hoạch
  của mình; (2) luật `duplicate` của bảng kê (Task 123) chỉ xét `carrier_holding = 0`, bỏ sót trường hợp tiền về trước
  tin giao mà Task 123 cũng cho phép ghi tiền. Bài học giống M4: chính sách chung giữa hai task phải đối chiếu khi task
  sau chạm cùng luồng.
- Gremlins chỉ chạy test của **chính gói** bị đột biến; ở M3 việc này nặng hơn M4: `cash/internal/{refunds,lists}` và
  `cash/area_statements*.go` gần như không có test riêng (test nằm ở gói `cash` hay `cash/internal/statement`), nên đột
  biến "không phủ" chứ không bị giết. Gói `cash` gốc chạy quá chậm để đột biến cả gói trong 27 phút mỗi nhóm (5 đột
  biến / 27 phút), nên lượt 2 giới hạn `-run` vào test của đúng tệp.
- Tích hợp hãng thật tạm dừng từ 21/11 (CS-21/11-1): mọi phần hãng thật của mốc (nối adapter, môi trường thử, tệp đối
  soát thật) để lại; đường nhập tay và hãng giả đã đủ để chạy nội bộ.
