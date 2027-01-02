// Tab Lịch sử sửa: ai sửa gì, lúc nào, của sản phẩm và các sản phẩm con. Máy chủ chỉ trả tên trường, không có giá trị.
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { listProductHistory, type Product } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { actionText, actorText, changedText } from "../../shared/auditRules";
import { EmptyBlock, ErrorBlock, LoadingLines, Section, formatDateTime } from "../../shared/khung";
import { historyVariant } from "./detailFacts";

/** Máy chủ trả nhiều nhất chừng này dòng. */
const MAX = 200;

export function DetailHistory({ product }: { product: Product }) {
  const phone = useIsMobile();
  const list = useQuery({
    queryKey: queryKey(TOPICS.product, "history", product.id),
    queryFn: () => unwrap(listProductHistory({ path: { id: product.id } })),
  });
  if (list.data === undefined)
    return list.isError ? (
      <ErrorBlock error={list.error} what="lịch sử sửa" onRetry={() => void list.refetch()} />
    ) : (
      <LoadingLines n={6} />
    );
  if (list.data.length === 0)
    return (
      <Section title="Lịch sử sửa">
        <EmptyBlock
          icon={History}
          title="Chưa có lần sửa nào"
          text="Mỗi lần thêm, sửa sản phẩm sẽ ghi một dòng ở đây."
        />
      </Section>
    );
  const rows = list.data.map((r) => {
    const variant = historyVariant(r, product.variants);
    return {
      id: r.id,
      at: formatDateTime(r.createdAt),
      who: actorText(r).name,
      what: actionText(r.action) + (variant === undefined ? "" : ` · ${variant}`),
      fields: changedText(r),
    };
  });
  return (
    <Section title="Lịch sử sửa" className="px-0 py-0">
      {phone ? (
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="px-4 py-2">
              <div className="font-semibold">{r.what}</div>
              <div className="text-sm break-words">{r.fields}</div>
              <div className="text-xs text-foreground-mid tabular-nums">
                {r.who} · {r.at}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-4">Thời gian</TableHead>
              <TableHead>Người sửa</TableHead>
              <TableHead>Thao tác</TableHead>
              <TableHead>Trường đã sửa</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="pl-4 tabular-nums">{r.at}</TableCell>
                <TableCell>{r.who}</TableCell>
                <TableCell className="whitespace-normal">{r.what}</TableCell>
                <TableCell className="whitespace-normal">{r.fields}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {rows.length === MAX && <p className="px-4 py-2 text-xs text-foreground-mid">Chỉ hiện {MAX} lần sửa mới nhất.</p>}
    </Section>
  );
}
