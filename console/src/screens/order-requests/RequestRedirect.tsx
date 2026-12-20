// /don/yeu-cau/:id cũ (liên kết từ màn khác, lịch sử trình duyệt) → danh sách yêu cầu mở chi tiết ở khung phải.
import { Navigate, useParams } from "react-router";

export function RequestRedirect() {
  const { id = "" } = useParams();
  return <Navigate replace to={`/don/yeu-cau?mo=${encodeURIComponent(id)}`} />;
}
