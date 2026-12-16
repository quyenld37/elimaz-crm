// Hướng dẫn sử dụng của màn Đơn hàng (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const ORDERS_GUIDE: GuideContent = {
  screen: "Đơn hàng",
  tasks: [
    {
      label: "Làm từng đơn",
      steps: [
        "Bấm một dòng (hoặc **Xem nhanh**) để mở khung bên phải.",
        "Bấm **Xác nhận đơn** (sai thì **Hủy đơn**).",
        "Ở khối “Kiểm trước khi gửi”, xem lại người nhận, địa chỉ, thu hộ, cân nặng rồi bấm **Gửi SPX**.",
        "Bấm **In nhãn**, gói hàng xong bấm **Đã đóng gói**.",
      ],
      tip: "Gửi nhầm hãng thì bấm **Hủy vận đơn**: chỉ được khi hãng chưa lấy hàng.",
    },
    {
      label: "Làm nhiều đơn",
      steps: [
        "Tích chọn các dòng cùng nhóm (ví dụ tab **Xác nhận**).",
        "Trên thanh chọn, bấm **Xác nhận**, **Gửi SPX**, **In nhãn** hoặc **Đã đóng gói**.",
        "Cần nhặt hàng trước thì bấm **In phiếu nhặt**.",
      ],
    },
  ],
  note: "Mỗi nút cần quyền riêng; thiếu quyền thì nút không hiện.",
};
