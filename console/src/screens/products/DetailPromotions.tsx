// Tab Khuyến mại: chiến dịch giảm giá, đợt flash sale có sản phẩm này. Chỉ xem.
import { useQuery } from "@tanstack/react-query";
import { BadgePercent } from "lucide-react";
import { listProductPromotions, type Product } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  CAMPAIGN_HUE,
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Section,
  StatusBadge,
  formatDateTime,
} from "../../shared/khung";
import { PROMOTION_KIND, PROMOTION_STATUS, promotionValue } from "./detailFacts";

export function DetailPromotions({ product }: { product: Product }) {
  const phone = useIsMobile();
  const list = useQuery({
    queryKey: queryKey(TOPICS.product, "promotions", product.id),
    queryFn: () => unwrap(listProductPromotions({ path: { id: product.id } })),
  });
  if (list.data === undefined)
    return list.isError ? (
      <ErrorBlock error={list.error} what="khuyến mại" onRetry={() => void list.refetch()} />
    ) : (
      <LoadingLines n={5} />
    );
  if (list.data.length === 0)
    return (
      <Section title="Khuyến mại">
        <EmptyBlock
          icon={BadgePercent}
          title="Chưa có chương trình nào"
          text="Chiến dịch giảm giá, flash sale có sản phẩm này sẽ hiện ở đây."
        />
      </Section>
    );
  return (
    <Section title={`Khuyến mại (${String(list.data.length)})`} className="px-0 py-0">
      {phone ? (
        <ul className="divide-y">
          {list.data.map((p) => (
            <li key={p.id} className="flex items-start justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <div className="font-semibold break-words">{p.name}</div>
                <div className="text-xs text-foreground-mid tabular-nums">
                  {PROMOTION_KIND[p.kind]} · {promotionValue(p)}
                </div>
                <div className="text-xs text-foreground-mid tabular-nums">
                  {formatDateTime(p.startsAt)} – {formatDateTime(p.endsAt)}
                </div>
              </div>
              <StatusBadge hue={CAMPAIGN_HUE[p.status]}>{PROMOTION_STATUS[p.status]}</StatusBadge>
            </li>
          ))}
        </ul>
      ) : (
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-4">Chương trình</TableHead>
              <TableHead>Loại</TableHead>
              <TableHead>Ưu đãi</TableHead>
              <TableHead>Bắt đầu</TableHead>
              <TableHead>Kết thúc</TableHead>
              <TableHead>Trạng thái</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="pl-4 font-semibold whitespace-normal">{p.name}</TableCell>
                <TableCell>{PROMOTION_KIND[p.kind]}</TableCell>
                <TableCell className="tabular-nums">{promotionValue(p)}</TableCell>
                <TableCell className="tabular-nums">{formatDateTime(p.startsAt)}</TableCell>
                <TableCell className="tabular-nums">{formatDateTime(p.endsAt)}</TableCell>
                <TableCell>
                  <StatusBadge hue={CAMPAIGN_HUE[p.status]}>{PROMOTION_STATUS[p.status]}</StatusBadge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Section>
  );
}
