// Chi tiết đơn ở khung phải của /don (?mo=<id>) theo mẫu đã chốt 19/12 (khung1812 man=don719); logic chuyển từ
// OrderDetail cũ (M2-28, HV16–HV24). Nút hiện theo trạng thái đơn, editScope và quyền; máy chủ vẫn chặn. Đổi trạng thái
// và sửa gửi version đã đọc; 409 version_conflict → đọc lại đơn và câu báo, không tự ghi đè. Làm xong bước chính (xác
// nhận, duyệt) thì sang đơn kế của trang (C2).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import {
  addOrderNote,
  cancelOrder,
  listStaff,
  type CancelOrderRequest,
  type Order,
  type OrderItem,
  type TimelineItem,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import {
  Clamp,
  Code,
  ErrorBlock,
  ForbiddenBlock,
  FormDialog,
  LoadingLines,
  LongText,
  Money,
  Num,
  OneLine,
  ORDER_HUE,
  Phone,
  Section,
  StatusBadge,
  Thumb,
} from "../../shared/khung";
import {
  CANCEL_REASON_TEXT,
  FIELD_TEXT,
  PENDING_REASON_TEXT,
  STAFF_CANCEL_REASONS,
  STATUS_TEXT,
  historyReasonText,
  rowChip,
  type StaffCancelReason,
} from "./labels";
import { thumbSrc } from "./listRules";
import { sendAct, type Act } from "./orderActions";
import { reloadOrder, timelineKey, useOrder, useOrderSettings, usePerms, useSources, useTimeline } from "./orderData";
import { nextStep } from "./orderStep";
import { PaymentsBlock, RefundsBlock } from "./OrderMoney";
import { CreateReturnDialog, ReturnsBlock, useReturns } from "./OrderReturns";
import { ShippingBlock } from "./OrderShipping";
import { StepBar } from "./StepBar";

export const TEXT_CONFLICT = "Đơn vừa đổi ở chỗ khác; khung đã đọc lại bản mới, kiểm rồi bấm lại.";

const timeText = (iso: string) => shortTime(iso).replace(" ", " · ");
const textOf = (m: Readonly<Record<string, string>>, k: string | undefined) =>
  k !== undefined && Object.hasOwn(m, k) ? (m[k] ?? "") : "";

type Perms = ReturnType<typeof usePerms>;

export function OrderPanel({
  id,
  onDirty,
  onStepDone,
}: {
  id: string;
  onDirty: (d: boolean) => void;
  onStepDone: (id: string) => void;
}) {
  const order = useOrder(id);
  if (order.isPending) return <LoadingLines className="p-5" />;
  if (order.isError) {
    const e = order.error;
    if (e instanceof ApiError && e.status === 403) return <ForbiddenBlock what="đơn này" />;
    return (
      <ErrorBlock
        what={e instanceof ApiError && e.status === 404 ? "đơn (đơn không còn hoặc đã gộp)" : "đơn"}
        requestId={e instanceof ApiError ? e.requestId : undefined}
        onRetry={() => void order.refetch()}
      />
    );
  }
  return <OrderView key={order.data.id} o={order.data} onDirty={onDirty} onStepDone={onStepDone} />;
}

