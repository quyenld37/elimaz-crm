// Tab con Sự cố giao hàng (docs/plan/hang-mat-hong.md): việc giao hàng cần người xử lý, chờ lâu nhất đứng trước. Đơn vẫn
// ở tab theo trạng thái; xử lý xong thì việc tự ra khỏi danh sách.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listShipmentsForReview, type ShipmentReviewItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  CodeLink,
  ListPager,
  OpenItem,
  SIZES,
  allowed,
  formatCount,
  sizeParam,
  useCursors,
  useLinkParams,
  usePerms,
} from "../../shared/khung";
import { SHIPMENT_TOPIC } from "../shipping/useShipment";
import { IncidentDialog } from "./IncidentDialog";
import { ACT_TEXT, GROUPS, groupCount, groupKinds, incidentOf, waitedText } from "./incidentRules";
import { ListBody } from "./ListBody";

const REFRESH_MS = 60_000;

const useKindCounts = (enabled: boolean) =>
  useQuery({
    queryKey: queryKey(SHIPMENT_TOPIC, "review", "count"),
    enabled,
    refetchInterval: REFRESH_MS,
    queryFn: () => unwrap(listShipmentsForReview({ query: { limit: 1 } })),
    select: (p) => p.kindCounts ?? {},
  }).data;

/** Số việc đang mở, cho chữ trên tab con. */
export function useIncidentCount(enabled: boolean): number | undefined {
  const counts = useKindCounts(enabled);
  return counts === undefined ? undefined : groupCount(counts);
}

