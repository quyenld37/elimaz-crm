// Hướng dẫn sử dụng của màn Phiếu kho (ux-1612, chủ shop OK 16/12): chữ nút đúng như trên màn; đổi nút thì sửa ở đây.
import type { GuideContent } from "../../ui";

export const DOCUMENTS_GUIDE: GuideContent = {
  screen: "Phiếu kho",
  tasks: [
    {
      label: "Nhập hàng mới",
      steps: [
        "Bấm ô **+ Nhập hàng** ở đầu màn.",
        "Chọn kho, nhà cung cấp; ở ô **Thêm dòng**, quét hoặc gõ SKU và số cái.",
        "Bấm **Lưu nháp**.",
        "Kiểm lại với phiếu giao của xưởng rồi bấm **Ghi sổ…** → **Ghi sổ**.",
      ],
      tip: "Chưa chắc số thì cứ **Lưu nháp**: phiếu nháp không đổi tồn kho.",
    },
    {
      label: "Loại phiếu khác",
      steps: [
        "Bấm ô loại phiếu ở đầu màn: **+ Xuất khác**, **+ Chuyển hàng lỗi**, **+ Xuất hàng lỗi** hoặc **+ Điều chỉnh**.",
        "Điền như phiếu nhập, **Lưu nháp** rồi **Ghi sổ…**.",
      ],
    },
  ],
  note: "Chỉ Chủ hoặc Quản lý được ghi sổ. Ghi sổ xong không sửa, không hủy được: sửa sai bằng phiếu **Điều chỉnh**. Loại, kho, nhà cung cấp chỉ đổi được tới lần lưu đầu.",
};
