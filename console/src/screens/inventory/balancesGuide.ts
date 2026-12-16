// Hướng dẫn sử dụng của màn Tồn kho (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const BALANCES_GUIDE: GuideContent = {
  screen: "Tồn kho",
  tasks: [
    {
      label: "Đọc số",
      steps: [
        "**Có thể bán** = Tồn − Lỗi − Tạm giữ − Đang giao: số web và lên đơn được bán.",
        "**Tạm giữ** là hàng đã giữ cho đơn chưa gửi.",
        "Dùng **Lọc nhanh** xem mã sắp hết, hết hàng hoặc thiếu so với phần giữ.",
      ],
      tip: "“Thiếu so với phần giữ” nghĩa là đơn đã giữ nhiều hơn số có: cần nhập thêm hoặc hủy bớt giữ.",
    },
    {
      label: "Tìm một mã",
      steps: ["Gõ hoặc quét SKU, barcode ở ô tìm.", "Chọn **Theo mã** để xem từng mã thay vì gộp theo mẫu."],
    },
  ],
  note: "Màn này chỉ để xem. Số đổi khi có phiếu kho, đơn hoặc kiểm kho.",
};
