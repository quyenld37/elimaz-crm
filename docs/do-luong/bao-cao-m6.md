# Đo hiệu năng báo cáo M6 — dữ liệu gấp 10 lần, kế hoạch chạy, dưới 2 giây (kế hoạch M6 Task 243, M6-20)

Bộ đo: `internal/modules/reporting/reports_perf_test.go` (nhãn `perf`, `make perf-reports`), `loadtest/k6/reports.js` +
`loadtest/reports_run.sh` (`make perf-reports-load`). Cách chạy, ngưỡng: `loadtest/README.md`, mục "Bộ thử tải báo cáo M6".
Mỗi lần chạy thêm một mục, không xóa mục cũ.

> **Số đo tạm, chưa phải quy mô đủ.** Mọi số dưới đây đo trên máy dev (Apple M5, 10 lõi, 16 GB, PostgreSQL 18 của compose
> dev dùng chung, máy không rảnh hoàn toàn) ở **30% và 10% quy mô** của kế hoạch (`REPORT_PERF_SCALE`). Quy mô đủ (730.000
> đơn, 18 triệu dòng chụp tồn) cần máy riêng: chạy ở bể từ xa bằng `CRM_CI_LOADTEST=reports` (mục "Quy mô đủ" cuối tệp).
> Chủ shop 26/11: máy Mac không chạy tải nặng. **Đo lại trên server thử trước chạy thật.**

## Dữ liệu dựng

`reportseed.Bulk` (hạt cố định) dựng đơn theo từng 30 ngày; `reportseed.BulkStock` dựng tồn. Ở 30% (`scale=0.3`):

| Bảng | Số dòng | Ghi chú |
|---|---|---|
| `ord.orders` | 219.009 | 600 đơn/ngày × 365 ngày (+9 đơn của kịch bản chín đơn); tenant thứ hai cùng cỡ để RLS có việc lọc |
| `ord.order_status_history` | 547.827 | `Bulk` sinh 2,5 dòng lịch sử mỗi đơn (kế hoạch ước 5) |
| `ord.order_items` | 219.009 | một dòng hàng mỗi đơn (kế hoạch ước 1,5) |
| `fulfillment.shipments` | 137.029 | chỉ đơn đã gửi hãng |
| `catalog.variants` | 15.043 | |
| `inventory.stock_ledger` | 600.000 | 40 dòng mỗi biến thể |
| `reporting.stock_snapshot_days` / `stock_daily_snapshots` | 364 / 5.460.000 | một dòng chụp mỗi biến thể mỗi ngày |

Hai chỗ `Bulk` ít hơn ước của kế hoạch (lịch sử, dòng hàng, vận đơn): ghi để đọc số đo đúng; báo cáo đơn đọc `order_status_history`
và `orders`, nên số dòng lịch sử thật ở quy mô đủ sẽ cao hơn số ở đây. Số dư chụp là số sổ cộng dồn, không cần khớp ledger
(đo tốc độ, không đo đúng/sai). Tỷ lệ trạng thái của `Bulk` không như thật: 1/8 số đơn nằm mãi ở `new` (27.217 đơn chờ xác
nhận ở 30%), nên ô "chờ xác nhận" đọc nhiều hơn thật nhiều.

## Ngưỡng (1): p95 của 20 lần, kỳ 31 ngày (29/10–28/11/2026), 30% quy mô

Đo qua `reporting.Interactive.Run` (đường thật của api: `TxReport`, không chạy song song trong database, work_mem 32 MB, hạn 30 s).

| Báo cáo | Trước khi sửa | Sau khi sửa (cuối) | Ngưỡng |
|---|---|---|---|
| Tổng quan | 1.110–1.198 ms | **778 ms** | < 2 s |
| Hãng | 217–678 ms | 394 ms | |
| Xuất nhập tồn | 163–448 ms | 115 ms | |
| Đơn, 16 tổ hợp (2 cơ sở × 8 chiều) | 77–413 ms | 39–142 ms (lớn nhất: hãng/placed 142, hãng/completed 127) | |
| Bán chạy SKU / mẫu | 328 / 282 ms | 159 / 91 ms | |
| Tồn hôm nay / một ngày đã qua | 49 / 50 ms | 80 / 34 ms | |

