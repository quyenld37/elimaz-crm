// Hướng dẫn sử dụng của màn Quà sinh nhật (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const BIRTHDAY_GUIDE: GuideContent = {
  screen: "Quà sinh nhật",
  tasks: [
    {
      label: "Nhắn tay",
      steps: [
        "Tab **Cần nhắn** là mã chưa gửi tự động được cho khách.",
        "Bấm **Chép tin**, rồi **Mở Zalo ↗** và dán tin vào cuộc trò chuyện.",
        "Gửi xong bấm **Đã nhắn**.",
      ],
    },
    {
      label: "Đổi cài đặt",
      steps: [
        "Mở tab **Cài đặt quà**.",
        "Sửa mức giảm, đơn tối thiểu, gửi trước bao nhiêu ngày, dùng trong bao lâu.",
        "Bấm **Lưu cài đặt**. Muốn tạo mã ngay thì bấm **Tạo mã ngay**.",
      ],
      tip: "Cài đặt mới chỉ áp cho mã tạo từ lần chạy sau; tắt quà thì mã đã tạo vẫn dùng được.",
    },
  ],
  note: "Cần quyền “Quản lý quà sinh nhật”. CRM tự chạy theo lịch, giờ chạy gần nhất hiện ở đầu màn.",
};
