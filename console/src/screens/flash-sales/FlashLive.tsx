// Số đang chạy của từng món: còn trống, đang giữ, đã bán, đã trả, số khách. Đợt nháp chưa có số này.
import { PackagePlus } from "lucide-react";
import type { FlashItem, FlashLiveItem, FlashSaleSummary } from "../../api";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { ErrorBlock, LoadingLines, Money, formatCount } from "../../shared/khung";
import { useLive } from "./flashApi";

const COLUMNS: readonly { key: Exclude<keyof FlashLiveItem, "itemId">; text: string }[] = [
  { key: "quantity", text: "Số suất" },
  { key: "available", text: "Còn trống" },
  { key: "held", text: "Đang giữ" },
  { key: "sold", text: "Đã bán" },
  { key: "released", text: "Đã trả" },
  { key: "buyers", text: "Số khách" },
];

export function FlashLive({
  sale,
  items,
  onAdd,
}: {
  sale: FlashSaleSummary;
  items: readonly FlashItem[];
  /** Không có: không được thêm suất. */
  onAdd: ((i: FlashItem) => void) | undefined;
}) {
  const phone = useIsMobile();
  const q = useLive(sale.id, sale.status);
  if (q.data === undefined) {
    return q.isError ? (
      <ErrorBlock error={q.error} what="số đang chạy" onRetry={() => void q.refetch()} />
    ) : (
      <div className="p-4">
        <LoadingLines n={4} />
      </div>
    );
  }
  const live = new Map(q.data.items.map((l) => [l.itemId, l]));
  const cell = (i: FlashItem, key: (typeof COLUMNS)[number]["key"]) => {
    const n = live.get(i.id)?.[key];
    return n === undefined ? "-" : formatCount(n);
  };
  const add = (i: FlashItem) =>
    onAdd !== undefined && (
      <Button
        variant="outline"
        className="h-9 max-md:h-11"
        onClick={() => {
          onAdd(i);
        }}
      >
        <PackagePlus /> Thêm suất
      </Button>
    );
  return (
    <>
      {q.isError && (
        <p role="alert" className="border-b bg-st-amber-bg px-4 py-2 text-st-amber-fg">
          Chưa tải được số mới, đang hiện số của lần trước.
        </p>
      )}
      {phone ? (
        <ul className="divide-y">
          {items.map((i) => (
            <li key={i.id} className="flex flex-col gap-3 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0 break-words">{i.name}</span>
                <Money value={i.salePrice} className="shrink-0 font-semibold" />
              </div>
              <dl className="grid grid-cols-3 gap-x-3 gap-y-2 tabular-nums">
                {COLUMNS.map((c) => (
                  <div key={c.key}>
                    <dt className="text-xs text-foreground-mid">{c.text}</dt>
                    <dd className="font-semibold">{cell(i, c.key)}</dd>
                  </div>
                ))}
              </dl>
              {add(i)}
            </li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-4">Món</TableHead>
              <TableHead className="text-right">Giá flash</TableHead>
              {COLUMNS.map((c) => (
                <TableHead key={c.key} className="text-right">
                  {c.text}
                </TableHead>
              ))}
              {onAdd !== undefined && (
                <TableHead className="pr-4">
                  <span className="sr-only">Thao tác</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((i) => (
              <TableRow key={i.id} className="border-input">
                <TableCell className="min-w-56 pl-4 whitespace-normal">
                  {i.name}
                  <span className="block text-xs text-foreground-mid">{i.sku}</span>
                </TableCell>
                <TableCell className="text-right font-semibold">
                  <Money value={i.salePrice} />
                </TableCell>
                {COLUMNS.map((c) => (
                  <TableCell key={c.key} className="text-right tabular-nums">
                    {cell(i, c.key)}
                  </TableCell>
                ))}
                {onAdd !== undefined && <TableCell className="pr-4 text-right">{add(i)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