Hai cột "trước" và "sau" là hai lượt chạy cùng dữ liệu cùng hạt trên máy không rảnh hoàn toàn: chênh lệch nhỏ (±50%) của các
báo cáo không bị sửa là nhiễu máy, chỉ chênh của tổng quan có nguyên nhân (mục sau). Ở 10% quy mô mọi báo cáo dưới 140 ms.
**Tổng quan là báo cáo nặng nhất**: 778 ms ở 30%; thời gian tăng gần tuyến tính theo số đơn trong kỳ, nên ở quy mô đủ ước
2–2,6 s, tức **có thể vượt 2 s** — kết luận chỉ có khi đo quy mô đủ.

## Ngưỡng (2): kế hoạch, không Seq Scan bảng lớn

Mọi câu của sáu báo cáo bán hàng, tổng quan, tồn, xuất nhập tồn (53 câu: phạm vi all và một Page; tổng quan 2 câu; đơn 8 chiều
× 2 cơ sở; danh sách chi tiết; bán chạy 4; hãng; tồn hôm nay, tồn ngày đã qua; xuất nhập tồn) chạy `EXPLAIN (ANALYZE)`:
**không câu nào Seq Scan** `orders`, `order_status_history`, `order_items`, `shipments`, `stock_ledger`,
`stock_daily_snapshots` (`testkit.SeqScanTables`; Seq Scan bảng nhỏ như `sellers` là kế hoạch đúng, không đếm).

**Kế hoạch chạy rút gọn** của "tổng quan: ô số" (phạm vi all, 30%, lần EXPLAIN có bốn tiến trình song song; lượt đo thật dùng
`TxReport` không song song): `Append` của các nhánh; mỗi nhánh đặt theo cùng một dạng: `Bitmap Index Scan on
order_status_history_report` (~30.000 dòng lịch sử trong kỳ, 2–120 ms) → `Nested Loop` vào `Index Scan using orders_pkey`
(18.523 lần tra, 0,004–0,008 ms mỗi lần) → `Sort` + `Unique` (DISTINCT ON một đơn một dòng) → `GroupAggregate` theo kênh. Mỗi
nhánh 60–75 ms (nhánh đầu 207 ms vì đọc đĩa lần đầu). Nhánh chờ xác nhận (đơn đang `new`) đọc `Bitmap Heap Scan` của
`orders_status_created` 27.217 dòng rồi sắp xếp: 304 ms trước khi sửa (xem "Sửa").

## Sửa trong task (Step 2)

1. **Xuất danh sách chi tiết (BC04, `order_drilldown`) bình phương theo số dòng.** `drilldownRows` đi từng trang 200 dòng bằng
   con trỏ; mỗi trang chạy lại cả câu `orderSet` của kỳ (`count(*) OVER ()` trên cả tập). Ở 10% quy mô (73.000 đơn một
   năm) lần chạy nền không xong trong hạn 74 s (75 s, vẫn chưa ra tệp); 200.000 dòng ở quy mô đủ là 1.000 lượt như vậy. Sửa:
   xuất dùng **một câu duy nhất** đọc dần (`streamDrill`, `LIMIT` lớn, không giữ cả tập trong bộ nhớ), cùng thứ tự và cùng tập
   như đi hết các trang (test `TestExport_DrilldownBeyondOnePage`: 450 đơn, so từng mã với `Drilldown` từng trang). Kết quả:
   73.000 dòng **0,74 s** (10%); 200.000 dòng (cắt đúng 200.000, `truncated`) **8,9–11,1 s** (30%).
