// Hướng dẫn sử dụng của màn Đóng gói và in nhãn (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const PACK_GUIDE: GuideContent = {
  screen: "Đóng gói và in nhãn",
  tasks: [
    {
      label: "Gói một lượt",
      steps: [
        "Tích chọn các đơn ở tab **Chưa in nhãn** hoặc **Chưa đóng gói**.",
        "Trong menu ⋯ bấm **In phiếu nhặt**, in khổ A4 để đi nhặt hàng.",
        "Bấm **In nhãn**, dán nhãn lên gói.",
        "Gói xong bấm **Đã đóng gói** và xác nhận số đơn.",
      ],
      tip: "Đang gói dở nhiều đơn thì bấm **Đang đóng gói** (menu ⋯) để người khác biết.",
    },
  ],
  note: "Đơn đã đóng gói không lùi về bước trước được. Làm từng đơn thì bấm mã đơn.",
};
