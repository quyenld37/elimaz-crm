// Các dòng của danh sách đơn. Máy tính: mỗi đơn một nhóm dòng, mỗi sản phẩm một dòng có giá, số giảm, SL như Nhanh.
// Điện thoại: mỗi đơn một thẻ, vẫn đủ từng sản phẩm.
import type { MouseEvent } from "react";
import { Link } from "react-router";
import { ChevronDown, Copy, Filter, Phone, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  type Columns,
  Money,
  StatusBadge,
  Thumb,
  displayPhone,
  formatCount,
  formatDateTime,
  listTime,
  thumbSrc,
} from "../../shared/khung";
import { areaText, receivedText } from "./listRules";
import { OrderStatusBadge } from "./orderBits";
import type { OrderColumnId } from "./orderColumns";
import { cancelKindOf, type ActKey, type MenuOrder } from "./orderMenu";
import type { ListLine, OrderRow } from "./pendingApi";
import { returnLinkOf } from "./returnRules";
import { StatusMenu } from "./StatusMenu";

export interface RowProps {
  today: number;
  sourceOf: (id: string | undefined) => string;
  can: (perm: string) => boolean;
  picked: ReadonlySet<string>;
  toggle: (id: string, on: boolean) => void;
  linkTo: (id: string) => string;
  open: (id: string) => void;
  /** Đơn đang chạy một thao tác. */
  busy: string | null;
  /** Đơn vừa thêm: nền sáng một lát. */
  fresh: string | null;
  onAct: (act: ActKey, o: OrderRow) => void;
  onlyCustomer: (id: string) => void;
  newFor: (customerId: string) => void;
}

export const menuOrder = (o: OrderRow): MenuOrder => ({
  label: o.label,
  cancelKind: cancelKindOf(o),
  tracking: (o.shipment?.trackingCode ?? "") !== "",
  backAtShop: o.shipment?.status === "returned",
  isReturn: returnLinkOf(o).isReturn,
});

/** Dòng dưới mã đơn của đơn khách trả lại hàng: tên loại đơn và đường về đơn gốc. */
function FromOrder({ o, p }: { o: OrderRow; p: RowProps }) {
  const link = returnLinkOf(o);
  if (!link.isReturn) return null;
  return (
    <div className="text-xs text-foreground-mid">
      <div>Khách trả lại hàng</div>
      {link.sourceId !== undefined && (
        <Link to={p.linkTo(link.sourceId)} className="text-primary-strong hover:underline" onClick={stop}>
          Từ đơn hàng <span className="tabular-nums">{link.sourceCode}</span>
        </Link>
      )}
    </div>
  );
}

const linesOf = (o: OrderRow): readonly (ListLine | undefined)[] =>
  o.lines === undefined || o.lines.length === 0 ? [undefined] : o.lines;

function Status({ o, p, className }: { o: OrderRow; p: RowProps; className?: string }) {
  return (
    <StatusMenu
      o={menuOrder(o)}
      can={p.can}
      onAct={(act) => {
        p.onAct(act, o);
      }}
    >
      <Button
        variant="ghost"
        aria-label={`Trạng thái đơn ${o.code}`}
        disabled={p.busy === o.id}
        className={cn("h-8 max-w-full justify-start gap-1 px-1", className)}
      >
        <OrderStatusBadge o={{ ...o, backAtShop: o.shipment?.status === "returned" }} />
        {p.busy === o.id ? <Spinner /> : <ChevronDown className="text-muted-foreground" />}
      </Button>
    </StatusMenu>
  );
}

function PhoneMenu({ o, p }: { o: OrderRow; p: RowProps }) {
  const phone = o.shipPhone ?? "";
  if (phone === "") return <span className="text-foreground-mid">Chưa có SĐT</span>;
  const shown = displayPhone(phone);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="-ml-1 h-6 gap-1 px-1 text-primary-strong tabular-nums hover:text-primary-strong"
        >
          {shown}
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuItem
          className="py-1.5"
          onSelect={() => {
            p.onlyCustomer(o.customerId);
          }}
        >
          <Filter /> Lọc đơn của khách
        </DropdownMenuItem>
        <DropdownMenuItem
          className="py-1.5"
          disabled={!p.can("order.create")}
          onSelect={() => {
            p.newFor(o.customerId);
          }}
        >
          <Plus /> Tạo đơn cho khách
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="py-1.5">
          <a href={`tel:${phone}`}>
            <Phone /> Gọi điện
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="py-1.5"
          onSelect={() =>
            void navigator.clipboard.writeText(phone).then(
              () => toast.success("Đã sao chép số"),
              () => toast.error("Trình duyệt không cho sao chép"),
            )
          }
        >
          <Copy /> Sao chép số
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Flags({ o }: { o: OrderRow }) {
  if (!o.duplicateSuspect && o.customerOftenReturns !== true) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {o.duplicateSuspect && <StatusBadge hue="orange">Nghi trùng</StatusBadge>}
      {o.customerOftenReturns === true && <StatusBadge hue="orange">Hay hoàn</StatusBadge>}
    </div>
  );
}