2. **Tổng quan quét cùng một tập đơn lên ba lần** (Placed, Active, Cancelled chỉ khác điều kiện trạng thái hiện tại).
   Sửa: một nhánh chung (`placedTrioBranch`) quét tập một lần, nhóm theo kênh với `FILTER`, tách thành ba hàng. Tổng quan
   1.110–1.198 → 778 ms (30%). Test: `TestDashboard_NineOrders` (mọi ô bằng orderSet và bằng câu đếm độc lập), `TestOrderSet_*`.
3. **Tập "hiện tại" (chờ xác nhận, chờ gửi, yêu cầu hủy) không còn `DISTINCT ON`**: các tập này không nối bảng sự kiện nên mỗi
   đơn đã một dòng; bỏ sắp xếp cả tập.

Không thêm bảng tổng hợp (ADR-20), không thêm chỉ mục: mọi câu đã đi bằng chỉ mục (`order_status_history_report`,
`orders_pkey`, `orders_status_created`, chỉ mục bản chụp).

## Ngưỡng (3): kỳ 366 ngày, 30% quy mô (ghi giờ, không ngưỡng)

Tổng quan 6,5 s (trước 6,6–8,2 s); đơn 0,4–2,1 s (lớn nhất: hãng/placed 2,1 s); bán chạy SKU 2,5 s, mẫu 1,7 s; hãng 0,5 s;
xuất nhập tồn 1,0 s. Mọi báo cáo ra kết quả dưới hạn 30 s tại chỗ ở 30% quy mô; ở quy mô đủ ước tổng quan 20–25 s, gần hạn
30 s: quá hạn thì `Interactive.Run` trả `BackgroundError{timeout}` (màn hình tạo lần chạy nền), test kiểm nhánh này.

## Ngưỡng (4), (5): xuất 200.000 dòng, chụp tồn một ngày

| Phép đo | Quy mô | Kết quả | Ngưỡng |
|---|---|---|---|
| Xuất `order_drilldown`, kỳ 366 ngày | 30%: 200.000 dòng, 10,1 MB, cắt đúng 200.000 | 8,9–11,1 s; bộ nhớ (HeapInuse đỉnh − trước) tăng 57–63 MB | < 60 s; < 100 MB |
| Xuất `order_drilldown`, kỳ 366 ngày | 10%: 72.919 dòng, 3,6 MB | 0,74 s; tăng 62 MB | |
| Xuất, **trước khi sửa** | 10% | > 75 s, không ra tệp | |
| Chụp tồn một ngày | 30%: 15.000 biến thể | 165–250 ms | < 10 s |
| Chụp tồn một ngày | 10%: 5.000 biến thể | 33 ms | |

Chụp tồn chỉ đọc một ngày sổ nên tăng theo số biến thể và số dòng sổ, không theo số ngày chụp; 50.000 biến thể ước dưới 1 s.
Bộ nhớ tăng ~60 MB ở cả 73.000 và 200.000 dòng: không tăng theo số dòng (tệp ghi vào đĩa dần, `streamDrill` không giữ tập).

## Giai đoạn A, B (BC05, `reports.js`) — 29/11, Task 244

Bể GitHub Actions `ubuntu-24.04` (4 nhân, 16 GB), PostgreSQL 18 của compose dev, api, worker, ingest, k6 chung một máy;
`seedperf` 730.000 đơn rải 12 tháng **kèm lịch sử trạng thái** (`-status-history`, Task 244), 100.000 khách. Bài 180 s
(A: 5 đơn/giây) + 180 s (B: cùng tải + 4 người xem báo cáo kỳ 366 ngày mỗi 5 giây).