export function IncidentList({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const [sp, change] = useLinkParams();
  const { can } = usePerms();
  const phone = useIsMobile();
  const now = useNow();
  const counts = useKindCounts(true);
  const group = GROUPS.find((g) => g.key === sp.get("suco"))?.key;
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const [open, setOpen] = useState<ShipmentReviewItem | null>(null);
  const kinds = group === undefined ? [] : groupKinds(group, counts ?? {});
  const pages = useCursors({ group, size });
  const query = { ...(kinds.length === 0 ? {} : { kinds }), limit: Number(size), ...pages.page };
  const list = useQuery({
    queryKey: queryKey(SHIPMENT_TOPIC, "review", query),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
    queryFn: () => unwrap(listShipmentsForReview({ query })),
  });
  const rows = list.data?.items ?? [];
  const row = { now, can, onOpenOrder, onAct: setOpen };
  const onSize = (v: string) => {
    change(sizeParam(v));
  };
  return (
    <>
      <div className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto border-b p-3">
        {[{ key: undefined, text: "Tất cả" }, ...GROUPS].map((g) => (
          <Button
            key={g.key ?? "all"}
            size="sm"
            variant="outline"
            aria-pressed={g.key === group}
            className={cn(
              "h-9 max-md:h-11",
              g.key === group && "border-primary bg-primary-soft text-primary-strong hover:bg-primary-soft",
            )}
            onClick={() => {
              change({ suco: g.key ?? "" });
            }}
          >
            {g.text}
            {counts !== undefined && (
              <span className="tabular-nums opacity-70">{formatCount(groupCount(counts, g.key))}</span>
            )}
          </Button>
        ))}
      </div>
      <ListBody
        list={list}
        empty={rows.length === 0}
        what="sự cố giao hàng"
        title={group === undefined ? "Không có sự cố nào" : "Nhóm này không có việc nào"}
        text={
          group === undefined
            ? "Hãng báo mất, hỏng, thiếu hàng hay điều gì bất thường thì việc tự vào đây."
            : "Bấm Tất cả để xem các nhóm khác."
        }
      >
        {phone ? <PhoneRows rows={rows} {...row} /> : <DesktopTable rows={rows} {...row} />}
      </ListBody>
      <ListPager list={list} pages={pages} size={size} onSize={onSize} />
      {open !== null && (
        <IncidentDialog
          it={open}
          onOpenOrder={onOpenOrder}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

interface RowProps {
  now: number;
  can: (p: string) => boolean;
  onOpenOrder: (id: string) => void;
  onAct: (it: ShipmentReviewItem) => void;
}

function Code({ it, onOpenOrder }: Pick<RowProps, "onOpenOrder"> & { it: ShipmentReviewItem }) {
  const { orderId } = it;
  if (orderId === undefined) return <span className="font-semibold tabular-nums">{it.orderCode}</span>;
  return (
    <CodeLink
      code={it.orderCode}
      onOpen={() => {
        onOpenOrder(orderId);
      }}
    />
  );
}

/** Đúng một nút; thiếu quyền thì không có nút. */
function ActButton({
  it,
  can,
  onOpenOrder,
  onAct,
  className,
}: RowProps & { it: ShipmentReviewItem; className?: string }) {
  const { act, need } = incidentOf(it);
  const { orderId } = it;
  if (!allowed(need, can) || (act === "open" && orderId === undefined)) return null;
  return (
    <Button
      variant="outline"
      className={className}
      onClick={() => {
        if (act === "open" && orderId !== undefined) onOpenOrder(orderId);
        else onAct(it);
      }}
    >
      {ACT_TEXT[act]}
    </Button>
  );
}

function DesktopTable({ rows, ...p }: RowProps & { rows: readonly ShipmentReviewItem[] }) {
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-3 whitespace-normal";
  return (
    <Table className="min-w-200 table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(head, "w-56 pl-4")}>Đơn, khách</TableHead>
          <TableHead className={head}>Chuyện gì</TableHead>
          <TableHead className={head}>Cần làm</TableHead>
          <TableHead className={cn(head, "w-24")}>Đã chờ</TableHead>
          <TableHead className={cn(head, "w-36 pr-4")}>
            <span className="sr-only">Xử lý</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((it) => {
          const { title, todo } = incidentOf(it);
          return (
            <TableRow
              key={it.anomalyId}
              className={cn(it.orderId !== undefined && "cursor-pointer")}
              onClick={(e) => {
                if (it.orderId === undefined) return;
                if (e.target instanceof Element && e.target.closest("a, button") === null) p.onOpenOrder(it.orderId);
              }}
            >
              <TableCell className={cn(cell, "pl-4")}>
                <Code it={it} onOpenOrder={p.onOpenOrder} />
                <div className="truncate">{it.customerName}</div>
              </TableCell>
              <TableCell className={cn(cell, "font-semibold")}>{title}</TableCell>
              <TableCell className={cn(cell, "text-foreground-mid")}>{todo}</TableCell>
              <TableCell className={cn(cell, "tabular-nums")}>{waitedText(it.createdAt, p.now)}</TableCell>
              <TableCell className={cn(cell, "pr-4 text-right")}>
                <ActButton it={it} {...p} />
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function PhoneRows({ rows, ...p }: RowProps & { rows: readonly ShipmentReviewItem[] }) {
  return (
    <ul className="divide-y">
      {rows.map((it) => (
        <PhoneRow key={it.anomalyId} it={it} {...p} />
      ))}
    </ul>
  );
}

function PhoneRow({ it, ...p }: RowProps & { it: ShipmentReviewItem }) {
  const { title, todo } = incidentOf(it);
  return (
    <OpenItem id={it.orderId ?? ""} onOpen={it.orderId === undefined ? undefined : p.onOpenOrder}>
      <div className="flex items-center justify-between gap-2">
        <Code it={it} onOpenOrder={p.onOpenOrder} />
        <span className="shrink-0 text-small text-foreground-mid tabular-nums">{waitedText(it.createdAt, p.now)}</span>
      </div>
      <div className="truncate text-small text-foreground-mid">{it.customerName}</div>
      <div>
        <div className="font-semibold">{title}</div>
        <div className="text-small text-foreground-mid">{todo}</div>
      </div>
      <ActButton it={it} {...p} className="h-11 w-full" />
    </OpenItem>
  );
}
