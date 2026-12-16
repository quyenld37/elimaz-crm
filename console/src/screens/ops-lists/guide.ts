// Hướng dẫn sử dụng của màn Giao hàng (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const OPS_GUIDE: GuideContent = {
  screen: "Giao hàng",
  tasks: [
    {
      label: "Cần gọi lại",
      steps: [
        "Bấm **Gọi lại** ở dòng đơn.",
        "Bấm nút **Gọi** kèm số khách.",
        "Chọn kết quả cuộc gọi (giao lại, đổi địa chỉ, khách hủy, không nghe máy, hẹn gọi lại) và ghi chú.",
        "Bấm **Lưu và sang đơn tiếp**.",
      ],
      tip: "Khách hẹn gọi lại thì điền **Gọi lại lúc** để đơn hiện lại đúng giờ.",
    },
    {
      label: "Đơn kẹt",
      steps: [
        "Đơn lâu không đổi trạng thái hiện ở đây.",
        "Bấm **Đồng bộ lại** để hỏi lại hãng.",
        "Vẫn kẹt thì bấm **Mở đơn** để xử lý tay.",
      ],
    },
    {
      label: "Cần xem",
      steps: [
        "Lọc theo **Loại việc**.",
        "Đơn “Không rõ đã tạo”: kiểm trên trang hãng rồi bấm **Đã tạo** hoặc **Chưa tạo**.",
        "Việc khác: xử lý xong bấm **Đã xử lý** và ghi đã làm gì.",
      ],
    },
  ],
  note: "Giữ hàng quá hạn: hệ thống không tự trả hàng về kho, phải mở đơn xử lý.",
};
