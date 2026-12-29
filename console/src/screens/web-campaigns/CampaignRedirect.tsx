import { Navigate, useParams } from "react-router";

/** Đường cũ /khuyen-mai/chien-dich/:id: mở hộp xem của chiến dịch đó trên danh sách. */
export function CampaignRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/khuyen-mai/chien-dich?xem=${encodeURIComponent(id)}`} replace />;
}
