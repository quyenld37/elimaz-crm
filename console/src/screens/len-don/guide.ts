// Hướng dẫn sử dụng của màn Lên đơn (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const NEW_ORDER_GUIDE: GuideContent = {
  screen: "Lên đơn",
  tasks: [
    {
      label: "Lên một đơn",
      steps: [
        "Ở phần **Khách** (F2), gõ đuôi SĐT, tên không dấu hoặc mã KH; không chọn ai thì CRM tạo khách mới khi lưu.",
        "Ở phần **Sản phẩm** (F3), gõ mã, tên hoặc quét barcode.",
        "Điền phần **Giao tới**: người nhận, SĐT, địa chỉ.",
        "Ở phần **Tiền**, nhập giảm giá đơn hoặc **Mã giảm giá**, phí ship khách trả.",
        "Bấm **Lưu và xác nhận** (Ctrl+Enter), hoặc **Lưu nháp** nếu khách chưa chốt.",
      ],
      tip: "Màn này không chọn hãng vận chuyển: gửi hãng làm sau ở **Đơn hàng**.",
    },
  ],
  note: "Đơn nháp giữ hàng tới hết hạn rồi tự hủy. Giảm tay quá mức của shop thì đơn chờ Chủ hoặc Quản lý duyệt.",
};
