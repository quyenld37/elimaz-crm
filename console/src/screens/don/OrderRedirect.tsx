// Đường cũ /don/:id mở đúng đơn đó trên danh sách.
import { Navigate, useParams } from "react-router";

export function OrderRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/don?don=${encodeURIComponent(id)}`} replace />;
}
