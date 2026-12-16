# Module CTV (affiliate) — báo cáo sáng 16/12/2026

## Đã làm (đêm 16/12, theo chỉ đạo "làm trọn, tự thiết kế, test đủ ca, gộp main sau")

**CRM (nhánh `affiliate-1612`, worktree `apps/crm/.worktrees/affiliate`)**
- Database: schema `affiliate` 14 bảng (CTV, mã, điều khoản, hồ sơ nhận tiền mã hóa, link, lượt bấm, quy tắc có phiên bản, ghi nhận đơn, hoa hồng theo dòng, sổ hai vế database tự kiểm cân, kỳ chi, khoản, đối soát). `ord.orders_v` nối cột `referral_ref`.
- Nghiệp vụ Go `internal/modules/affiliate`: chỉ nghe sự kiện đơn, đọc đơn/khách/COD qua view; một đường xử lý mọi sự kiện đơn (tạo, sửa, giao, hủy, hoàn từng phần, hãng đảo giao) hội tụ về đúng trạng thái; duyệt sau 14 ngày (có điều kiện COD đã về); kỳ chi thử/thật, thuế khấu trừ, duyệt hai người, xuất Excel chuyển khoản + bảng kê thuế, ghi đã trả bằng tay, thu hồi khi khách trả sau khi đã chi; đối soát đêm khóa kỳ chi khi lệch.
- API: 52 đường (38 nhân viên, 14 website). Quyền mới + vai trò mẫu "Quản lý CTV". Kế toán nhận quyền duyệt kỳ chi, xem hồ sơ nhận tiền.
- Màn CRM `/ctv`: Danh sách, Hồ sơ CTV, Quy tắc, Cài đặt, Sổ (+ Cần xem), Kỳ chi, Báo cáo (Sonnet dựng; chưa chụp ảnh, chủ shop xem trên dev).
- Test: tính thuần 20.000 chuỗi ngẫu nhiên; trọn luồng trên PostgreSQL (CT01–CT10, TD10); API nhân viên và website; chạy GitHub Actions.

**Website (nhánh `crm/p2a`, worktree `apps/storefront-aff`)**
- Cờ `AFFILIATE_ENABLED` (mặc định tắt → web y như cũ) + `AFFILIATE_COOKIE_SECRET`.
- `/r/MÃ?to=…` và `?ref=MÃ` → cookie `elz_ref` ký HMAC, ghi lượt bấm về CRM (hàng đợi gửi lại khi CRM ngừng); trang đặt hàng hiện "Được giới thiệu bởi: MÃ" và ô "Mã giới thiệu (nếu có)"; đơn gửi CRM kèm `referralRef`.
- Trang CTV trong tài khoản: đăng ký, tổng quan, link, đơn, thanh toán (hồ sơ nhận tiền che), thống kê.
- Test: typecheck, lint, 910 vitest; e2e affiliate bật/tắt cờ (chromium); e2e checkout/giỏ/tài khoản 30 ca qua. Chưa chạy WebKit (cấu hình webkit dùng cổng 4176 của admin) và bộ promo.

## Chủ shop nghiệm thu thế nào
1. Deploy nhánh `affiliate-1612` lên crm-thu (tôi chưa gộp main, chưa deploy — chờ lệnh). Sau migrate, vào CRM → menu CTV → Cài đặt: soạn + phát hành điều khoản, soạn + duyệt quy tắc mặc định, đổi chế độ Thử.
2. Website: đặt `AFFILIATE_ENABLED=1`, `AFFILIATE_COOKIE_SECRET` (≥16 ký tự), khóa dịch vụ có `web.affiliate.track`, `web.affiliate.portal`.
3. Luồng thử: tài khoản người mua → Tài khoản → Cộng tác viên → đăng ký; CRM xác thực + duyệt → có mã; bấm `/r/MÃ?to=/san-pham/...`; đặt đơn → CRM Sổ hoa hồng thấy dòng Dự kiến; giao xong → Chờ duyệt; sau 14 ngày (hoặc hạ "số ngày chờ") → Được duyệt; Kỳ chi → lập kỳ thử → đóng kỳ thử → kỳ thật (cần xác nhận thuế) → duyệt (người khác) → xuất Excel → ghi đã trả.

## Việc chỉ chủ shop làm được (chưa làm)
- Hỏi kế toán về thuế hoa hồng (10% từ 5 triệu/lần?) rồi bấm "Xác nhận thuế" — chưa xác nhận thì không lập kỳ thật.
- Chốt tỷ lệ hoa hồng thật (gieo mặc định 3%, nhóm CTV 4% ở dạng nháp? → không gieo; chủ shop tạo trên màn Quy tắc).
- Duyệt nội dung điều khoản CTV và giao diện web khách thấy (ô mã giới thiệu, trang CTV).
- Quyết định gộp main / deploy.

## Khác kế hoạch 18/11
Xem `doi-chieu.md` (một migration thay năm; chiến dịch = quy tắc riêng CTV có ngày; một đường sự kiện thay nhiều hàm; kỳ chi đồng bộ, không việc nền; không chat_ref).

## Kết quả kiểm cuối
(điền sau lượt GitHub xanh)
