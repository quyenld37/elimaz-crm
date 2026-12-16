// Hướng dẫn sử dụng của màn Mã giảm giá (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const COUPONS_GUIDE: GuideContent = {
  screen: "Mã giảm giá",
  tasks: [
    {
      label: "Mã chung",
      steps: [
        "Bấm **Tạo mã chung**: một mã cho nhiều khách cùng nhập (ví dụ ELIMAZ10).",
        "Điền mã (để trống thì máy sinh), tên, mức giảm (Phần trăm hoặc Số tiền).",
        "Điền thời gian, số lượt, kênh rồi bấm **Tạo mã chung**.",
      ],
    },
    {
      label: "Mã riêng hàng loạt",
      steps: [
        "Bấm **Tạo mã riêng hàng loạt**: mỗi khách một mã, không chia sẻ được.",
        "Điền tên đợt, tiền tố, số mã, mức giảm rồi bấm **Tạo N mã**.",
        "Sinh xong bấm **Tải danh sách mã (.csv)** để gửi cho khách.",
      ],
    },
    {
      label: "Tắt mã",
      steps: ["Bấm icon xem ở dòng mã để mở chi tiết.", "Bấm **Tắt mã** rồi xác nhận; bật lại bằng **Bật lại**."],
      tip: "Mã đã có lượt dùng thì chỉ đổi được tên, ngày hết hạn, tổng lượt.",
    },
  ],
  note: "Mỗi đơn dùng một mã. Lượt trừ khi tạo đơn, trả lại nếu đơn hủy trước khi giao.",
};
