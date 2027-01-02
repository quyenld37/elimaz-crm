// Danh sách Yêu cầu về đơn hàng (plan việc 15). Tab, bộ lọc, yêu cầu đang mở (?yc=) và đơn đang mở (?don=) nằm trong
// đường link; chữ tìm thì không, vì có thể là SĐT khách.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { countOrderRequests, listOrderRequests, type OrderRequestSummary } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { NavCount } from "../../shell/NavCount";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  CodeLink,
  EmptyBlock,
  FilterSelect,
  ListPager,
  ListPending,
  OpenItem,
  PERM,
  PageHeader,
  SearchBox,
  StatusBadge,
  formatCount,
  formatDate,
  listTime,
  orderSlots,
  sizeParam,
  useCursors,
  useDebounced,
  useDialogLink,
  usePerms,
  vnMidnight,
  SIZES,
  keptState,
  useKeptScroll,
} from "../../shared/khung";
import { REQUEST_TOPIC, RequestDetail } from "./RequestDetail";
import { CLOSED_STATUSES, KINDS, KIND_TEXT, OPEN_STATUSES, STATUS_HUE, STATUS_TEXT, reasonText } from "./requestRules";

const useCounts = () =>
  useQuery({ queryKey: queryKey(REQUEST_TOPIC, "counts"), queryFn: () => unwrap(countOrderRequests()) });

/** Số yêu cầu đang mở cạnh mục menu; báo hiệu order_request.changed làm nó tự đọc lại. */
export function RequestNavCount() {
  return <NavCount n={useCounts().data?.open ?? 0} />;
}

const TABS = [
  { key: "mo", text: "Đang mở", statuses: OPEN_STATUSES },
  { key: "xong", text: "Đã xong", statuses: CLOSED_STATUSES },
  { key: "tat", text: "Tất cả", statuses: [...OPEN_STATUSES, ...CLOSED_STATUSES] },
] as const;

/** Tham số mở một yêu cầu, một đơn. */
const OPENERS = ["yc", "don"];
const INSIDE = ["tab"];

const useKeptText = keptState("");

export function RequestList() {
  const [sp, change] = useDialogLink(OPENERS, INSIDE);
  const { can } = usePerms();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  const tab = TABS.find((t) => t.key === sp.get("nhom")) ?? TABS[0];
  const status = tab.statuses.find((s) => s === sp.get("tt"));
  const kind = KINDS.find((k) => k === sp.get("loai"));
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const open = sp.get("yc");
  const [text, setText] = useKeptText();
  const q = useDebounced(text.trim());
  // Tab Tất cả không lọc trạng thái; status và statuses không gửi cùng nhau.
  const filter = {
    ...(status !== undefined ? { status } : tab.key === "tat" ? {} : { statuses: [...tab.statuses] }),
    ...(kind === undefined ? {} : { kind }),
    ...(q === "" ? {} : { q }),
  };
  const pages = useCursors({ ...filter, size });
  const query = { ...filter, limit: Number(size), ...pages.page };
  const list = useQuery({
    queryKey: queryKey(REQUEST_TOPIC, "list", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listOrderRequests({ query })),
  });
  const counts = useCounts().data;
  const countOf: Record<(typeof TABS)[number]["key"], number | undefined> = {
    mo: counts?.open,
    xong: counts === undefined ? undefined : counts.total - counts.open,
    tat: counts?.total,
  };
  const scroller = useKeptScroll(pages.key + (pages.cursor ?? ""), list.data !== undefined);
  const rows = list.data?.items ?? [];
  const Peek = orderSlots()?.Peek;
  const openOrder = can(PERM.orderRead)
    ? (id: string) => {
        change({ don: id, tab: "" });
      }
    : undefined;
  const show = (id: string) => {
    change({ yc: id });
  };

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Yêu cầu về đơn hàng" />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={tab.key}
          onValueChange={(v) => {
            change({ nhom: v === "mo" ? "" : v, tt: "" });
          }}
        >
          <div className="shrink-0 border-b px-2">
            <TabsList variant="line" aria-label="Nhóm yêu cầu" className="h-11">
              {TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className="px-3 data-active:text-primary-strong">
                  {t.text}
                  {countOf[t.key] !== undefined && (
                    <span className="text-muted-foreground tabular-nums">{formatCount(countOf[t.key] ?? 0)}</span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          <SearchBox
            label="Tìm yêu cầu"
            placeholder="Mã yêu cầu, mã đơn, 4 số cuối SĐT, tên khách"
            maxLength={100}
            value={text}
            onChange={setText}
            className="min-w-48 flex-1"
          />
          <div className="grid grid-cols-2 gap-2 max-md:w-full md:flex">
            <FilterSelect
              label="Trạng thái"
              value={status ?? ""}
              options={tab.statuses.map((s) => ({ id: s, label: STATUS_TEXT[s] }))}
              onChange={(v) => {
                change({ tt: v });
              }}
            />
            <FilterSelect
              label="Loại"
              value={kind ?? ""}
              options={KINDS.map((k) => ({ id: k, label: KIND_TEXT[k] }))}
              onChange={(v) => {
                change({ loai: v });
              }}
            />
          </div>
        </div>
        <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
          {list.data === undefined ? (
            <ListPending list={list} what="danh sách yêu cầu" />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không có yêu cầu nào"
              text={
                q !== "" || status !== undefined || kind !== undefined
                  ? "Thử bỏ bớt bộ lọc hoặc chữ tìm."
                  : "Khách gửi yêu cầu từ trang đơn trên website thì hiện ở đây."
              }
              action={
                (q !== "" || status !== undefined || kind !== undefined) && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setText("");
                      change({ tt: "", loai: "" });
                    }}
                  >
                    Bỏ lọc
                  </Button>
                )
              }
            />
          ) : phone ? (
            <ul className="divide-y">
              {rows.map((r) => (
                <PhoneRow key={r.id} r={r} today={today} onOpen={show} onOpenOrder={openOrder} />
              ))}
            </ul>
          ) : (
            <DesktopTable rows={rows} today={today} onOpen={show} onOpenOrder={openOrder} />
          )}
        </div>
        <ListPager
          list={list}
          pages={pages}
          size={size}
          onSize={(v) => {
            change(sizeParam(v));
          }}
        />
      </Card>
      {open !== null && (
        <RequestDetail
          key={open}
          id={open}
          onClose={() => {
            change({ yc: "" });
          }}
          onOpenOrder={openOrder}
        />
      )}
      {/* Đứng sau popup để chi tiết đơn đè lên trên. */}
      {Peek !== undefined && can(PERM.orderRead) && <Peek ids={rows.map((r) => r.orderId)} />}
    </div>
  );
}

