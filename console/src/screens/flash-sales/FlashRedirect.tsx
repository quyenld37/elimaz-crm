import { Navigate, useParams } from "react-router";

/** Đường riêng của một đợt: mở đợt đó trên danh sách. */
export function FlashRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/khuyen-mai/flash-sale?dot=${encodeURIComponent(id)}`} replace />;
}