function OrderView({
  o,
  onDirty,
  onStepDone,
}: {
  o: Order;
  onDirty: (d: boolean) => void;
  onStepDone: (id: string) => void;
}) {
  const qc = useQueryClient();
  const perms = usePerms();
  const { can } = perms;
  const sources = useSources();
  const [dialog, setDialog] = useState<"cancel" | "care" | "source" | "return" | null>(null);
  const returns = useReturns(o);
  const act = useWriteAction(sendAct);
  const version = o.version ?? 0;
  const label = o.label ?? "new";
  const st = o.status;
  const pr = o.pendingReason;
  const scope = o.editScope;
  const waitsApproval = pr === "discount_approval";

  const run = async (a: Act, stepDone = false) => {
    const r = await act.run(a);
    if (r.ok) {
      reloadOrder(qc, o.id);
      if (stepDone) onStepDone(o.id);
    } else if (r.error instanceof ApiError && r.error.code === "version_conflict") reloadOrder(qc, o.id);
    return r.ok;
  };

  const step = nextStep(o, can);
  const canPending = st === "new" && can("order.confirm");
  const waiting = pr === "awaiting_customer" || pr === "out_of_stock";
  const canCancel = (st === "draft" || st === "new" || st === "confirmed") && can("order.cancel");
  const conflict = act.error instanceof ApiError && act.error.code === "version_conflict";
  const channel = o.channel === "manual" ? "Nhập tay" : (o.channel ?? "");
  const meta = [
    `Tạo ${timeText(o.createdAt)}${o.createdBy === undefined ? "" : ` bởi ${o.createdBy.name}`}`,
    o.trafficSourceId === undefined ? "" : `Nguồn ${sources.nameOf(o.trafficSourceId)}`,
    channel,
  ].filter((x) => x !== "" && x !== "Nguồn ");
  const chip = rowChip({ ...o, label });

  return (
    <div className="@container flex min-w-0 flex-col gap-4 p-4 lg:p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="font-mono text-lg font-semibold">{o.code}</h2>
          <StatusBadge hue={ORDER_HUE[label]}>{chip.text}</StatusBadge>
          {o.duplicateSuspect === true && <StatusBadge hue="red">Nghi trùng</StatusBadge>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {st === "delivered" && can("order.return") && (
              <Button
                className="h-ctl"
                disabled={returns.items === null}
                title={returns.items === null ? "Đang tải phiếu trả" : undefined}
                onClick={() => {
                  setDialog("return");
                }}
              >
                Tạo phiếu trả/đổi
              </Button>
            )}
            {step !== null && (
              <Button
                className="h-ctl"
                disabled={act.pending || step.kind === "blocked"}
                onClick={() => {
                  if (step.kind !== "blocked") void run({ kind: step.kind, id: o.id, version }, true);
                }}
              >
                {act.pending && <Spinner />}
                {act.pending ? "Đang xác nhận…" : step.kind === "confirm" ? "Xác nhận đơn" : step.text}
              </Button>
            )}
            {(canPending || canCancel) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-ctl" aria-label="Thêm">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canPending && (
                    <DropdownMenuItem
                      disabled={waitsApproval || act.pending}
                      onSelect={() =>
                        void run(
                          waiting
                            ? { kind: "pending", id: o.id, version }
                            : { kind: "pending", id: o.id, version, reason: "awaiting_customer" },
                        )
                      }
                    >
                      {waiting ? "Bỏ chờ" : "Chờ khách"}
                    </DropdownMenuItem>
                  )}
                  {canCancel && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => {
                          setDialog("cancel");
                        }}
                      >
                        Hủy đơn
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
        <OneLine text={meta.join(" · ")} className="text-sm text-muted-foreground" />
        {step?.kind === "blocked" && <p className="text-sm text-muted-foreground">{step.why}</p>}
        {perms.loaded && step === null && (st === "draft" || st === "new") && !can("order.confirm") && (
          <p className="text-sm text-muted-foreground">Cần quyền xác nhận đơn</p>
        )}
      </div>
      <StepBar label={label} />
      {waitsApproval && (
        <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
          <AlertDescription className="text-st-amber-fg">
            Giảm tay vượt mức của shop, cần Chủ hoặc Quản lý duyệt.
          </AlertDescription>
        </Alert>
      )}
      {act.message !== null && (
        <Alert variant="destructive">
          <AlertDescription>{conflict ? TEXT_CONFLICT : act.message}</AlertDescription>
        </Alert>
      )}
      <div className="grid min-w-0 gap-4 @4xl:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Products items={o.items} />
          <ShippingBlock o={o} can={can} />
          <Payment o={o} />
          {can("cash.payments.record") && <PaymentsBlock o={o} />}
          {can("cash.cod.read") && <RefundsBlock o={o} can={can} />}
          <ReturnsBlock o={o} returns={returns.items} error={returns.error} can={can} />
          <Activity o={o} canNote={can("order.update")} onDirty={onDirty} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Customer o={o} />
          <ShipTo o={o} />
          <Owner
            o={o}
            sourceName={sources.nameOf(o.trafficSourceId)}
            canCare={can("order.update") && scope?.careBy === true}
            canSource={can("order.update") && scope?.trafficSource === true}
            onChange={setDialog}
          />
        </div>
      </div>
      {dialog === "return" && returns.items !== null && (
        <CreateReturnDialog
          o={o}
          returns={returns.items}
          canExchange={can("order.create")}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {dialog === "cancel" && (
        <CancelDialog
          o={o}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {(dialog === "care" || dialog === "source") && (
        <OwnerDialog
          o={o}
          kind={dialog}
          perms={perms}
          sources={sources.items.filter((s) => s.active || s.id === o.trafficSourceId)}
          busy={act.pending}
          error={act.message ?? undefined}
          onSave={async (v) => {
            const ok = await run({
              kind: "update",
              id: o.id,
              req: { version, ...(dialog === "care" ? { careBy: v } : { trafficSourceId: v }) },
            });
            if (ok) setDialog(null);
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

function Products({ items }: { items: readonly OrderItem[] }) {
  const [open, setOpen] = useState(false);
  const head = items.slice(0, 3);
  const rest = items.slice(3);
  const qty = items.reduce((s, i) => s + i.qty, 0);
  const line = (it: OrderItem) => (
    <li key={it.id} className="flex min-w-0 items-start gap-3 py-2.5 first:pt-0 last:pb-0">
      <Thumb src={thumbSrc(it.thumbnail)} alt={it.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Clamp text={it.name} className="text-sm" />
        <span className="flex min-w-0 gap-1 text-xs text-muted-foreground">
          <Code cut>{it.sku}</Code>
          <span className="shrink-0">
            · SL <Num value={it.qty} />
          </span>
        </span>
      </div>
      <Money value={it.netAmount + (it.allocatedOrderDiscount ?? 0)} className="shrink-0 text-sm" />
    </li>
  );
  return (
    <Section
      title="Sản phẩm"
      aside={
        <span className="text-xs text-muted-foreground">
          {items.length} dòng · {qty} món
        </span>
      }
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        <ul className="flex flex-col divide-y">{head.map(line)}</ul>
        <CollapsibleContent>
          <ul className="flex flex-col divide-y border-t">{rest.map(line)}</ul>
        </CollapsibleContent>
        {rest.length > 0 && (
          <CollapsibleTrigger asChild>
            <Button variant="link" size="sm" className="mt-1 px-0">
              {open ? "Thu gọn" : `Xem thêm ${String(rest.length)} món`}
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          </CollapsibleTrigger>
        )}
      </Collapsible>
    </Section>
  );
}

const pct = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

function Payment({ o }: { o: Order }) {
  const settings = useOrderSettings(o.pendingReason === "discount_approval");
  const discount = o.discountTotal ?? 0;
  const manual = (o.lineDiscountTotal ?? 0) + (o.orderDiscount ?? 0);
  const prepaid = o.prepaidTotal ?? 0;
  const row = (t: string, v: number, strong = false) => (
    <>
      <dt className={strong ? "font-semibold" : "text-muted-foreground"}>{t}</dt>
      <dd className={cn("text-right", strong && "font-semibold")}>
        <Money value={v} />
      </dd>
    </>
  );
  const limit = settings.data?.discountApprovalThresholdBp;
  return (
    <Section title="Thanh toán">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
        {row("Tạm tính", o.subtotal)}
        {discount > 0 && row(o.couponCode === undefined ? "Giảm giá đơn" : `Giảm giá (mã ${o.couponCode})`, -discount)}
        {row("Phí ship khách trả", o.shippingFee)}
        {row("Tổng", o.grandTotal, true)}
        {prepaid > 0 && row("Đã trả trước", -prepaid)}
        {row("Thu hộ (COD)", o.codAmount, true)}
      </dl>
      {o.pendingReason === "discount_approval" && o.subtotal > 0 && (
        <p className="mt-2 text-xs text-st-amber-fg">
          Giảm tay {pct.format((manual / o.subtotal) * 100)}%
          {limit === undefined ? "" : ` · vượt mức ${pct.format(limit / 100)}% của shop`} (<Money value={manual} />)
        </p>
      )}
    </Section>
  );
}

function Customer({ o }: { o: Order }) {
  const c = o.customer;
  const s = c?.stats;
  const all = s?.orderCount ?? 0;
  const back = s?.returnedCount ?? 0;
  const risky = (s?.returnRateBp ?? 0) >= 3000 && back > 0;
  return (
    <Section
      title="Khách"
      aside={
        c !== undefined && (
          <Button variant="link" size="sm" className="h-auto px-0" asChild>
            <a href={`/khach/${c.id}`}>Hồ sơ</a>
          </Button>
        )
      }
    >
      <div className="flex min-w-0 flex-col gap-3 text-sm">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Clamp text={c?.fullName ?? o.shipAddress?.name ?? "Khách"} className="font-medium" />
            {risky ? (
              <StatusBadge hue="amber">Hay hoàn</StatusBadge>
            ) : (
              back > 0 && <StatusBadge hue="gray">Có hoàn</StatusBadge>
            )}
          </div>
          <span className="flex min-w-0 gap-1 text-xs text-muted-foreground">
            {c !== undefined && <Code cut>{c.code}</Code>}
            {o.shipAddress !== undefined && (
              <>
                <span className="shrink-0">·</span> <Phone value={o.shipAddress.phone} className="shrink-0" />
              </>
            )}
          </span>
        </div>
        {s !== undefined && (
          <>
            <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted/60 p-2 text-center">
              <div>
                <dt className="text-xs text-muted-foreground">Đơn</dt>
                <dd className="font-semibold">
                  <Num value={all} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Hoàn</dt>
                <dd className="font-semibold">
                  <Num value={back} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Tỷ lệ hoàn</dt>
                <dd className={cn("font-semibold", risky && "text-st-amber-fg")}>
                  {all === 0 ? "—" : `${pct.format(s.returnRateBp / 100)}%`}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              {all === 0 ? (
                "Khách mới, chưa có đơn nào."
              ) : (
                <>
                  Đã chi <Money value={s.totalSpent} />
                  {s.lastOrderAt !== undefined && ` · mua gần nhất ${shortTime(s.lastOrderAt).split(" ")[1] ?? ""}`}
                </>
              )}
            </p>
          </>
        )}
      </div>
    </Section>
  );
}

// Nút "Sửa đơn", "Sửa" địa chỉ của mẫu chờ trang sửa đơn (Task 722); chưa có trang thì không vẽ nút.
function ShipTo({ o }: { o: Order }) {
  const a = o.shipAddress;
  const where =
    a === undefined ? "" : [a.line, a.wardName, a.provinceName].filter((x) => x !== undefined && x !== "").join(", ");
  return (
    <Section title="Giao tới">
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        {a !== undefined && (
          <span className="flex min-w-0 gap-1">
            <OneLine text={a.name} className="font-medium" /> · <Phone value={a.phone} />
          </span>
        )}
        {where === "" || o.addressComplete === false ? (
          <span className="text-destructive">
            {where === "" ? "Chưa có địa chỉ giao." : `${where} (thiếu tỉnh, xã/phường)`}
          </span>
        ) : (
          <LongText text={where} className="text-muted-foreground" />
        )}
        {o.carrierNote !== undefined && o.carrierNote !== "" && (
          <div className="mt-1 flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Ghi chú cho hãng</span>
            <LongText text={o.carrierNote} />
          </div>
        )}
      </div>
    </Section>
  );
}

function Owner({
  o,
  sourceName,
  canCare,
  canSource,
  onChange,
}: {
  o: Order;
  sourceName: string;
  canCare: boolean;
  canSource: boolean;
  onChange: (k: "care" | "source") => void;
}) {
  const line = (t: string, v: string, empty: string, can: boolean, k: "care" | "source") => (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-20 shrink-0 text-muted-foreground">{t}</span>
      <OneLine
        text={v === "" ? empty : v}
        className={cn("flex-1", v === "" ? "text-muted-foreground" : "font-medium")}
      />
      {can && (
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0"
          aria-label={`Đổi ${t.toLowerCase()}`}
          onClick={() => {
            onChange(k);
          }}
        >
          Đổi
        </Button>
      )}
    </div>
  );
  return (
    <Section title="Phụ trách, nguồn">
      <div className="flex min-w-0 flex-col gap-2 text-sm">
        {line("Phụ trách", o.careBy?.name ?? "", "Chưa giao ai", canCare, "care")}
        {line("Nguồn", sourceName, "Chưa có", canSource, "source")}
      </div>
    </Section>
  );
}

function OwnerDialog({
  o,
  kind,
  perms,
  sources,
  busy,
  error,
  onSave,
  onClose,
}: {
  o: Order;
  kind: "care" | "source";
  perms: Perms;
  sources: readonly { id: string; name: string }[];
  busy: boolean;
  error?: string;
  onSave: (v: string) => Promise<void>;
  onClose: () => void;
}) {
  const [v, setV] = useState(kind === "care" ? (o.careBy?.id ?? "") : (o.trafficSourceId ?? ""));
  const staff = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: kind === "care" && perms.can("identity.users.manage"),
    queryFn: () => unwrap(listStaff()),
  });
  const options =
    kind === "source"
      ? sources
      : [
          ...(o.careBy === undefined ? [] : [o.careBy]),
          ...(perms.userId !== "" && perms.userId !== o.careBy?.id ? [{ id: perms.userId, name: "Tôi" }] : []),
          ...(staff.data ?? [])
            .filter((u) => u.status === "active" && u.id !== o.careBy?.id && u.id !== perms.userId)
            .map((u) => ({ id: u.id, name: u.displayName })),
        ];
  const title = kind === "care" ? "Người phụ trách" : "Nguồn đơn";
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={`Đổi ${title.toLowerCase()}`}
      submitLabel="Lưu"
      busy={busy}
      error={error}
      dirty={v !== (kind === "care" ? (o.careBy?.id ?? "") : (o.trafficSourceId ?? ""))}
      onSubmit={() => {
        if (v !== "") void onSave(v);
      }}
    >
      <Field>
        <FieldLabel>{title}</FieldLabel>
        <Select value={v} onValueChange={setV}>
          <SelectTrigger aria-label={title}>
            <SelectValue placeholder="Chọn" />
          </SelectTrigger>
          <SelectContent>
            {options.map((x) => (
              <SelectItem key={x.id} value={x.id}>
                {x.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </FormDialog>
  );
}

function CancelDialog({ o, onClose }: { o: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const shipped = o.currentShipmentId !== undefined;
  const [reason, setReason] = useState<StaffCancelReason>("customer_changed_mind");
  const [note, setNote] = useState("");
  const write = useWriteAction((key, b: { id: string; req: CancelOrderRequest }) =>
    unwrap(cancelOrder({ path: { id: b.id }, body: b.req, headers: { "Idempotency-Key": key } })),
  );
  const submit = async () => {
    const n = note.trim();
    const r = await write.run({ id: o.id, req: { version: o.version ?? 0, reason, ...(n === "" ? {} : { note: n }) } });
    if (r.ok) {
      reloadOrder(qc, o.id);
      onClose();
    } else if (r.error instanceof ApiError && r.error.code === "version_conflict") reloadOrder(qc, o.id);
  };
  return (
    <FormDialog
      open
      onOpenChange={(x) => {
        if (!x) onClose();
      }}
      title={shipped ? `Yêu cầu hủy ${o.code}?` : `Hủy đơn ${o.code}?`}
      description={
        shipped
          ? 'Đơn đã gửi hãng. Đơn sẽ thành "Đang yêu cầu hủy"; hàng chưa trả về kho cho tới khi hãng xác nhận hủy. Hãng từ chối thì đơn quay lại "Đã xác nhận".'
          : `Hàng của đơn trả về có thể bán ngay. ${
              o.couponCode === undefined || o.couponCode === ""
                ? "Đơn không dùng mã giảm giá."
                : `Mã ${o.couponCode} được trả lượt nếu mã cho phép.`
            }`
      }
      submitLabel={shipped ? "Gửi yêu cầu hủy" : "Hủy đơn"}
      danger
      busy={write.pending}
      error={
        write.error instanceof ApiError && write.error.code === "version_conflict"
          ? TEXT_CONFLICT
          : (write.message ?? undefined)
      }
      onSubmit={() => void submit()}
    >
      <Field>
        <FieldLabel>Lý do hủy</FieldLabel>
        <RadioGroup
          value={reason}
          onValueChange={(v) => {
            const r = STAFF_CANCEL_REASONS.find((x) => x === v);
            if (r !== undefined) setReason(r);
          }}
        >
          {STAFF_CANCEL_REASONS.map((r) => (
            <div key={r} className="flex items-center gap-2">
              <RadioGroupItem value={r} id={`huy-${r}`} />
              <Label htmlFor={`huy-${r}`} className="font-normal">
                {CANCEL_REASON_TEXT[r]}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </Field>
      <Field>
        <FieldLabel htmlFor="huy-ghi-chu">Ghi chú</FieldLabel>
        <Textarea
          id="huy-ghi-chu"
          placeholder="Không bắt buộc"
          maxLength={500}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </Field>
    </FormDialog>
  );
}

function statusTitle(s: Readonly<Record<string, string>>): string {
  const to = textOf(STATUS_TEXT, s.to);
  const pending = textOf(PENDING_REASON_TEXT, s.toPending);
  if (s.from === undefined) return pending === "" ? `Tạo đơn → ${to}` : `Tạo đơn → ${to} · ${pending}`;
  if (s.from === s.to) return pending === "" ? "Bỏ lý do chờ" : `Chờ: ${pending}`;
  const from = textOf(STATUS_TEXT, s.from);
  return pending === "" ? `${from} → ${to}` : `${from} → ${to} · ${pending}`;
}

/** Một dòng hoạt động; loại lạ (máy chủ thêm sau) → null, không vẽ. */
function eventOf(t: TimelineItem): { title: string; detail: string | null } | null {
  const s = t.summary ?? {};
  if (t.kind === "status") return { title: statusTitle(s), detail: historyReasonText(s.reason) };
  if (t.kind === "edit") {
    const fields = Object.keys(FIELD_TEXT).filter((k) => s[k] !== undefined);
    return {
      title: "Sửa đơn",
      detail: fields.length === 0 ? null : fields.map((k) => `${FIELD_TEXT[k] ?? k}: đã đổi`).join(" · "),
    };
  }
  if (t.kind === "note") return { title: "Ghi chú nội bộ", detail: t.note ?? null };
  return null;
}

function Activity({ o, canNote, onDirty }: { o: Order; canNote: boolean; onDirty: (d: boolean) => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [only, setOnly] = useState("all");
  const timeline = useTimeline(o.id);
  const note = useWriteAction((key, b: { id: string; body: string }) =>
    unwrap(addOrderNote({ path: { id: b.id }, body: { body: b.body }, headers: { "Idempotency-Key": key } })),
  );
  const items = timeline.data?.items ?? [];
  const notes = items.filter((x) => x.kind === "note");
  const list = (only === "note" ? notes : items).flatMap((t) => {
    const e = eventOf(t);
    return e === null ? [] : [{ t, ...e }];
  });
  const add = async () => {
    const r = await note.run({ id: o.id, body: text.trim() });
    if (!r.ok) return;
    setText("");
    onDirty(false);
    void qc.invalidateQueries({ queryKey: timelineKey(o.id) });
  };
  return (
    <Section
      title="Hoạt động"
      aside={
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={only}
          onValueChange={(v) => {
            if (v !== "") setOnly(v);
          }}
          aria-label="Lọc hoạt động"
        >
          <ToggleGroupItem value="all">Tất cả</ToggleGroupItem>
          <ToggleGroupItem value="note">Ghi chú {notes.length}</ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        {canNote && (
          <>
            <Label htmlFor={`ghi-chu-${o.id}`} className="sr-only">
              Thêm ghi chú
            </Label>
            <Textarea
              id={`ghi-chu-${o.id}`}
              value={text}
              rows={2}
              maxLength={2000}
              disabled={note.pending}
              placeholder="Thêm ghi chú nội bộ (không gửi hãng)…"
              onChange={(e) => {
                setText(e.target.value);
                onDirty(e.target.value.trim() !== "");
              }}
            />
            {note.message !== null && <p className="text-sm text-destructive">{note.message}</p>}
            {text.trim() !== "" && (
              <Button size="sm" className="self-end" disabled={note.pending} onClick={() => void add()}>
                {note.pending && <Spinner />}
                Thêm ghi chú
              </Button>
            )}
          </>
        )}
        {timeline.isPending ? (
          <LoadingLines />
        ) : timeline.isError ? (
          <ErrorBlock what="hoạt động" onRetry={() => void timeline.refetch()} />
        ) : list.length === 0 ? (
          <p className="text-sm text-muted-foreground">{only === "note" ? "Chưa có ghi chú." : "Chưa có hoạt động."}</p>
        ) : (
          <ol className="flex flex-col gap-3 border-l pl-4">
            {list.map(({ t, title, detail }) => (
              <li key={`${t.kind}-${t.refId}-${t.at}`} className="flex min-w-0 flex-col gap-0.5 text-sm">
                <span className="text-xs text-muted-foreground tabular-nums">{timeText(t.at)}</span>
                <span>
                  <span className="font-medium">{title}</span>
                  {t.actor !== undefined && <span className="text-muted-foreground"> · {t.actor.name}</span>}
                </span>
                {detail !== null && <LongText text={detail} className="text-muted-foreground" />}
              </li>
            ))}
          </ol>
        )}
      </div>
    </Section>
  );
}
