// Tab con Chuyển chậm (docs/plan/giao-hang.md việc 3): vận đơn đứng yên quá lâu, lâu nhất đứng trước. Bấm dòng mở chi
// tiết đơn, ở đó có Kiểm tra với hãng; hãng cập nhật thì đơn tự ra khỏi danh sách.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { listCarrierAccounts, listStuckShipments, type ShipmentStatus, type StuckShipment } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  FilterSelect,
  ListPager,
  OpenItem,
  PERM,
  SHIPMENT_HUE,
  SIZES,
  StatusBadge,
  listTime,
  sizeParam,
  useCursors,
  useLinkParams,
  usePerms,
  vnMidnight,
} from "../../shared/khung";
import { STATUS_TEXT, syncErrorText } from "../shipping/shipmentRules";
import { ACCOUNT_TOPIC, SHIPMENT_TOPIC } from "../shipping/useShipment";
import { silentText } from "./callbackRules";
import { ListBody } from "./ListBody";

const REFRESH_MS = 60_000;
/** Trạng thái máy chủ theo dõi (plan việc 3). */
const STATUSES: readonly ShipmentStatus[] = [
  "awaiting_pickup",
  "shipping",
  "delivery_failed",
  "returning",
  "cancel_requested",
];
const COUNT_MAX = 100;

/** Số đơn trên tab con: máy chủ không trả tổng, nên đếm tới 100. */
export const useStuckCount = (enabled: boolean) =>
  useQuery({
    queryKey: queryKey(SHIPMENT_TOPIC, "stuck", "count"),
    enabled,
    refetchInterval: REFRESH_MS,
    queryFn: () => unwrap(listStuckShipments({ query: { limit: COUNT_MAX } })),
    select: (p) =>
      p.nextCursor === undefined || p.nextCursor === "" ? String(p.items.length) : `${String(COUNT_MAX)}+`,
  }).data;

export function StuckList({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const [sp, change] = useLinkParams();
  const { can } = usePerms();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  const status = STATUSES.find((s) => s === sp.get("vd"));
  const account = sp.get("tk") ?? "";
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const accounts = useQuery({
    queryKey: queryKey(ACCOUNT_TOPIC, "list"),
    enabled: can(PERM.carrierRead),
    queryFn: () => unwrap(listCarrierAccounts({ query: { limit: 100 } })),
  });
  const filter = {
    ...(status === undefined ? {} : { status }),
    ...(account === "" ? {} : { carrierAccountId: account }),
  };
  const pages = useCursors({ ...filter, size });
  const query = { ...filter, limit: Number(size), ...pages.page };
  const list = useQuery({
    queryKey: queryKey(SHIPMENT_TOPIC, "stuck", query),
    placeholderData: keepPreviousData,
    refetchInterval: REFRESH_MS,
    queryFn: () => unwrap(listStuckShipments({ query })),
  });
  const rows = list.data?.items ?? [];
  const filtered = status !== undefined || account !== "";
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3 max-md:grid max-md:grid-cols-2">
        <FilterSelect
          label="Trạng thái"
          value={status ?? ""}
          options={STATUSES.map((s) => ({ id: s, label: STATUS_TEXT[s] }))}
          onChange={(v) => {
            change({ vd: v });
          }}
        />
        {accounts.data !== undefined && (
          <FilterSelect
            label="Tài khoản hãng"
            value={account}
            options={accounts.data.items.map((a) => ({ id: a.id, label: a.name }))}
            onChange={(v) => {
              change({ tk: v });
            }}
          />
        )}
      </div>
      <ListBody
        list={list}
        empty={rows.length === 0}
        what="đơn chuyển chậm"
        title={filtered ? "Không có đơn nào khớp bộ lọc" : "Không có đơn nào chuyển chậm"}
        text={filtered ? "Thử bỏ bớt bộ lọc." : "Hãng không cập nhật quá lâu thì đơn tự vào đây; máy kiểm mỗi giờ."}
      >
        {phone ? (
          <ul className="divide-y">
            {rows.map((s) => (
              <PhoneRow key={s.shipmentId} s={s} today={today} onOpenOrder={onOpenOrder} />
            ))}
          </ul>
        ) : (
          <DesktopTable rows={rows} today={today} onOpenOrder={onOpenOrder} />
        )}
      </ListBody>
      <ListPager
        list={list}
        pages={pages}
        size={size}
        onSize={(v) => {
          change(sizeParam(v));
        }}
      />
    </>
  );
}

