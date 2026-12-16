// Hướng dẫn sử dụng của màn Đối soát COD (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const COD_GUIDE: GuideContent = {
  screen: "Đối soát COD",
  tasks: [
    {
      label: "Chốt bảng kê",
      steps: [
        "Bấm **Nhập bảng kê**, chọn tài khoản hãng, chọn tệp (xlsx, csv) rồi bấm **Nhập**.",
        "CRM tự khớp từng dòng theo mã vận đơn.",
        "Bấm **Xem và chốt**, xem các nhóm Khớp, Lệch tiền, Ngoài hệ thống, Trùng.",
        "Đúng hết thì bấm **Chốt bảng kê…** → **Chốt bảng kê**.",
      ],
      tip: "Tệp lỗi thì bấm **Nhập lại**, không cần xóa bảng kê cũ.",
    },
    {
      label: "Xử lý lệch",
      steps: [
        "Mở **Lệch đối soát**.",
        "Bấm **Điều chỉnh** để mở đơn và sửa COD cho đúng.",
        "Hoặc chờ bảng kê bù của hãng.",
      ],
    },
  ],
  note: "Chốt xong không sửa được bảng kê. Tiền quá 30 ngày chưa về hiện ở **Chưa chuyển tiền**.",
};
