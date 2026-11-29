# Đo cách cài đặt agent cuối M6 (Task 244, M6-21 Step 7)

Ngày đo: 29/11/2026, trên nhánh `task-244` (= `main` sau khi gộp M6 task 223–243, kèm phần M3, M5, M7 gộp song song),
theo mục 12 của `docs/quy-trinh-lam-viec.md` và cùng cách đếm với `docs/do-luong/cai-dat-agent-m4.md`. Giải thích từ
tiếng Anh (agent, hook, reviewer, mutation…): xem đầu tệp đo M0.

## 1. Tóm tắt

| Chỉ số | M4 (28/11) | M6 (29/11) | Cách đếm |
|---|---|---|---|
| Cỡ mã M6 | — | 25.532 dòng (Go của `reporting`, `xlsx`, màn `console/src/screens/reports`; bỏ mã sinh), trong đó 12.405 dòng test | `git ls-files … \| xargs wc -l` |
| Task M6 có tệp task | 39 | 21 (223–243) + 244 | `ls docs/tasks/task-2{2,3,4}?.md` |
| Kết luận reviewer theo task | 37/39 ĐẠT | **21/21 ĐẠT**; 17 ĐẠT ngay lượt 1, 4 cần lượt 2 (223, 224, 233, 239) | mục `## Reviewer` của từng tệp |
| Phát hiện của reviewer theo task phải sửa (đúng) | — | **10**: 223 (2: khóa tệp xuất thiếu mã lần chạy…), 224 (5: số mockup lệch kịch bản chín đơn, màn một Page…), 233 (1: việc chụp tồn hết hạn sau 15 phút trước khi tới `dead`), 239 (2: thông báo xuất ghi nhãn kỳ đang chọn thay vì kỳ lúc bấm…) | như trên |
| Phát hiện reviewer sai hay chỉ phong cách | — | 0 được ghi là sai; phong cách không ghi (luật: bỏ qua phong cách) | như trên |
| Review độc lập cuối mốc | 0 nặng, 2 trung bình, 4 thấp | **0 nặng, 1 trung bình (đã sửa), 4 thấp (2 sửa, 2 ghi lại)** | `docs/nghiem-thu/m6.md` |
| Mutation vùng cao | thấp nhất 86,05% | `reporting` 100% mọi phần đã chạy; `xlsx` 83,50% → 91,42% sau test thêm | `docs/mutation.md`, "Lần chạy M6" |
| Lần hook Stop chặn | — | **không đo được**: hook không ghi sổ số lần chặn; tệp task không chép | — |
| Lần chủ shop phải sửa | — | **0** (M6 chạy dưới giao việc "tự chốt" 27/11 và /goal 28/11; mọi chỗ cần chủ shop là quyết định thay ghi trong tệp task) | tệp task 223–244 |
| Độ dài `CLAUDE.md` | 129 dòng | 129 dòng (không thêm "Bẫy đã gặp": không lỗi nào lặp lần hai ở M6) | `wc -l CLAUDE.md` |

## 2. Nhận xét

- Reviewer theo task bắt đúng lỗi trong phạm vi task (khóa tệp, hạn việc, nhãn kỳ), nhưng không bắt được lỗi **giữa hai
  task**: quyền `report.exports.manage` (Task 225) và phạm vi Page (Task 227) gặp nhau ở `canSeeRun` (Task 235) — chỉ
  review độc lập cuối mốc thấy. Giống M4 (chính sách chung giữa hai task). Đề xuất: task dùng hai quyền của hai task khác
  thì mục Soát thiết kế phải ghi "kết hợp quyền × phạm vi".
- Bài tải BC05 của Task 243 "đạt" ở lượt đầu chỉ vì dữ liệu đo thiếu lịch sử trạng thái (báo cáo chạy 15 ms trên tập
  rỗng). Một số đo đạt quá đẹp (0 phiên báo cáo, p95 báo cáo vài ms trên 730.000 đơn) là dấu hiệu dữ liệu đo sai, không
  phải hệ thống nhanh. Đề xuất cho các bài đo sau: bảng chấm ghi thêm "số dòng báo cáo đọc được" để thấy tập rỗng.
- Mutation của `reporting` tốn: mỗi đột biến chạy lại ~1 phút 45 giây test của gói (database thật), nên một nhóm 27 phút
  chỉ chạy được khoảng 30–45 đột biến; phải chia nhóm theo tệp và loại đột biến.