function Goods({ l, o }: { l: ListLine | undefined; o: OrderRow }) {
  return (
    <div className="flex items-center gap-2.5">
      <Thumb src={thumbSrc(l?.thumbnail ?? o.thumbnails?.[0])} />
      <div className="min-w-0">
        <div className="line-clamp-3 text-balance">{l?.name ?? `${formatCount(o.itemCount)} sản phẩm`}</div>
        {l !== undefined && <div className="truncate text-xs text-foreground-mid">{l.sku}</div>}
      </div>
    </div>
  );
}

function Price({ l }: { l: ListLine | undefined }) {
  if (l === undefined) return null;
  return (
    <>
      <Money value={l.unitPrice} />
      {(l.lineDiscount ?? 0) > 0 && (
        <div className="text-xs text-st-orange-fg">
          <Money value={-(l.lineDiscount ?? 0)} className="[&>span]:text-st-orange-fg" />
        </div>
      )}
    </>
  );
}

/** Mua từ 2 cái trở lên thì số có nền, để người nhặt hàng không bỏ sót. */
function Qty({ n }: { n: number }) {
  return (
    <span
      className={cn(
        "inline-block min-w-6 rounded-md px-1.5 py-0.5 text-center tabular-nums",
        n > 1 && "bg-primary-soft font-semibold text-primary-strong ring-1 ring-primary/30",
      )}
    >
      {formatCount(n)}
    </span>
  );
}

/** Lời dặn của khách: nền vàng vì cần người đóng gói, shipper để ý. */
function Note({ text, className }: { text: string | undefined; className?: string }) {
  if (text === undefined || text === "") return null;
  return (
    <p className={cn("rounded-md bg-st-amber-bg px-2 py-1 text-xs text-st-amber-fg", className)}>
      <span className="line-clamp-4">{text}</span>
    </p>
  );
}

function Collect({ o, discount = true, paid: showPaid = true }: { o: OrderRow; discount?: boolean; paid?: boolean }) {
  const paid = o.grandTotal - o.codAmount;
  return (
    <>
      <Money value={o.codAmount} className="text-base font-semibold" />
      {discount && (o.discountTotal ?? 0) > 0 && (
        <div className="text-xs text-st-orange-fg">
          giảm <Money value={o.discountTotal ?? 0} className="[&>span]:text-st-orange-fg" />
        </div>
      )}
      {showPaid && paid > 0 && (
        <div className="text-xs text-st-green-fg">
          đã trả <Money value={paid} className="[&>span]:text-st-green-fg" />
        </div>
      )}
    </>
  );
}

function Parcel({ o }: { o: OrderRow }) {
  if (returnLinkOf(o).isReturn) return <span className="text-foreground-mid">Tự vận chuyển</span>;
  if (o.shipment === undefined) return <span className="text-foreground-mid">Chưa gửi</span>;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 font-medium">
        <Truck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /> SPX
      </div>
      <div className="text-xs break-all text-foreground-mid tabular-nums">
        {o.shipment.trackingCode ?? "Chưa có mã"}
      </div>
    </div>
  );
}

/** Ba cột có một ô cho mỗi sản phẩm; cột khác một ô cho cả đơn. */
const PER_LINE: readonly OrderColumnId[] = ["goods", "price", "qty"];
const ALIGN: Partial<Record<OrderColumnId, string>> = {
  pick: "pl-3",
  price: "text-right",
  qty: "text-center",
  ship: "pl-4",
  total: "text-right",
  discount: "text-right",
  paid: "text-right",
  collect: "text-right",
};
const stop = (e: MouseEvent) => {
  e.stopPropagation();
};

function Amount({ value }: { value: number }) {
  return value > 0 ? <Money value={value} /> : <span className="text-foreground-mid">0</span>;
}

