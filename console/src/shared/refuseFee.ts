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

export function useRefuseFee(): number {
  const { can } = usePerms();
  const q = useQuery({ ...settingsQuery, enabled: can("fulfillment.read") });
  return q.data?.feeOnRefuse ?? REFUSE_FEE;
}
