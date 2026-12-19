// /san-pham/:id cũ (Tìm mọi thứ, liên kết từ màn khác, lịch sử trình duyệt) → danh sách mở form ở khung phải (?mo=<id>;
// /san-pham/moi → ?mo=moi là form thêm mới).
import { Navigate, useParams } from "react-router";

export function ProductRedirect() {
  const { id = "" } = useParams();
  return <Navigate replace to={`/san-pham?mo=${encodeURIComponent(id)}`} />;
}
