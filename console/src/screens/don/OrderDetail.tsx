// Chi tiết đơn (plan việc 4): khung to trên danh sách, mở bằng ?don=<id>&tab=<tab>. Tab theo Nhanh: Thông tin, Xác nhận
// (form sửa), In & đóng gói, Gửi vận chuyển, Lịch trình. Lệnh ghi gửi version đã đọc; đơn vừa bị người khác đổi thì đọc
// lại bản mới và báo, không ghi đè.
import { orderPoints } from "./redeemRules";
import { addressText } from "../../shared/address";
import { NewAreaLine } from "../../shared/NewAreaLine";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown, ChevronLeft, ChevronRight, MapPin, Phone, Printer, StickyNote, X } from "lucide-react";
import { toast } from "sonner";
import { addOrderNote, claimOrder, type Order, type OrderItem } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey, subscribeChanged } from "../../app/queryClient";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  LoadingLines,
  LockedItems,
  Money,
  NoAccess,
  PERM,
  PickField,
  RETURN_HUE,
  Section,
  StatusBadge,
  Thumb,
  displayPhone,
  formatCount,
  formatDateTime,
  formatMoney,
  isConflict,
  thumbSrc,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
  LockedTabs,
} from "../../shared/khung";
import { SHIPMENT_TOPIC, useCurrentShipment } from "../shipping/useShipment";
import { isMasked } from "../../shared/phone";
import { NO_PREPAID, prepaidShown } from "./formRules";
import { DuplicateBadge } from "./DuplicatesPopup";
import { CarrierRefused } from "./CarrierRefused";
import { CarrierSim } from "./CarrierSim";
import { NO_STAFF } from "../../shared/orderReport";
import { CustomerBar } from "../../shared/CustomerBar";
import { RETURN_KIND_TEXT, RETURN_STATUS_TEXT } from "./labels";
import { TEXT_CONFLICT, failToast, sendAct } from "./orderActions";
import { OrderStatusBadge, PayBadge } from "./orderBits";
import { ORDER_TOPIC, reloadOrder, timelineKey, useOrder, useSources, useTimeline } from "./orderData";
import { OrderForm } from "./OrderForm";
import { TEXT_PAY_LINK, cancelKindOf, orderMenu, type ActKey, type MenuItem, type MenuOrder } from "./orderMenu";
import { OrderShipment } from "./OrderShipment";
import { PackTab } from "./PackTab";
import { ShipPanel } from "./ShipPanel";
import { StatusMenu } from "./StatusMenu";
import { useOrderPayMark, usePayLink } from "../payments/attemptData";
import { PayAttemptBlock, PayLinkButton } from "../payments/PayAttemptBlock";
import { OrderInvoiceFact } from "../../shared/OrderInvoice";
import { historyRows } from "./timelineRules";
import { Journey } from "./Journey";
import { OrderDebts } from "./RefundDebt";
import { returnLinkOf } from "./returnRules";
import { Steps } from "./Steps";
import type { DetailTab, useOrderJobs } from "./useOrderJobs";
import { useStaff } from "./useStaff";

export interface OrderDetailProps {
  id: string;
  tab: DetailTab;
  /** Các đơn của trang đang xem, để sang đơn trước / sau. */
  ids: readonly string[];
  jobs: ReturnType<typeof useOrderJobs>;
  onTab: (tab: DetailTab) => void;
  onGo: (id: string) => void;
  onClose: () => void;
  onPrint: (ids: readonly string[]) => void;
}

