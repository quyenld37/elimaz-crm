// Hướng dẫn sử dụng của màn Kiểm kho (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const STOCKTAKE_GUIDE: GuideContent = {
  screen: "Kiểm kho",
  tasks: [
    {
      label: "Kiểm một kho",
      steps: [
        "Chọn kho, bấm **Bắt đầu kiểm** (trong lúc kiểm vẫn bán bình thường).",
        "Quét barcode: mỗi lần quét cùng mã cộng 1; hoặc sửa thẳng ô **Số đếm**.",
        "Bấm **Xem chênh lệch** để thấy khớp, thừa, thiếu.",
        "Bấm **Áp dụng…** → **Áp dụng**; muốn đếm thêm thì **Đếm tiếp**.",
      ],
      tip: "Kho mới chưa có tồn thì dùng **Mở sổ kho này** (nhập được tệp).",
    },
  ],
  note: "Mỗi kho chỉ một phiên mở. Chỉ Chủ hoặc Quản lý được áp dụng. Phiên đã áp dụng hay đã hủy không mở lại được.",
};
