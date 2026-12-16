// Hướng dẫn sử dụng của màn Nhận hàng hoàn (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const RETURNS_GUIDE: GuideContent = {
  screen: "Nhận hàng hoàn",
  tasks: [
    {
      label: "Nhận một gói hoàn",
      steps: [
        "Quét hoặc gõ mã vận đơn, bấm **Mở phiếu** (hoặc chọn trong “Phiếu hoàn chờ nhận”).",
        "Mỗi món điền số **Tốt**, **Hỏng**, **Thiếu**; mọi món đều tốt thì bấm **Tất cả tốt**.",
        "Đọc dòng “nhận xong thì…”, rồi bấm **Nhận vào kho**.",
      ],
      tip: "Món Tốt tự vào hàng có thể bán, Hỏng vào hàng lỗi, Thiếu bị trừ tồn và vào **Cần xem** để khiếu nại hãng.",
    },
  ],
  note: "Hãng báo “đã hoàn về shop” chưa đổi tồn: tồn chỉ tăng khi kho bấm **Nhận vào kho**.",
};
