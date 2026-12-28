// Gọi API của màn Flash sale. Lượt mua không có báo hiệu, nên đợt đang mở tự tải lại mỗi 5 giây.
import type { QueryClient } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import {
  addFlashItem,
  addFlashSlots,
  closeFlashSale,
  countFlashSales,
  createFlashSale,
  deleteFlashSale,
  flashSaleLive,
  getFlashSale,
  getProduct,
  listFlashSales,
  listProducts,
  removeFlashItem,
  scheduleFlashSale,
  updateFlashItem,
  updateFlashSale,
  type FlashItemInput,
  type FlashSaleInput,
  type FlashSaleStatus,
  type UpdateFlashItemRequest,
  type UpdateFlashSaleRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import type { FlashTab } from "./flashRules";

export const MANAGE = "promotion.flash.manage";
const TOPIC = "flash_sale.changed";
export const reloadFlash = (qc: QueryClient) => void qc.invalidateQueries({ queryKey: queryKey(TOPIC) });
const once = (key: string) => ({ "Idempotency-Key": key });
const every = (status: FlashSaleStatus | undefined) => (status === "open" ? 5000 : 20_000);

export const salesQuery = ({ tab, ...rest }: { tab: FlashTab; cursor?: string; limit: number }) => ({
  queryKey: queryKey(TOPIC, "list", tab, rest),
  staleTime: 0,
  queryFn: () => unwrap(listFlashSales({ query: { ...rest, ...(tab === "all" ? {} : { status: tab }) } })),
});
export const countsQuery = {
  queryKey: queryKey(TOPIC, "counts"),
  staleTime: 0,
  queryFn: () =>
    unwrap(countFlashSales()).then(({ total, ...rest }): Record<FlashTab, number> => ({ all: total, ...rest })),
};
export const useSale = (id: string) =>
  useQuery({
    queryKey: queryKey(TOPIC, "detail", id),
    staleTime: 0,
    refetchInterval: (q) => every(q.state.data?.sale.status),
    queryFn: () => unwrap(getFlashSale({ path: { flashSaleId: id } })),
  });
export const useLive = (id: string, status: FlashSaleStatus) =>
  useQuery({
    queryKey: queryKey(TOPIC, "live", id),
    staleTime: 0,
    refetchInterval: every(status),
    queryFn: () => unwrap(flashSaleLive({ path: { flashSaleId: id } })),
  });

export const productsQuery = (q: string) => ({
  queryKey: queryKey("catalog.changed", "flash-pick", q),
  queryFn: () => unwrap(listProducts({ query: { status: ["active"], limit: 20, ...(q === "" ? {} : { q }) } })),
});
export const productQuery = (id: string) => ({
  queryKey: queryKey("catalog.changed", "flash-product", id),
  queryFn: () => unwrap(getProduct({ path: { id } })),
});

export const createSale = (key: string, body: FlashSaleInput) => unwrap(createFlashSale({ body, headers: once(key) }));
export const saveSale = (key: string, { id, ...body }: UpdateFlashSaleRequest & { id: string }) =>
  unwrap(updateFlashSale({ path: { flashSaleId: id }, body, headers: once(key) }));
export const deleteSale = (key: string, { id }: { id: string; version: number }) =>
  unwrap(deleteFlashSale({ path: { flashSaleId: id }, headers: once(key) }));
export const scheduleSale = (key: string, { id, version }: { id: string; version: number }) =>
  unwrap(scheduleFlashSale({ path: { flashSaleId: id }, body: { version }, headers: once(key) }));
export const closeSale = (key: string, { id }: { id: string; version: number }) =>
  unwrap(closeFlashSale({ path: { flashSaleId: id }, headers: once(key) }));

export const addItem = (key: string, { id, ...body }: FlashItemInput & { id: string }) =>
  unwrap(addFlashItem({ path: { flashSaleId: id }, body, headers: once(key) }));
export const saveItem = (
  key: string,
  { id, itemId, ...body }: UpdateFlashItemRequest & { id: string; itemId: string },
) => unwrap(updateFlashItem({ path: { flashSaleId: id, flashItemId: itemId }, body, headers: once(key) }));
export const removeItem = (key: string, { id, itemId }: { id: string; itemId: string }) =>
  unwrap(removeFlashItem({ path: { flashSaleId: id, flashItemId: itemId }, headers: once(key) }));
/** `had`: số suất lúc mở hộp; hai lần thêm cùng số là hai thao tác khác nhau. */
export const addSlots = (key: string, { id, itemId, add }: { id: string; itemId: string; add: number; had: number }) =>
  unwrap(addFlashSlots({ path: { flashSaleId: id, flashItemId: itemId }, body: { add }, headers: once(key) }));
