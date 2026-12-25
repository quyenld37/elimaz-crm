// Tên món ở Lịch sử mua: "Tên - Màu - Size". productName của máy chủ là tên chép lúc lên đơn, đã kèm " - Màu / Size".
import type { CustomerPurchase } from "../../api";

export function purchaseName({ productName, color, size }: Pick<CustomerPurchase, "productName" | "color" | "size">) {
  const tail = ` - ${color} / ${size}`;
  const name = productName.endsWith(tail) ? productName.slice(0, -tail.length) : productName;
  return [name, color, size].filter((x) => x !== "").join(" - ");
}
