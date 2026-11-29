// Số đơn "Cần duyệt trước khi gửi" cạnh mục menu (Task 598; cùng kiểu RequestNavCount). Chưa đọc được số → không vẽ gì.
import { NavCount } from "../../shared";
import { useReviewTotal } from "./dispatchReviewData";

export function ReviewNavCount() {
  const total = useReviewTotal();
  return <NavCount n={total.data ?? 0} />;
}
