// /khach/:id, /khach/:id/gop cũ (liên kết từ màn khác, lịch sử trình duyệt) → danh sách khách mở hồ sơ ở khung phải.
import { Navigate, useParams } from "react-router";

export function CustomerRedirect() {
  const { id = "" } = useParams();
  return <Navigate replace to={`/khach?mo=${encodeURIComponent(id)}`} />;
}