| Lượt | Run | p95 tạo đơn A / B | B/A | Phiên `crm-report` lớn nhất | Báo cáo: tại chỗ / chạy nền / lỗi | Ghi chú |
|---|---|---|---|---|---|---|
| Dữ liệu thiếu lịch sử (trước sửa) | 46190413416 | 12,5 / 12,5 ms | 1,0 | 0 | 144 / 0 / 0 (p95 15,8 ms) | **không hợp lệ**: báo cáo đọc tập rỗng |
| Mặc định 2 + 2 chỗ | 46191773337 | 13,2 / 40,0 ms | **3,0** | 4 | 78 / 62 / 0 (p95 10,2 s); 62 lần chạy nền xong | B < 400 ms đạt; B/A không đạt |
| Thử 1 + 1 chỗ (bản tạm) | 46192752540 | 12,6 / 17,3 ms | 1,38 | 2 | 40 / 79 / 0 (p95 7,5 s); 2 lần chạy nền chưa xong khi hết bài | không đạt cả hai |

Phiên báo cáo lấy mẫu mỗi giây (`pg_stat_activity`, `application_name = 'crm-report'`): lượt mặc định 185 giây 0 phiên,
23 giây 1, 49 giây 2, 66 giây 3, 45 giây 4. CPU PostgreSQL không đo riêng (máy dùng chung với k6). Quyết định giữ mặc
định: `docs/tasks/task-244.md` QĐ-244-8; đo lại trên server thử.

## Quy mô đủ (29/11, Task 244)

Run 46192709095 (`CRM_CI_LOADTEST=reports`, `ubuntu-24.04` 4 nhân, PostgreSQL 18 compose dev). Dữ liệu: 730.009 đơn,
1.825.149 dòng lịch sử, 730.009 dòng hàng, 456.106 vận đơn, 50.043 biến thể, 2.000.000 dòng sổ, 364 ngày chụp,
18.200.000 dòng chụp; dựng 26 phút 25 giây. (Lượt trước đỏ ở bước dựng: `BulkStock` quá hạn giờ, sửa ở Task 244.)

| Phép đo | Kết quả | Ngưỡng |
|---|---|---|
| p95 31 ngày: **tổng quan** | **3.817 ms** | < 2 s — vượt |
| p95 31 ngày: đơn 16 tổ hợp | 348–942 ms (lớn nhất placed/status) | < 2 s |
| p95 31 ngày: hãng / xuất nhập tồn / bán chạy SKU / mẫu | 309 / 183 / 730 / 632 ms | |
| p95: tồn hôm nay / ngày đã qua | 87 / 66 ms | |
| Kế hoạch: 53 câu | 0 Seq Scan bảng lớn | 0 |
| Kỳ 366 ngày: tổng quan; đơn; bán chạy; hãng; xuất nhập tồn | 20,2 s; 4,4–7,6 s; 7,6–8,5 s; 1,8 s; 1,8 s | dưới 30 s (quá thì chạy nền) |
| Xuất `order_drilldown` 366 ngày | 200.000 dòng (cắt), 10,05 MB, 16,4 s, bộ nhớ tăng 68 MB | < 60 s, < 100 MB |
| Chụp tồn một ngày | 656 ms (50.000 dòng) | < 10 s |
| Xuất danh sách khách (Task 238) | 50.000 hồ sơ (máy dev, 29/11): 50.001 dòng, 2,6 MB, **0,49 s**, bộ nhớ tăng 59 MB; 200.000 hồ sơ **chưa đo** (dựng dữ liệu đo ≥ 100.000 khách bằng SQL không xong, Việc phát hiện thêm của Task 244) | < 60 s, < 100 MB |

Tổng quan vượt 2 s: xử lý theo ADR-20 "Xem lại khi" ở `docs/nghiem-thu/m6.md`, QĐ-244-9 (không thêm bảng tổng hợp ở M6,
mặc định màn là "Hôm nay", đo lại trên server thử, phương án khi số đơn thật gấp ~5 lần hôm nay). Lệnh: `CRM_CI_RUNNER=github CRM_CI_STATIC=false CRM_CI_LOADTEST=reports scripts/ci/remote-test.sh <commit>
<base> <tệp gói rỗng>`; `reports:0.5` chạy nửa quy mô. Nếu tổng quan vẫn vượt 2 s sau khi sửa câu, **không** thêm bảng tổng
hợp: dừng và báo chủ shop theo mục "Xem lại khi" của ADR-20.
