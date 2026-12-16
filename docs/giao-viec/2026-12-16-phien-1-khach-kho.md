# Giao việc phiên 1 (16/12): Khách và Kho

Nhánh `ui-1612-khach-kho`, worktree `apps/crm/.worktrees/ui-1612-khach-kho` (tách từ `ui-1612`). Chủ shop chốt mockup
`docs/mockups/ux-1612/` ngày 16/12; các dòng "đổi hành vi" trong trang mẫu (artifact
https://claude.ai/artifact/U4eqPb7SzAxU7HYXC69RLx, bản HTML ở `docs/mockups/ux-1612/index.html`) cũng đã OK.
Test chạy trên GitHub (`scripts/agent/ci-task.sh`), không dựng Docker trên máy, không push, không deploy.

Việc, theo thứ tự (mỗi việc commit riêng):

1. **Task 694** (đã viết, test thuần chạy đạt, CI xanh): `docs/tasks/task-694.md` và
   `internal/modules/promotion/evaluate_property_test.go` đã chép vào worktree này, chưa commit. Đặt task đang chạy
   (`scripts/agent/new-task.sh 694 "Test thuộc tính tiền giảm của mã (promotion.Evaluate)"`, tệp task đã có thì giữ),
   stage, chạy agent `reviewer`, chép kết luận vào mục Reviewer, commit, `finish-task.sh`.
2. **Màn chỉ đổi giao diện** (không cần máy chủ): Quà sinh nhật (`qua-sinh-nhat`), Phiếu kho (4 ô loại phiếu, tab trạng
   thái có số, `kho-phieu`), Kiểm kho (3 bước + ô bắt đầu, `kho-kiem`; phần "Các lần kiểm gần đây" làm ở việc 3).
   Theo quy trình `docs/quy-trinh-giao-dien.md`: check-ui trước/sau, impeccable.
3. **Phần cần máy chủ của Kho**: API danh sách các lần kiểm kho (ngày, kho, số mã đã đếm, chênh lệch, người kiểm) cho
   màn Kiểm kho; tổng số cái, giá trị, người tạo mỗi phiếu cho danh sách Phiếu kho. Mỗi phần một task (new-task.sh, số
   kế tiếp trong `docs/superpowers/plans/danh-so-task-toan-cuc.md`), reviewer.
4. **Phần A của `docs/yeu-cau/2026-12-16-cham-soc-khach-huong-dan.md`** (nhóm khách cấu hình được): nhãn có quy tắc
   (`CustomerTagRule`) hiện thành tab nhóm trên màn Khách cạnh 5 nhóm dựng sẵn, có số khách (`countCustomers` đã trả số
   theo nhãn); danh sách nhãn trả thêm cờ có quy tắc; nút "Cài đặt nhóm" dễ thấy (hộp `SegmentSettingsDialog`,
   `TagRuleEditor` đã có).

Đã xong trên `ui-1612` (đừng làm lại): sửa ô chọn, menu ⋯, phân trang, nút icon cột thao tác, modal mã giảm giá, chữ
gợi ý, Hướng dẫn sử dụng 12 màn, màu Chiến dịch, Tồn kho (ô lọc, cột), Báo cáo đơn (phễu, màu).

Xong thì báo chủ shop bằng tiếng Việt: đã xong việc nào, CI, việc nào còn lại.