function Code({ s, onOpenOrder }: { s: StuckShipment; onOpenOrder: (id: string) => void }) {
  const { orderId } = s;
  if (orderId === undefined) return <span className="font-semibold tabular-nums">{s.orderCode}</span>;
  return (
    <Button
      variant="link"
      className="h-auto p-0 font-semibold tabular-nums"
      onClick={() => {
        onOpenOrder(orderId);
      }}
    >
      {s.orderCode}
    </Button>
  );
}

const Status = ({ s }: { s: StuckShipment }) => (
  <StatusBadge hue={SHIPMENT_HUE[s.status]}>{STATUS_TEXT[s.status]}</StatusBadge>
);

const seen = (s: StuckShipment, today: number) =>
  s.lastCarrierEventAt === undefined ? "Chưa có lần nào" : listTime(s.lastCarrierEventAt, today);

function SyncError({ s }: { s: StuckShipment }) {
  if (s.lastSyncError === undefined || s.lastSyncError === "") return null;
  return <div className="text-xs text-st-red-fg">Hỏi hãng lỗi: {syncErrorText(s.lastSyncError)}</div>;
}

interface TableProps {
  rows: readonly StuckShipment[];
  today: number;
  onOpenOrder: (id: string) => void;
}
function DesktopTable({ rows, today, onOpenOrder }: TableProps) {
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-3 whitespace-normal";
  return (
    <Table className="min-w-220 table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="hover:bg-transparent">
          <TableHead className={cn(head, "w-32 pl-4")}>ID đơn</TableHead>
          <TableHead className={cn(head, "w-40")}>Hãng, tài khoản</TableHead>
          <TableHead className={cn(head, "w-44")}>Mã vận đơn</TableHead>
          <TableHead className={cn(head, "w-36")}>Trạng thái</TableHead>
          <TableHead className={cn(head, "w-36")}>Đứng yên</TableHead>
          <TableHead className={head}>Hãng cập nhật gần nhất</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((s) => (
          <TableRow
            key={s.shipmentId}
            className={cn(s.orderId !== undefined && "cursor-pointer")}
            onClick={(e) => {
              if (s.orderId === undefined) return;
              if (e.target instanceof Element && e.target.closest("a, button") === null) onOpenOrder(s.orderId);
            }}
          >
            <TableCell className={cn(cell, "pl-4")}>
              <Code s={s} onOpenOrder={onOpenOrder} />
            </TableCell>
            <TableCell className={cell}>{s.accountName ?? s.carrierKey}</TableCell>
            <TableCell className={cn(cell, "break-all tabular-nums")}>{s.trackingCode}</TableCell>
            <TableCell className={cell}>
              <Status s={s} />
            </TableCell>
            <TableCell className={cn(cell, "font-medium tabular-nums")}>{silentText(s.hoursSinceUpdate)}</TableCell>
            <TableCell className={cn(cell, "tabular-nums")}>
              {seen(s, today)}
              <SyncError s={s} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PhoneRow({ s, today, onOpenOrder }: Omit<TableProps, "rows"> & { s: StuckShipment }) {
  return (
    <OpenItem id={s.orderId ?? ""} onOpen={s.orderId === undefined ? undefined : onOpenOrder}>
      <div className="flex items-center justify-between gap-2">
        <Code s={s} onOpenOrder={onOpenOrder} />
        <Status s={s} />
      </div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-small text-foreground-mid">
          <div>{s.accountName ?? s.carrierKey}</div>
          <div className="break-all tabular-nums">{s.trackingCode}</div>
        </div>
        <span className="shrink-0 font-medium tabular-nums">Đứng yên {silentText(s.hoursSinceUpdate)}</span>
      </div>
      <div className="text-xs text-foreground-mid tabular-nums">Hãng cập nhật: {seen(s, today)}</div>
      <SyncError s={s} />
    </OpenItem>
  );
}