function OrderCell({
  id,
  o,
  l,
  p,
  c,
}: {
  id: OrderColumnId;
  o: OrderRow;
  l: ListLine | undefined;
  p: RowProps;
  c: Columns<OrderColumnId>;
}) {
  const address = areaText(o) === "" ? "Chưa có địa chỉ" : areaText(o);
  switch (id) {
    case "pick":
      return (
        <Checkbox
          aria-label={`Chọn đơn ${o.code}`}
          checked={p.picked.has(o.id)}
          onCheckedChange={(v) => {
            p.toggle(o.id, v === true);
          }}
        />
      );
    case "code":
      return (
        <>
          <Link
            to={p.linkTo(o.id)}
            className="font-semibold text-primary-strong tabular-nums hover:underline"
            onClick={stop}
          >
            {o.code}
          </Link>
          <FromOrder o={o} p={p} />
          {!c.has("created") && (
            <div className="text-xs text-foreground-mid tabular-nums">{listTime(o.createdAt, p.today)}</div>
          )}
          {!c.has("source") && (
            <div className="truncate text-xs text-foreground-mid">{p.sourceOf(o.trafficSourceId)}</div>
          )}
        </>
      );
    case "created":
      return <span className="tabular-nums">{formatDateTime(o.createdAt)}</span>;
    case "source":
      return p.sourceOf(o.trafficSourceId);
    case "customer":
      return (
        <>
          <div className="w-fit" onClick={stop}>
            <PhoneMenu o={o} p={p} />
          </div>
          <div className="truncate font-semibold">{o.customerName}</div>
          {!c.has("address") && <div className="line-clamp-2 text-xs text-foreground-mid">{address}</div>}
          <Flags o={o} />
        </>
      );
    case "address":
      return <div className="line-clamp-3">{address}</div>;
    case "received":
      return receivedText(o) === "" ? <span className="text-foreground-mid">Khách mới</span> : receivedText(o);
    case "goods":
      return <Goods l={l} o={o} />;
    case "price":
      return <Price l={l} />;
    case "qty":
      return <Qty n={l?.qty ?? o.itemCount} />;
    case "ship":
      return (
        <>
          <Parcel o={o} />
          {!c.has("note") && <Note text={o.carrierNote} className="mt-1.5" />}
        </>
      );
    case "note":
      return <Note text={o.carrierNote} />;
    case "total":
      return <Money value={o.grandTotal} />;
    case "discount":
      return <Amount value={o.discountTotal ?? 0} />;
    case "paid":
      return <Amount value={o.grandTotal - o.codAmount} />;
    case "collect":
      return <Collect o={o} discount={!c.has("discount")} paid={!c.has("paid")} />;
    case "care":
      return o.careBy?.name ?? <span className="text-foreground-mid">Chưa có</span>;
    case "status":
      return (
        <>
          <Status o={o} p={p} className="-ml-1" />
          {o.careBy !== undefined && !c.has("care") && (
            <div className="truncate pl-1 text-xs text-foreground-mid">{o.careBy.name}</div>
          )}
          {/* Không có cột Vận chuyển: ghi chú, và mã vận đơn khi màn hẹp tự ẩn cột, nằm ở đây. */}
          {!c.has("ship") && (
            <div className="mt-1 flex flex-col gap-1.5 pl-1">
              {c.folded("ship") && o.shipment !== undefined && <Parcel o={o} />}
              {!c.has("note") && <Note text={o.carrierNote} />}
            </div>
          )}
        </>
      );
  }
}

