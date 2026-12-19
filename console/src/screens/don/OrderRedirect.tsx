// /don/:id cũ (liên kết từ màn khác, tin nhắn, lịch sử trình duyệt) → danh sách đơn mở khung chi tiết (?mo=<id>).
import { Navigate, useParams } from "react-router";

export function OrderRedirect() {
  const { id = "" } = useParams();
  return <Navigate replace to={`/don?mo=${encodeURIComponent(id)}&nhom=all`} />;
}