export function OrderDetail(p: OrderDetailProps) {
  const leave = useLeaveGuard("Đơn");
  useLeaveBlock(leave);
  const q = useOrder(p.id);
  // Đơn ngoài phạm vi xem: cả khi còn bản đã đọc từ trước cũng không vẽ.
  const forbidden = q.error instanceof ApiError && q.error.status === 403;
  // Rời form sửa bằng đường nào (đóng, sang tab, sang đơn khác) cũng hỏi lại khi còn chữ đang gõ.
  const safe = {
    ...p,
    onTab: (tab: DetailTab) => {
      leave.guard(() => {
        p.onTab(tab);
      });
    },
    onGo: (id: string) => {
      leave.guard(() => {
        p.onGo(id);
      });
    },
    onClose: () => {
      leave.guard(p.onClose);
    },
  };
  return (
    <FullDialog title="Chi tiết đơn" text="Thông tin và thao tác của một đơn" onClose={safe.onClose}>
      {q.data !== undefined && !forbidden ? (
        <View key={q.data.id} o={q.data} {...safe} onDirty={leave.setDirty} afterSave={p.onTab} />
      ) : (
        <>
          <TopBar {...safe} />
          <div className="mx-auto w-full max-w-7xl p-4 md:p-6">
            {forbidden ? (
              <NoAccess />
            ) : q.error instanceof ApiError && q.error.status === 404 ? (
              <EmptyBlock
                title="Không tìm thấy đơn"
                text="Đơn đã bị xóa hoặc đường link sai."
                action={
                  <Button variant="outline" onClick={p.onClose}>
                    Về danh sách
                  </Button>
                }
              />
            ) : q.isError ? (
              <ErrorBlock error={q.error} what="đơn này" onRetry={() => void q.refetch()} />
            ) : (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]" role="status" aria-label="Đang tải">
                <div className="flex flex-col gap-6">
                  <Skeleton className="h-32 rounded-xl" />
                  <Skeleton className="h-64 rounded-xl" />
                </div>
                <Skeleton className="h-80 rounded-xl" />
              </div>
            )}
          </div>
        </>
      )}
      {leave.ask}
    </FullDialog>
  );
}

function TopBar({
  id,
  ids,
  onGo,
  onClose,
  children,
}: Pick<OrderDetailProps, "id" | "ids" | "onGo" | "onClose"> & { children?: ReactNode }) {
  const at = ids.indexOf(id);
  const go = (d: number, label: string, icon: ReactNode) => {
    const to = at < 0 ? undefined : ids[at + d];
    return (
      <Button
        variant="ghost"
        size="icon-lg"
        aria-label={label}
        disabled={to === undefined}
        onClick={() => {
          if (to !== undefined) onGo(to);
        }}
      >
        {icon}
      </Button>
    );
  };
  return (
    <div className="flex shrink-0 items-center gap-2 bg-background px-4 py-2.5 md:px-6">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">{children}</div>
      <div className="flex items-center">
        {go(-1, "Đơn trước", <ChevronLeft />)}
        {go(1, "Đơn sau", <ChevronRight />)}
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={onClose}>
          <X />
        </Button>
      </div>
    </div>
  );
}

function GoOrder({ id, code, onGo }: { id: string; code: string; onGo: (id: string) => void }) {
  return (
    <Button
      variant="link"
      className="h-auto p-0 font-semibold tabular-nums"
      onClick={() => {
        onGo(id);
      }}
    >
      {code}
    </Button>
  );
}

/** Đơn đầy đủ nhìn từ menu trạng thái. */
const menuOf = (
  o: Order,
  shipment: { trackingCode?: string; status?: string } | undefined,
  hold: string | undefined,
): MenuOrder => ({
  label: o.label ?? "new",
  cancelKind: cancelKindOf(o),
  // Vận đơn chưa tải xong thì coi như còn mã: không để lộ Xóa, Sửa ở đơn đã gửi hãng.
  tracking: shipment === undefined ? o.currentShipmentId !== undefined : (shipment.trackingCode ?? "") !== "",
  backAtShop: shipment?.status === "returned",
  isReturn: returnLinkOf(o).isReturn,
  hold,
});

const PRIMARY: readonly ActKey[] = ["confirm", "ship", "receive"];
const PRIMARY_TEXT: Partial<Readonly<Record<ActKey, string>>> = { ship: "Gửi hãng vận chuyển" };

