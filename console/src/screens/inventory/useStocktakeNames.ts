// Dòng kiểm kho của API chỉ có mã nội bộ: tên, màu, size, SKU, mã vạch, ảnh lấy từ số dư của kho (listBalances).
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { listBalances, type Balance } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { thumbSrc } from "../../shared/khung";

export type NamedVariant = Balance & { image: string | undefined };

async function load(warehouseId: string): Promise<Map<string, NamedVariant>> {
  const out = new Map<string, NamedVariant>();
  let cursor: string | undefined;
  do {
    const page = await unwrap(
      listBalances({ query: { warehouseId, limit: 100, ...(cursor === undefined ? {} : { cursor }) } }),
    );
    const covers = new Map(page.products?.map((p) => [p.productCode, thumbSrc(p.cover)]));
    for (const b of page.items) out.set(b.variantId, { ...b, image: covers.get(b.productCode) });
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return out;
}

/** `wanted`: các mã đang cần tên; có mã mới chưa biết thì đọc lại một lần. */
export function useStocktakeNames(warehouseId: string | undefined, wanted: readonly string[]) {
  const names = useQuery({
    queryKey: queryKey(TOPICS.product, "stocktake-names", warehouseId),
    enabled: warehouseId !== undefined,
    staleTime: 5 * 60_000,
    queryFn: () => load(warehouseId ?? ""),
  });
  const { data, refetch } = names;
  const missing = data === undefined ? "" : wanted.filter((v) => !data.has(v)).join();
  useEffect(() => {
    if (missing !== "") void refetch();
  }, [missing, refetch]);
  return names;
}