export function DesktopTable({
  rows,
  columns: c,
  measure,
  onPickAll,
  ...p
}: RowProps & {
  rows: readonly OrderRow[];
  columns: Columns<OrderColumnId>;
  measure: Columns<OrderColumnId>["measure"];
  onPickAll: (on: boolean) => void;
}) {
  const n = rows.filter((o) => p.picked.has(o.id)).length;
  return (
    <div ref={measure}>
      {/* Kẻ nằm ở từng ô (border-separate): kẻ của dòng không đi theo cột ghim khi cuộn. */}
      <Table className="table-fixed border-separate border-spacing-0" style={{ minWidth: c.total }}>
        <TableHeader className="sticky top-0 z-10 bg-muted">
          <TableRow className="bg-inherit hover:bg-inherit">
            {c.shown.map((col) => (
              <TableHead
                key={col.id}
                style={{ ...col.style, width: col.width }}
                className={cn("border-b text-small font-semibold text-foreground-mid", ALIGN[col.id], col.className)}
              >
                {col.id === "pick" ? (
                  <Checkbox
                    aria-label="Chọn cả trang"
                    checked={n === rows.length ? true : n > 0 ? "indeterminate" : false}
                    onCheckedChange={(v) => {
                      onPickAll(v === true);
                    }}
                  />
                ) : col.id === "ship" && !c.has("note") ? (
                  "Vận chuyển, ghi chú"
                ) : (
                  col.label
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {rows.map((o) => {
          const lines = linesOf(o);
          const span = lines.length;
          return (
            <TableBody
              key={o.id}
              // Nền phải đặc: cột ghim lấy nền này để che phần cuộn bên dưới.
              className={cn(
                "cursor-pointer bg-card hover:bg-muted",
                (p.picked.has(o.id) || p.fresh === o.id) && "bg-primary-soft hover:bg-primary-soft",
              )}
              onClick={(e) => {
                // Menu của dòng vẽ ở ngoài bảng nhưng sự kiện vẫn nổi lên đây; chỉ nhận cú bấm vào chính các ô.
                if (e.target instanceof Element && e.currentTarget.contains(e.target)) p.open(o.id);
              }}
            >
              {lines.map((l, i) => (
                <TableRow
                  key={i}
                  className="border-0 bg-inherit transition-none hover:bg-inherit has-aria-expanded:bg-inherit"
                >
                  {c.shown.map((col) => {
                    const perLine = PER_LINE.includes(col.id);
                    if (!perLine && i > 0) return null;
                    return (
                      <TableCell
                        key={col.id}
                        rowSpan={perLine ? undefined : span}
                        style={col.style}
                        onClick={col.id === "pick" || col.id === "status" ? stop : undefined}
                        className={cn(
                          "py-3 align-middle whitespace-normal",
                          // Sản phẩm trong cùng một đơn ngăn bằng kẻ mảnh, nhạt hơn kẻ giữa hai đơn.
                          perLine && i > 0 && "pt-2",
                          perLine && i < span - 1 ? "border-b pb-2" : "border-b border-input",
                          ALIGN[col.id],
                          col.className,
                        )}
                      >
                        <OrderCell id={col.id} o={o} l={l} p={p} c={c} />
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          );
        })}
      </Table>
    </div>
  );
}

export function PhoneRow({ o, ...p }: RowProps & { o: OrderRow }) {
  const on = p.picked.has(o.id);
  const received = receivedText(o);
  return (
    <li
      className={cn("flex flex-col gap-2.5 p-3", (on || p.fresh === o.id) && "bg-primary-soft")}
      onClick={(e) => {
        if (e.target instanceof Element && e.currentTarget.contains(e.target)) p.open(o.id);
      }}
    >
      <div
        className="flex items-center gap-2"
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <Checkbox
          aria-label={`Chọn đơn ${o.code}`}
          checked={on}
          onCheckedChange={(v) => {
            p.toggle(o.id, v === true);
          }}
        />
        <span className="min-w-0 flex-1 truncate">
          <Link to={p.linkTo(o.id)} className="font-semibold text-primary-strong tabular-nums">
            {o.code}
          </Link>
        </span>
        <Status o={o} p={p} className="-mr-1 shrink-0" />
      </div>
      <FromOrder o={o} p={p} />
      <div>
        <div className="flex items-center gap-2">
          <span
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            <PhoneMenu o={o} p={p} />
          </span>
          <span className="min-w-0 truncate font-semibold">{o.customerName}</span>
        </div>
        <div className="line-clamp-1 text-xs text-foreground-mid">
          {[listTime(o.createdAt, p.today), received, areaText(o)].filter((x) => x !== "").join(" · ")}
        </div>
        <Flags o={o} />
      </div>
      {linesOf(o).map((l, i) => (
        <div key={i} className={cn("flex items-start gap-3", i > 0 && "border-t pt-2.5")}>
          <div className="min-w-0 flex-1">
            <Goods l={l} o={o} />
          </div>
          <div className="shrink-0 text-right">
            <Price l={l} />
            <div className="mt-0.5">
              <Qty n={l?.qty ?? o.itemCount} />
            </div>
          </div>
        </div>
      ))}
      <div className="flex items-end justify-between gap-3 border-t pt-2.5">
        <Parcel o={o} />
        <div className="text-right">
          <Collect o={o} />
        </div>
      </div>
      <Note text={o.carrierNote} />
    </li>
  );
}
