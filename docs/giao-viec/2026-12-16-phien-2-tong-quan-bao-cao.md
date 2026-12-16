# Giao việc phiên 2 (16/12): Tổng quan, Báo cáo, Khuyến mãi

Nhánh `ui-1612-tong-quan`, worktree `apps/crm/.worktrees/ui-1612-tong-quan` (tách từ `ui-1612`). Chủ shop chốt mockup
`docs/mockups/ux-1612/` ngày 16/12; các dòng "đổi hành vi" trong trang mẫu (`docs/mockups/ux-1612/index.html`) cũng đã
OK. Test chạy trên GitHub (`scripts/agent/ci-task.sh`), không dựng Docker trên máy, không push, không deploy.

Việc (mỗi phần cần máy chủ là một task: new-task.sh, số kế tiếp trong
`docs/superpowers/plans/danh-so-task-toan-cuc.md`, reviewer):

1. **Tổng quan** (`tong-quan`): ô "Việc cần làm ngay" dùng số đang có của menu (tin chưa trả lời, đơn chờ xác nhận, chờ
   đóng gói, đơn kẹt, gọi lại, sinh nhật cần nhắn), bấm mở đúng danh sách; doanh số hôm nay nổi bật + so cùng giờ hôm
   qua + mục tiêu ngày (ô cài đặt mới); biểu đồ theo giờ hôm nay/hôm qua; theo kênh; 3 khối Bán chạy hôm nay, Sắp hết
   đang bán chạy, Khách đáng chú ý. Phần số mới làm ở máy chủ.
2. **Báo cáo bán chạy** (`bao-cao-ban-chay`): cột "Đủ bán … ngày" = tồn ÷ (đã bán ÷ số ngày của kỳ), đỏ dưới 3 ngày,
   vàng dưới 10; 3 ô tóm tắt. Máy chủ trả tồn hiện tại mỗi mẫu.
3. **Báo cáo đơn**: phễu đã có (đơn lên → không hủy → giao xong / hoàn / chưa xong); thêm bước "Đã gửi hãng" khi máy chủ
   có số.
4. **Chiến dịch**: cột "Kết quả" (số đơn, doanh số trong đợt) từ máy chủ; màu đã làm.
5. **Quà sinh nhật**: số "mang về doanh số" của mã đã dùng (phần giao diện gọn do phiên 1 làm; phối hợp qua chủ shop
   nếu chạm cùng tệp).

Đã xong trên `ui-1612` (đừng làm lại): xem `docs/giao-viec/2026-12-16-phien-1-khach-kho.md` mục "Đã xong".

Xong thì báo chủ shop bằng tiếng Việt: đã xong việc nào, CI, việc nào còn lại.
