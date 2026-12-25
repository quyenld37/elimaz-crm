import { Navigate, useParams } from "react-router";

/** Đường cũ /ma-giam-gia/:id: mở popup của mã đó trên danh sách. */
export function ProgramRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/ma-giam-gia?xem=coupon.${encodeURIComponent(id)}`} replace />;
}
