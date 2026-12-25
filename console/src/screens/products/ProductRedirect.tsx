// Đường cũ /san-pham/:id mở danh sách Sản phẩm với popup chi tiết của sản phẩm đó (?xem=).
import { Navigate, useParams } from "react-router";

export function ProductRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/san-pham?xem=${encodeURIComponent(id)}`} replace />;
}
