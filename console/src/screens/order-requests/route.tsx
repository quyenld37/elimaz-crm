// Màn Yêu cầu về đơn hàng (tự đăng ký, quy ước src/app/loadScreens.ts; plan docs/plan/don-hang.md việc 15). Số yêu cầu
// đang mở cạnh mục menu.
import { Navigate, useParams } from "react-router";
import type { ScreenRoute } from "../../app/loadScreens";
import { RequestList, RequestNavCount } from "./RequestList";

/** Đường cũ /don/yeu-cau/:id mở đúng yêu cầu đó trên danh sách. */
function RequestRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/don/yeu-cau?nhom=tat&yc=${encodeURIComponent(id)}`} replace />;
}

export const screens: readonly ScreenRoute[] = [
  // Mọi API đọc của màn cần order.requests.read; trả lời, đổi trạng thái theo order.requests.manage (nút tự ẩn).
  {
    path: "/don/yeu-cau",
    label: "Yêu cầu về đơn hàng",
    group: "Đơn hàng",
    permission: "order.requests.read",
    also: ["/don/yeu-cau/:id"],
    order: 22,
    element: <RequestList />,
    badge: <RequestNavCount />,
  },
  {
    path: "/don/yeu-cau/:id",
    label: "Chi tiết yêu cầu về đơn",
    group: "Đơn hàng",
    permission: "order.requests.read",
    hidden: true,
    order: 800,
    element: <RequestRedirect />,
  },
];
