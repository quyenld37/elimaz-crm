// Hướng dẫn sử dụng của màn Báo cáo (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const REPORTS_GUIDE: GuideContent = {
  screen: "Báo cáo",
  tasks: [
    {
      label: "Xem báo cáo đơn",
      steps: [
        "Chọn kỳ: Hôm nay, Hôm qua, 7 ngày, Tháng này hoặc Tùy chọn.",
        "Chọn tính theo **Ngày lên đơn** (đơn tạo trong kỳ) hoặc **Ngày hoàn tất**.",
        "Chọn nhóm theo nhân viên, ngày, kênh hoặc hãng.",
        "Bấm một ô số để mở đúng các đơn của ô đó.",
      ],
    },
    {
      label: "Xuất Excel",
      steps: [
        "Bấm **Xuất Excel**: tệp tạo chạy nền, không phải chờ.",
        "Vào **Tệp đã xuất**, bấm **Tải về** khi tệp xong.",
      ],
      tip: "Tệp tải được trong 7 ngày.",
    },
  ],
  note: "Các tab khác: Bán chạy (mẫu bán nhiều), Hãng vận chuyển, Chiết khấu, Tồn và xuất nhập tồn.",
};
