// Phí thu khi khách từ chối nhận: mức chung ở Cài đặt, mọi đơn chưa tự chọn thì theo mức này. 0: chọn theo từng đơn.
import { queryOptions, useQuery } from "@tanstack/react-query";
import { getFulfillmentSettings } from "../api";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { parseMoney, usePerms } from "./khung";

/** Mức mặc định của máy chủ (DefaultSettings), cũng là mức điền sẵn khi bật riêng cho một đơn. */
export const REFUSE_FEE = 30_000;
/** Khoảng SPX nhận, cùng số với máy chủ. */
export const REFUSE_FEE_TEXT = "Phí từ 5.000 đến 100.000đ.";
/** Ô phí gõ sai. Trống hay 0: không thu. */
export const badRefuseFee = (text: string) => {
  if (text.trim() === "") return false;
  const n = parseMoney(text);
  return n === null || (n !== 0 && (n < 5_000 || n > 100_000));
};

export const settingsQuery = queryOptions({
  queryKey: queryKey("fulfillment.settings"),
  queryFn: () => unwrap(getFulfillmentSettings()),
});

/** fee vắng: chưa đọc được mức chung, đừng hỏi phí hay gửi hãng theo số đoán. */
export function useRefuseFee(): { fee?: number; failed: boolean } {
  const { can } = usePerms();
  const allowed = can("fulfillment.read");
  const q = useQuery({ ...settingsQuery, enabled: allowed });
  const fee = q.data?.feeOnRefuse;
  return { ...(fee === undefined ? {} : { fee }), failed: fee === undefined && (!allowed || q.isError) };
}