function View({
  o,
  onDirty,
  afterSave,
  ...p
}: OrderDetailProps & { o: Order; onDirty: (v: boolean) => void; afterSave: (tab: DetailTab) => void }) {
  const { can } = usePerms();
  // Không có quyền xem vận đơn thì không hỏi.
  const shipment = useCurrentShipment(can(PERM.shipmentRead) ? o.currentShipmentId : undefined).data;
  const pay = useOrderPayMark(o);
  const menu = usePayLink()(menuOf(o, shipment, pay.hold), o.codAmount);
  // Đơn chỉ đọc: không có việc ghi nào.
  const writable = o.readOnly !== true;
  const items = writable ? orderMenu(menu, can) : [];
  const has = (act: ActKey) => items.some((m) => m.act === act);
  // Đơn khách trả lại hàng chỉ có tab Thông tin (plan 7d).
  const link = returnLinkOf(o);
  const full = !link.isReturn;
  const tabs = [
    { key: "tin", text: "Thông tin", on: true },
    { key: "sua", text: "Xác nhận", on: has("edit") },
    { key: "in", text: "In & đóng gói", on: full },
    // Gửi xong vẫn đứng ở tab này để thấy mã vận đơn và in ngay.
    {
      key: "gui",
      text: "Gửi vận chuyển",
      on: has("ship") || (writable && p.tab === "gui" && o.currentShipmentId !== undefined),
    },
    { key: "lich", text: "Lịch trình", on: full },
  ] as const;
  const tab: DetailTab = tabs.find((t) => t.key === p.tab && t.on)?.key ?? "tin";
  const main = items.find((m) => m.act !== undefined && PRIMARY.includes(m.act));
  const mainAct = main?.act;
  const act = (a: ActKey) => {
    p.jobs.run(a, o);
  };
  const busy = p.jobs.busy === o.id;
  const primary = mainAct !== undefined && (tab === "tin" || (tab === "gui" && mainAct !== "ship")) && (
    <Button
      size="lg"
      className="h-10 max-md:h-11 max-md:flex-1"
      disabled={busy}
      onClick={() => {
        act(mainAct);
      }}
    >
      {busy && <Spinner />}
      {PRIMARY_TEXT[mainAct] ?? main?.text}
    </Button>
  );
  const more = full && writable && (
    <StatusMenu
      o={menu}
      can={can}
      hide={["view", ...(mainAct === undefined ? [] : [mainAct])]}
      invoice={{ id: o.id, code: o.code }}
      onAct={act}
    >
      <Button variant="outline" size="lg" className="h-10 max-md:h-11" disabled={busy}>
        Thao tác <ChevronDown />
      </Button>
    </StatusMenu>
  );
  const print = full && tab !== "in" && can(PERM.shipmentPrint) && (
    <Button
      variant="outline"
      size="lg"
      className="h-10 max-md:size-11"
      disabled={pay.hold !== undefined}
      title={pay.hold}
      onClick={() => {
        p.onPrint([o.id]);
      }}
    >
      <Printer /> <span className="max-md:sr-only">In đơn</span>
    </Button>
  );
  return (
    <>
      <TopBar {...p}>
        <h2 className="text-2xl font-bold tracking-tight tabular-nums">{o.code}</h2>
        <OrderStatusBadge
          inline
          o={{
            ...o,
            backAtShop: shipment?.status === "returned",
            createState: shipment?.createState,
            needsReview: shipment?.needsReview,
            payNote: pay.note,
          }}
        />
        {/* Đang chờ khách chuyển khoản thì chưa phải đơn COD. */}
        {!link.isReturn && pay.hold === undefined && <PayBadge grandTotal={o.grandTotal} codAmount={o.codAmount} />}
        {o.duplicateSuspect === true && (
          <DuplicateBadge
            code={o.code}
            onOpen={() => {
              p.jobs.showTwins(o.id, !writable);
            }}
          />
        )}
        {link.isReturn && <StatusBadge hue="gray">Khách trả lại hàng</StatusBadge>}
        <span className="ml-auto flex gap-2 max-md:hidden">
          {print}
          {more}
          {primary}
        </span>
      </TopBar>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          const t = tabs.find((x) => x.key === v);
          if (t !== undefined) p.onTab(t.key);
        }}
      >
        <div className="no-scrollbar shrink-0 overflow-x-auto border-b bg-background">
          <TabsList
            variant="line"
            aria-label="Phần của đơn"
            className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11 md:px-4"
          >
            {tabs
              .filter((t) => t.on)
              .map((t) => (
                <TabsTrigger key={t.key} value={t.key} className={TAB} ref={t.key === tab ? showTab : undefined}>
                  {t.text}
                </TabsTrigger>
              ))}
            {full && <LockedTabs items={["Thanh toán"]} className={TAB} />}
          </TabsList>
        </div>
      </Tabs>
      {tab === "sua" ? (
        <EditTab
          o={o}
          hold={pay.hold}
          onDirty={onDirty}
          onSaved={(saved, print_) => {
            // Đơn hủy vừa mở lại thì việc kế là gửi hãng, như đơn mới.
            afterSave(o.label !== "confirmed" && saved.label === "confirmed" ? "gui" : "tin");
            if (print_) p.onPrint([saved.id]);
          }}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-4 md:gap-6 md:p-6">
            {import.meta.env.MODE === "gia" && writable && <CarrierSim o={o} />}
            {tab !== "in" && <CarrierRefused o={o} canRead={can(PERM.shipmentRead)} />}
            {tab === "tin" && (
              <Info
                o={o}
                can={can}
                fee={shipment?.fee}
                payLink={items.find((m) => m.text === TEXT_PAY_LINK)}
                onPayLink={() => {
                  act("payLink");
                }}
                onGo={p.onGo}
              />
            )}
            {tab === "in" && <PackTab o={o} hold={pay.hold} />}
            {tab === "gui" && (
              <ShipPanel
                o={o}
                can={can}
                onPrint={() => {
                  p.onPrint([o.id]);
                }}
              />
            )}
            {tab === "lich" && (
              <div className="mx-auto w-full max-w-5xl">
                <History o={o} canNote={writable && can(PERM.orderNote)} />
              </div>
            )}
          </div>
        </div>
      )}
      {tab !== "sua" && full && (writable || print !== false) && (
        <div className="flex shrink-0 gap-2 border-t bg-background p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
          {print}
          {more}
          {primary}
        </div>
      )}
    </>
  );
}

