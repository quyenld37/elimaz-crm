// Đường /khach/:id mở đúng khách đó trên danh sách.
import { Navigate, useParams } from "react-router";

export function CustomerRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/khach?khach=${encodeURIComponent(id)}`} replace />;
}