interface RowProps {
  today: number;
  onOpen: (id: string) => void;
  onOpenOrder: ((orderId: string) => void) | undefined;
}

const Ref = ({ r, onOpen }: { r: OrderRequestSummary; onOpen: (id: string) => void }) => (
  <CodeLink
    code={r.ref}
    onOpen={() => {
      onOpen(r.id);
    }}
  />
);

function OrderCode({ r, onOpenOrder }: { r: OrderRequestSummary; onOpenOrder: RowProps["onOpenOrder"] }) {
  if (onOpenOrder === undefined) return <span className="tabular-nums">{r.orderCode}</span>;
  return (
    <Button
      variant="link"
      className="h-auto p-0 tabular-nums"
      onClick={() => {
        onOpenOrder(r.orderId);
      }}
    >
      {r.orderCode}
    </Button>
  );
}

const Status = ({ r }: { r: OrderRequestSummary }) => (
  <StatusBadge hue={STATUS_HUE[r.status]}>{STATUS_TEXT[r.status]}</StatusBadge>
);

function DesktopTable({ rows, today, onOpen, onOpenOrder }: RowProps & { rows: readonly OrderRequestSummary[] }) {
  const head = "text-small font-semibold text-foreground-mid";
  return (
    <Table className="min-w-200 table-fixed">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="bg-inherit hover:bg-inherit">
          <TableHead className={cn(head, "w-32 pl-4")}>Mã yêu cầu</TableHead>
          <TableHead className={cn(head, "w-32")}>Đơn</TableHead>
          <TableHead className={head}>Khách</TableHead>
          <TableHead className={cn(head, "w-44")}>Loại, lý do</TableHead>
          <TableHead className={cn(head, "w-16 text-right")}>Ảnh</TableHead>
          <TableHead className={cn(head, "w-36 pl-6")}>Hạn gửi hàng về</TableHead>
          <TableHead className={cn(head, "w-48")}>Trạng thái</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow
            key={r.id}
            className="cursor-pointer"
            onClick={(e) => {
              if (e.target instanceof Element && e.target.closest("a, button") === null) onOpen(r.id);
            }}
          >
            <TableCell className="py-3 pl-4">
              <Ref r={r} onOpen={onOpen} />
              <div className="text-xs text-foreground-mid tabular-nums">{listTime(r.createdAt, today)}</div>
            </TableCell>
            <TableCell>
              <OrderCode r={r} onOpenOrder={onOpenOrder} />
            </TableCell>
            <TableCell className="truncate font-semibold">{r.customerName}</TableCell>
            <TableCell className="whitespace-normal">
              <div>{KIND_TEXT[r.kind]}</div>
              <div className="text-xs text-foreground-mid">{reasonText(r.reasonCode)}</div>
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(r.photoCount)}</TableCell>
            <TableCell className="pl-6 tabular-nums">
              {r.shipBackDeadline !== undefined && formatDate(r.shipBackDeadline)}
            </TableCell>
            <TableCell>
              <Status r={r} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PhoneRow({ r, today, onOpen, onOpenOrder }: RowProps & { r: OrderRequestSummary }) {
  return (
    <OpenItem id={r.id} onOpen={onOpen}>
      <div className="flex items-center justify-between gap-2">
        <span>
          <Ref r={r} onOpen={onOpen} />
          <span className="text-xs text-foreground-mid"> · {listTime(r.createdAt, today)}</span>
        </span>
        <Status r={r} />
      </div>
      <div className="truncate font-semibold">{r.customerName}</div>
      <div className="flex items-center justify-between gap-3">
        <span>
          {KIND_TEXT[r.kind]} · {reasonText(r.reasonCode)}
        </span>
        <OrderCode r={r} onOpenOrder={onOpenOrder} />
      </div>
      {(r.photoCount > 0 || r.shipBackDeadline !== undefined) && (
        <div className="text-xs text-foreground-mid tabular-nums">
          {[
            r.photoCount > 0 ? `${formatCount(r.photoCount)} ảnh` : "",
            r.shipBackDeadline === undefined ? "" : `Hạn gửi về ${formatDate(r.shipBackDeadline)}`,
          ]
            .filter((x) => x !== "")
            .join(" · ")}
        </div>
      )}
    </OpenItem>
  );
}