/** Điện thoại: tab đang mở luôn nằm trong tầm nhìn của hàng tab cuộn ngang. */
const showTab = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "nearest", inline: "center" });
};

const TAB =
  "flex-none gap-1.5 px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong";

/** Form sửa: đơn đổi ở chỗ khác thì tự lấy bản mới, trừ khi đang gõ dở (khi đó form báo và chờ bấm). */
function EditTab({
  o,
  hold,
  onDirty,
  onSaved,
}: {
  o: Order;
  hold: string | undefined;
  onDirty: (v: boolean) => void;
  onSaved: (o: Order, print: boolean) => void;
}) {
  const [dirty, setDirty] = useState(false);
  // Mở tab là nhận đơn: lịch trình ghi ai nhận, mỗi người một lần (máy chủ lo). Ghi hỏng thì thôi, không chặn việc sửa.
  const qc = useQueryClient();
  useEffect(() => {
    void claimOrder({ path: { id: o.id }, headers: { "Idempotency-Key": crypto.randomUUID() } }).then((r) =>
      r.error === undefined ? qc.invalidateQueries({ queryKey: timelineKey(o.id) }) : undefined,
    );
  }, [qc, o.id]);
  const [shown, setShown] = useState(o.version);
  if (!dirty && shown !== o.version) setShown(o.version);
  const note = (v: boolean) => {
    setDirty(v);
    onDirty(v);
  };
  return (
    <OrderForm
      key={shown}
      order={o}
      hold={hold}
      onDirty={note}
      onSaved={onSaved}
      onReload={() => {
        note(false);
      }}
    />
  );
}

function Info({
  o,
  can,
  fee,
  payLink,
  onPayLink,
  onGo,
}: {
  o: Order;
  can: (p: string) => boolean;
  fee: number | undefined;
  /** Mục Tạo link thanh toán của menu đơn; không có: đơn không tạo được link. */
  payLink: MenuItem | undefined;
  onPayLink: () => void;
  onGo: (id: string) => void;
}) {
  const link = returnLinkOf(o);
  const qc = useQueryClient();
  const write = useWriteAction(sendAct);
  const save = async (req: { careBy?: string | null; trafficSourceId?: string }, done: string) => {
    const r = await write.run({ kind: "update", id: o.id, req: { version: o.version ?? 0, ...req } });
    if (r.ok) toast.success(done);
    else failToast("Chưa lưu được thay đổi", r.error);
    if (r.ok || isConflict(r.error)) {
      reloadOrder(qc, o.id);
      void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "list") });
    }
  };
  return (
    <div className="grid gap-4 md:gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        {(link.sourceId !== undefined || link.returnOrders.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-muted px-3 py-2.5">
            {link.sourceId !== undefined && (
              <>
                Trả từ đơn:
                <GoOrder id={link.sourceId} code={link.sourceCode ?? ""} onGo={onGo} />
              </>
            )}
            {link.returnOrders.length > 0 && (
              <>
                Đơn khách trả lại hàng:
                {link.returnOrders.map((r) => (
                  <GoOrder key={r.id} id={r.id} code={r.code} onGo={onGo} />
                ))}
              </>
            )}
          </div>
        )}
        <Customer o={o} />
        <Products items={o.items} />
        {!link.isReturn && <OrderShipment o={o} can={can} />}
        {(o.returns ?? []).length > 0 && (
          <Section title="Hàng hoàn, trả hàng" className="flex flex-col gap-3">
            {(o.returns ?? []).map((r) => (
              <div key={r.id} className="flex items-center gap-3">
                <span className="font-semibold tabular-nums">{r.code}</span>
                <span className="text-muted-foreground">{RETURN_KIND_TEXT[r.kind]}</span>
                <span className="ml-auto">
                  <StatusBadge hue={RETURN_HUE[r.status]}>{RETURN_STATUS_TEXT[r.status]}</StatusBadge>
                </span>
              </div>
            ))}
          </Section>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        <OrderDebts orderId={o.id} />
        <Total o={o} fee={fee} payLink={payLink} onPayLink={onPayLink} />
        <Owner o={o} busy={write.pending} onSave={(req, done) => void save(req, done)}>
          {write.message !== null && (
            <p role="alert" className="text-destructive">
              {isConflict(write.error) ? TEXT_CONFLICT : write.message}
            </p>
          )}
        </Owner>
        <History o={o} canNote={o.readOnly !== true && can(PERM.orderNote)} />
      </div>
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/u)
    .slice(-2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

function Customer({ o }: { o: Order }) {
  const { can } = usePerms();
  const a = o.shipAddress;
  const c = o.customer;
  const s = c?.stats;
  const name = c?.fullName ?? a?.name ?? "Khách";
  const where = addressText(a);
  return (
    <Section
      title="Khách hàng"
      aside={
        c !== undefined &&
        can(PERM.customerDetail) && (
          <Button asChild variant="link" className="h-auto p-0">
            <Link to={`/khach/${c.id}`}>Xem hồ sơ</Link>
          </Button>
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 gap-3">
          <Avatar className="size-10">
            <AvatarFallback className="bg-primary-soft font-semibold text-primary-strong">
              {initials(name)}
            </AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col items-start gap-1">
            {c !== undefined && can(PERM.customerDetail) ? (
              <Link to={`/khach/${c.id}`} className="max-w-full truncate font-semibold hover:underline">
                {name}
              </Link>
            ) : (
              <span className="max-w-full truncate font-semibold">{name}</span>
            )}
            {s !== undefined && s.totalSpent > 0 && (
              <span className="text-xs text-muted-foreground">
                Đã mua <Money value={s.totalSpent} />
              </span>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          {a !== undefined && a.phone !== "" && <PhoneLine phone={a.phone} other={a.name === name ? "" : a.name} />}
          <span className={cn("flex gap-2", o.addressComplete === false && "text-destructive")}>
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 break-words">
              {where === "" ? "Chưa có địa chỉ giao" : where}
              {where !== "" && o.addressComplete === false && " (thiếu tỉnh hoặc xã/phường)"}
              <NewAreaLine address={a} />
            </span>
          </span>
          {o.carrierNote !== undefined && o.carrierNote !== "" && (
            <span className="flex gap-2 text-muted-foreground">
              <StickyNote className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0 break-words">Ghi chú in: {o.carrierNote}</span>
            </span>
          )}
        </div>
      </div>
      {s !== undefined && (
        <div className="mt-4">
          <CustomerBar stats={s} />
        </div>
      )}
      <div className="mt-4">
        <LockedItems items={["Nhãn", "Tệp đính kèm", "Nhà mạng"]} />
      </div>
    </Section>
  );
}

/** SĐT người nhận; số đang bị che thì không có liên kết gọi. */
function PhoneLine({ phone, other }: { phone: string; other: string }) {
  const body = (
    <>
      <Phone className="size-4 shrink-0" aria-hidden />
      {displayPhone(phone)}
      {other !== "" && <span className="font-normal text-muted-foreground">· {other}</span>}
    </>
  );
  const look = "flex items-center gap-2 font-medium tabular-nums";
  return isMasked(phone) ? (
    <span className={look}>{body}</span>
  ) : (
    <a href={`tel:${phone}`} className={cn(look, "text-primary-strong hover:underline")}>
      {body}
    </a>
  );
}

function Products({ items }: { items: readonly OrderItem[] }) {
  const qty = items.reduce((n, i) => n + i.qty, 0);
  return (
    <Section
      title="Sản phẩm"
      aside={<span className="text-xs text-muted-foreground">{formatCount(qty)} sản phẩm</span>}
      className="py-0"
    >
      <Table className="-mx-2 w-[calc(100%+1rem)]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Tên</TableHead>
            <TableHead className="text-right max-sm:hidden">Giá bán</TableHead>
            <TableHead className="text-right">SL</TableHead>
            <TableHead className="text-right">Thành tiền</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((it) => (
            <TableRow key={it.id} className="hover:bg-transparent">
              <TableCell className="w-full py-3 whitespace-normal">
                <div className="flex items-center gap-3">
                  <Thumb src={thumbSrc(it.thumbnail)} className="size-12" />
                  <div className="min-w-0">
                    <div className="font-medium">{it.name}</div>
                    <div className="text-xs break-all text-muted-foreground">
                      {it.sku}
                      <span className="sm:hidden">
                        {" · "}
                        <Money value={it.unitPrice} />
                      </span>
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="text-right text-muted-foreground tabular-nums max-sm:hidden">
                <Money value={it.unitPrice} />
              </TableCell>
              <TableCell
                className={cn("text-right tabular-nums", it.qty > 1 ? "font-semibold" : "text-muted-foreground")}
              >
                {formatCount(it.qty)}
              </TableCell>
              <TableCell className="text-right">
                <Money value={it.unitPrice * it.qty - (it.lineDiscount ?? 0)} className="font-semibold" />
                {(it.lineDiscount ?? 0) > 0 && (
                  <div className="text-xs text-st-orange-fg">
                    giảm <Money value={it.lineDiscount ?? 0} />
                  </div>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

function Total({
  o,
  fee,
  payLink,
  onPayLink,
}: {
  o: Order;
  fee: number | undefined;
  payLink: MenuItem | undefined;
  onPayLink: () => void;
}) {
  const discount = o.discountTotal ?? 0;
  // discountTotal gồm cả tiền của mã: tách ra để không ghi giảm giá sản phẩm thành của mã.
  const coupon = o.couponDiscount ?? 0;
  // discountTotal cũng gồm tiền giảm do tiêu điểm.
  const points = orderPoints(o);
  const { deposit, bankTransfer, other, extra } = prepaidShown(o.prepaidTotal ?? 0, o.prepaid ?? NO_PREPAID);
  const rows = [
    { k: "Tiền hàng", v: o.subtotal },
    {
      k: "Chiết khấu",
      v: coupon + points.discount - discount,
      sale: true,
      hide: discount === coupon + points.discount,
    },
    { k: `Mã giảm giá ${o.couponCode ?? ""}`, v: -coupon, sale: true, hide: coupon === 0 },
    { k: `Tiêu ${formatCount(points.redeemed)} điểm`, v: -points.discount, sale: true, hide: points.discount === 0 },
    { k: "Phí ship báo khách", v: o.shippingFee },
    { k: "Tiền đặt cọc", v: -deposit, hide: deposit === 0 },
    { k: "Tiền chuyển khoản", v: -bankTransfer, hide: bankTransfer === 0 },
    { k: "Đã trả trước", v: -other, hide: other === 0 },
  ].filter((r) => r.hide !== true);
  return (
    <Section title="Thu người nhận" className="flex flex-col gap-3">
      <Money
        value={o.collectAmount ?? o.codAmount}
        className="text-big font-bold tracking-tight [&>span]:ml-1 [&>span]:text-base"
      />
      <Separator />
      <dl className="flex flex-col gap-2">
        {rows.map(({ k, v, sale }) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="min-w-0 truncate text-muted-foreground">{k}</dt>
            <dd className={cn(sale === true && "text-st-orange-fg")}>
              <Money value={v} />
            </dd>
          </div>
        ))}
        {/* Tiền hãng trả về shop: thu của khách trừ cước. */}
        {fee !== undefined && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">Trả người gửi</dt>
            <dd>
              <Money value={o.codAmount - fee} />
            </dd>
          </div>
        )}
      </dl>
      {extra > 0 && (
        <p className="text-small text-st-amber-fg">
          Khách đã trả thêm {formatMoney(extra)}. Số này không trừ vào tiền thu người nhận, nằm ở Cần hoàn khách.
        </p>
      )}
      {points.earned > 0 && (
        <p className="text-small text-muted-foreground">Đã cộng {formatCount(points.earned)} điểm cho khách</p>
      )}
      <OrderInvoiceFact orderId={o.id} />
      <PayAttemptBlock o={o} />
      {payLink !== undefined && <PayLinkButton o={o} item={payLink} onOpen={onPayLink} />}
      <LockedItems items={["Sửa COD"]} />
    </Section>
  );
}

const CHANNEL_TEXT: Readonly<Record<string, string>> = {
  manual: "Nhân viên tạo",
  web: "Website",
  facebook: "Facebook",
  zalo: "Zalo",
  store: "Cửa hàng",
};

function Owner({
  o,
  busy,
  onSave,
  children,
}: {
  o: Order;
  busy: boolean;
  onSave: (req: { careBy?: string | null; trafficSourceId?: string }, done: string) => void;
  children: ReactNode;
}) {
  const { can, userId } = usePerms();
  const sources = useSources();
  const staff = useStaff();
  const people = new Map<string, string>();
  if (o.careBy !== undefined) people.set(o.careBy.id, o.careBy.name);
  for (const u of staff) people.set(u.id, u.name);
  if (userId !== "" && !people.has(userId)) people.set(userId, "Tôi");
  const edit = o.readOnly !== true && can(PERM.orderUpdate);
  return (
    <Section title="Thông tin" className="flex flex-col gap-4">
      <dl className="flex flex-col gap-2">
        {[
          { k: "Cửa hàng", v: "ELIMAZ" },
          { k: "Kênh", v: CHANNEL_TEXT[o.channel ?? ""] ?? o.channel ?? "" },
          { k: "Người tạo", v: creatorText(o) },
          { k: "Giờ tạo", v: formatDateTime(o.createdAt) },
        ].map(({ k, v }) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
      {edit ? (
        <>
          <PickField
            label="Nhân viên bán hàng"
            empty="Chưa giao ai"
            value={o.careBy?.id ?? ""}
            options={[
              ...[...people].map(([id, name]) => ({ id, name })),
              ...(o.careBy === undefined ? [] : [{ id: NO_STAFF, name: "Chưa giao ai" }]),
            ]}
            disabled={busy || o.editScope?.careBy !== true}
            onChange={(careBy) => {
              onSave({ careBy: careBy === NO_STAFF ? null : careBy }, "Đã đổi nhân viên bán hàng");
            }}
          />
          <PickField
            label="Nguồn đơn hàng"
            empty="Chưa có"
            value={o.trafficSourceId ?? ""}
            options={sources.items.filter((s) => s.active || s.id === o.trafficSourceId)}
            disabled={busy || o.editScope?.trafficSource !== true}
            onChange={(trafficSourceId) => {
              onSave({ trafficSourceId }, "Đã đổi nguồn đơn hàng");
            }}
          />
        </>
      ) : (
        <dl className="flex flex-col gap-2">
          {[
            { k: "Nhân viên bán hàng", v: o.careBy?.name ?? "Chưa giao ai" },
            { k: "Nguồn đơn hàng", v: sources.items.find((s) => s.id === o.trafficSourceId)?.name ?? "Chưa có" },
          ].map(({ k, v }) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
      <LockedItems items={["Đổi kho", "Gửi lại email"]} />
    </Section>
  );
}

/** Đơn web do tài khoản dịch vụ tạo: không có người tạo, hoặc tên rỗng. */
function creatorText(o: Order): string {
  const name = o.createdBy?.name ?? "";
  return name === "" && o.channel === "web" ? "Khách đặt trên web" : name;
}

// Ghi chú đang gõ dở của từng đơn, giữ trong bộ nhớ tab để đóng nhầm hay sang đơn khác không mất.
const drafts = new Map<string, string>();

function History({ o, canNote }: { o: Order; canNote: boolean }) {
  const { can } = usePerms();
  const [journey, setJourney] = useState(false);
  const shipmentId = o.currentShipmentId;
  const qc = useQueryClient();
  const [text, setText] = useState(() => drafts.get(o.id) ?? "");
  const timeline = useTimeline(o.id);
  // Hãng báo chặng mới chỉ có báo hiệu của vận đơn: lịch trình đọc lại cùng lúc với hành trình.
  useEffect(
    () =>
      subscribeChanged(qc, (e) => {
        if (e.topic === SHIPMENT_TOPIC && e.entity.id === shipmentId) {
          void qc.invalidateQueries({ queryKey: timelineKey(o.id) });
        }
      }),
    [qc, o.id, shipmentId],
  );
  const note = useWriteAction((key, b: { id: string; body: string }) =>
    unwrap(addOrderNote({ path: { id: b.id }, body: { body: b.body }, headers: { "Idempotency-Key": key } })),
  );
  const write = (v: string) => {
    setText(v);
    if (v.trim() === "") drafts.delete(o.id);
    else drafts.set(o.id, v);
  };
  const add = async () => {
    const r = await note.run({ id: o.id, body: text.trim() });
    if (!r.ok) {
      failToast("Chưa thêm được ghi chú", r.error);
      return;
    }
    write("");
    toast.success("Đã thêm ghi chú");
    void qc.invalidateQueries({ queryKey: timelineKey(o.id) });
  };
  const list = historyRows(timeline.data?.items ?? []);
  return (
    <Section
      title="Lịch trình"
      className="flex flex-col gap-4"
      aside={
        shipmentId !== undefined &&
        can(PERM.shipmentRead) && (
          <Button
            variant="link"
            className="h-auto p-0"
            onClick={() => {
              setJourney(true);
            }}
          >
            Xem hành trình đơn
          </Button>
        )
      }
    >
      {canNote && (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label="Thêm ghi chú"
            placeholder="Ghi chú nội bộ, chỉ nhân viên shop đọc được"
            rows={2}
            maxLength={2000}
            disabled={note.pending}
            value={text}
            onChange={(e) => {
              write(e.target.value);
            }}
          />
          {note.message !== null && <p className="text-destructive">{note.message}</p>}
          {text.trim() !== "" && (
            <Button className="self-end" disabled={note.pending} onClick={() => void add()}>
              {note.pending && <Spinner />}
              Thêm ghi chú
            </Button>
          )}
        </div>
      )}
      {timeline.isPending ? (
        <LoadingLines />
      ) : timeline.isError ? (
        <ErrorBlock error={timeline.error} what="lịch sử" onRetry={() => void timeline.refetch()} />
      ) : list.length === 0 ? (
        <p className="text-muted-foreground">Chưa có hoạt động.</p>
      ) : (
        <Steps
          items={list.map((r) => ({
            key: `${r.item.kind}-${r.item.refId}-${r.item.at}`,
            title: r.action,
            meta: `${r.who} · ${formatDateTime(r.item.at)}`,
            ...(r.change === null && r.detail === null
              ? {}
              : {
                  body: (
                    <>
                      {r.change}
                      {r.detail !== null && <span className="block text-xs text-foreground-mid">{r.detail}</span>}
                    </>
                  ),
                }),
          }))}
        />
      )}
      {journey && shipmentId !== undefined && (
        <Journey
          o={o}
          shipmentId={shipmentId}
          onClose={() => {
            setJourney(false);
          }}
        />
      )}
    </Section>
  );
}
