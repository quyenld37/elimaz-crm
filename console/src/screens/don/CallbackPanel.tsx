// Ngăn Ghi kết quả của một việc gọi lại (docs/plan/giao-hang.md việc 2): SĐT, hàng, tiền thu hộ, địa chỉ, các lần đã
// gọi, rồi năm kết quả. Đang ghi thì khóa cả ngăn; người khác vừa ghi thì tải bản mới, chữ đang gõ còn nguyên.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Phone } from "lucide-react";
import { toast } from "sonner";
import {
  listCallbackTaskCalls,
  listCallbackTasks,
  listShipmentAddressChanges,
  recordCallbackOutcome,
  type CallbackTask,
  type Order,
  type RecordCallbackOutcomeRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  DateTimeField,
  ErrorBlock,
  Fact,
  LoadingLines,
  Money,
  PERM,
  PopupError,
  TextField,
  Thumb,
  displayPhone,
  formatDateTime,
  isConflict,
  keepOnToast,
  thumbSrc,
  toKey,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { AddressArea } from "../../shared/AddressArea";
import { addressText } from "../../shared/address";
import { isMasked } from "../../shared/phone";
import {
  CALLBACK_TOPIC,
  NOTE_MAX,
  OUTCOMES,
  callBody,
  callErrors,
  hasTime,
  isOpen,
  mustTellAddress,
  mustTellCarrier,
  outcomeText,
  telHref,
  type CallForm,
} from "./callbackRules";
import { reloadOrder, useOrder } from "./orderData";

const CALLS = 20;

/** Bản mới nhất của việc đang mở; undefined: việc đã đóng. Máy chủ không có lệnh đọc một việc, nên tìm theo hạn gọi. */
async function freshTask(t: CallbackTask): Promise<CallbackTask | undefined> {
  const dueBefore = new Date(Date.parse(t.dueAt) + 1_000).toISOString();
  let cursor: string | undefined;
  do {
    const p = await unwrap(
      listCallbackTasks({ query: { dueBefore, limit: 100, ...(cursor === undefined ? {} : { cursor }) } }),
    );
    const hit = p.items.find((x) => x.id === t.id);
    if (hit !== undefined) return hit;
    cursor = p.nextCursor;
  } while (cursor !== undefined && cursor !== "");
  return undefined;
}

export function CallbackPanel({
  task,
  onOpenOrder,
  onClose,
}: {
  task: CallbackTask;
  onOpenOrder: (id: string) => void;
  onClose: () => void;
}) {
  const phone = useIsMobile();
  const leave = useLeaveGuard("Kết quả cuộc gọi");
  // Mở đơn đè lên ngăn chỉ đổi đường link trong cùng màn: chữ đang gõ còn nguyên nên không hỏi.
  useLeaveBlock(leave, { keptOnPage: true });
  const [busy, setBusy] = useState(false);
  const order = useOrder(task.orderId);
  return (
    <>
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open && !busy) leave.guard(onClose);
        }}
      >
        <SheetContent
          side={phone ? "bottom" : "right"}
          onInteractOutside={keepOnToast}
          className="gap-0 data-[side=bottom]:max-h-[92dvh] data-[side=bottom]:rounded-t-2xl data-[side=right]:w-full data-[side=right]:sm:max-w-lg"
        >
          <SheetHeader className="border-b pr-12">
            <SheetTitle className="text-base font-semibold">Gọi lại {task.customerName ?? "khách"}</SheetTitle>
            <SheetDescription className="text-small text-foreground-mid">
              Đơn{" "}
              <Button
                variant="link"
                className="h-auto p-0 text-small tabular-nums"
                disabled={busy}
                onClick={() => {
                  onOpenOrder(task.orderId);
                }}
              >
                {task.orderCode}
              </Button>
              {`, giao thất bại lần ${String(task.attemptNo)}`}
            </SheetDescription>
          </SheetHeader>
          {order.data === undefined ? (
            <div className="p-4">
              {order.isError ? (
                <ErrorBlock error={order.error} what="đơn này" onRetry={() => void order.refetch()} />
              ) : (
                <LoadingLines n={6} />
              )}
            </div>
          ) : (
            <Body
              first={task}
              o={order.data}
              onDirty={leave.setDirty}
              onBusy={setBusy}
              onDone={() => {
                leave.setDirty(false);
                onClose();
              }}
            />
          )}
        </SheetContent>
      </Sheet>
      {leave.ask}
    </>
  );
}

function Body({
  first,
  o,
  onDirty,
  onBusy,
  onDone,
}: {
  first: CallbackTask;
  o: Order;
  onDirty: (v: boolean) => void;
  onBusy: (v: boolean) => void;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const now = useNow();
  const [task, setTask] = useState(first);
  const [closed, setClosed] = useState(!isOpen(first));
  const a = o.shipAddress;
  const [form, setForm] = useState<CallForm>({
    outcome: undefined,
    note: "",
    time: "",
    address: {
      name: a?.name ?? "",
      phone: isMasked(a?.phone ?? "") ? "" : (a?.phone ?? ""),
      line: "",
      provinceCode: "",
      wardCode: "",
      wardName: "",
      oldArea: undefined,
    },
  });
  const [tried, setTried] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // Bấm Lưu hai lần liền: lần sau tới trước khi nút kịp khóa.
  const sending = useRef(false);
  const save = useWriteAction((key, body: RecordCallbackOutcomeRequest) =>
    unwrap(recordCallbackOutcome({ path: { id: task.id }, body, headers: { "Idempotency-Key": key } })),
  );
  const busy = save.pending || checking;
  const errors = tried ? callErrors(form, now) : {};
  const picked = OUTCOMES.find((x) => x.key === form.outcome);
  const set = (patch: Partial<CallForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    onDirty(true);
  };
  const setAddress = (patch: Partial<CallForm["address"]>) => {
    set({ address: { ...form.address, ...patch } });
  };

  const submit = async () => {
    setTried(true);
    const { outcome } = form;
    if (sending.current || outcome === undefined || Object.keys(callErrors(form, now)).length > 0) return;
    setFailed(null);
    sending.current = true;
    onBusy(true);
    const r = await save.run(callBody({ ...form, outcome }, task.version));
    if (!r.ok) {
      setChecking(true);
      await explain(r.error);
      setChecking(false);
      sending.current = false;
      onBusy(false);
      return;
    }
    void qc.invalidateQueries({ queryKey: queryKey(CALLBACK_TOPIC) });
    reloadOrder(qc, o.id);
    onBusy(false);
    onDone();
    // Hãng không nhận lệnh giao lại từ CRM thì nhân viên phải tự báo; máy chủ ghi điều đó ở lần gọi vừa lưu.
    const last =
      outcome === "redeliver"
        ? await unwrap(listCallbackTaskCalls({ path: { id: task.id }, query: { limit: 1 } })).catch(() => undefined)
        : undefined;
    const moved =
      outcome === "redeliver_new_address"
        ? await unwrap(listShipmentAddressChanges({ path: { id: task.shipmentId } })).catch(() => undefined)
        : undefined;
    if (mustTellAddress(moved?.items[0])) {
      toast.warning(`Tự báo hãng địa chỉ mới của đơn ${task.orderCode}`, {
        description: "Hãng này không nhận đổi địa chỉ từ CRM. Hãng trả lời xong thì mở đơn, ghi ở khối Vận chuyển.",
        duration: 15_000,
      });
    } else if (mustTellCarrier(last?.items[0])) {
      toast.warning(`Tự báo hãng giao lại đơn ${task.orderCode}`, {
        description: "Đã ghi kết quả, nhưng hãng này không nhận lệnh giao lại từ CRM.",
        duration: 15_000,
      });
    } else toast.success(`Đã ghi: ${outcomeText(outcome)}`, { description: `Đơn ${task.orderCode}` });
  };
  /** Lỗi ghi thành câu; việc vừa đổi thì lấy bản mới để lưu lại được ngay. */
  const explain = async (e: unknown) => {
    const stale = isConflict(e) || (e instanceof ApiError && ["invalid_transition", "not_found"].includes(e.code));
    if (!stale) {
      setFailed(
        e instanceof ApiError && e.code === "already_exists"
          ? "Đơn này còn một yêu cầu đổi địa chỉ đang chờ hãng trả lời, chưa gửi thêm được."
          : errorMessage(e),
      );
      return;
    }
    void qc.invalidateQueries({ queryKey: queryKey(CALLBACK_TOPIC) });
    try {
      const next = await freshTask(task);
      if (next === undefined) {
        setClosed(true);
        setFailed("Việc này vừa được đóng ở chỗ khác, không ghi thêm được nữa.");
      } else {
        setTask(next);
        setFailed("Người khác vừa ghi việc này. Đã tải bản mới, chữ đang gõ còn nguyên, xem lại rồi bấm Lưu.");
      }
    } catch {
      setFailed("Người khác vừa đổi việc này nhưng chưa tải được bản mới. Bấm Lưu để thử lại.");
    }
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 [&>*]:shrink-0">
        <Facts o={o} task={task} />
        <Calls id={task.id} />
        {!closed && (
          <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4 border-t pt-4">
            <div className="flex flex-col gap-2">
              <span id="goi-kq" className="font-semibold">
                Kết quả cuộc gọi
              </span>
              <RadioGroup
                aria-labelledby="goi-kq"
                className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2"
                value={form.outcome ?? ""}
                disabled={busy}
                onValueChange={(v) => {
                  set({ outcome: OUTCOMES.find((x) => x.key === v)?.key });
                }}
              >
                {OUTCOMES.map((x) => {
                  const locked = x.key === "redeliver_new_address" && !can(PERM.shipmentShip);
                  return (
                    <Label
                      key={x.key}
                      className={cn(
                        "min-h-11 cursor-pointer gap-2.5 rounded-lg border px-3 py-2 font-normal hover:bg-muted",
                        form.outcome === x.key && "border-primary bg-primary-soft font-medium hover:bg-primary-soft",
                        locked && "cursor-not-allowed text-muted-foreground",
                      )}
                    >
                      <RadioGroupItem value={x.key} disabled={locked} />
                      <span>
                        {x.text}
                        {locked && <span className="block text-xs">Cần quyền gửi đơn sang hãng</span>}
                      </span>
                    </Label>
                  );
                })}
              </RadioGroup>
              {errors.outcome !== undefined && <FieldError>{errors.outcome}</FieldError>}
              {picked !== undefined && <p className="text-small text-foreground-mid">{picked.then}</p>}
            </div>
            {hasTime(form.outcome) && (
              <Field className="gap-1.5" data-invalid={errors.time !== undefined}>
                <FieldLabel htmlFor="goi-gio">
                  Gọi lại lúc
                  {form.outcome === "no_answer" && (
                    <span className="font-normal text-foreground-mid">(không bắt buộc)</span>
                  )}
                </FieldLabel>
                <DateTimeField
                  id="goi-gio"
                  label="Gọi lại lúc"
                  min={toKey(new Date(now))}
                  disabled={busy}
                  invalid={errors.time !== undefined}
                  onChange={(time) => {
                    set({ time });
                  }}
                />
                {errors.time !== undefined && <FieldError>{errors.time}</FieldError>}
              </Field>
            )}
            {form.outcome === "redeliver_new_address" && (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    id="goi-ten"
                    label="Người nhận"
                    maxLength={100}
                    value={form.address.name}
                    error={errors.name}
                    onChange={(e) => {
                      setAddress({ name: e.target.value });
                    }}
                  />
                  <TextField
                    id="goi-sdt"
                    label="SĐT"
                    inputMode="tel"
                    maxLength={20}
                    placeholder={isMasked(a?.phone ?? "") ? "Số đang che, gõ lại đủ số" : ""}
                    value={form.address.phone}
                    error={errors.phone}
                    onChange={(e) => {
                      setAddress({ phone: e.target.value });
                    }}
                  />
                </div>
                <TextField
                  id="goi-duong"
                  label="Số nhà, đường"
                  maxLength={200}
                  value={form.address.line}
                  error={errors.line}
                  onChange={(e) => {
                    setAddress({ line: e.target.value });
                  }}
                />
                <AddressArea
                  value={form.address}
                  disabled={busy}
                  errors={{ province: errors.province, ward: errors.ward }}
                  onChange={setAddress}
                />
              </div>
            )}
            <Field className="gap-1.5">
              <FieldLabel htmlFor="goi-ghi">
                Ghi chú <span className="font-normal text-foreground-mid">(không bắt buộc)</span>
              </FieldLabel>
              <Textarea
                id="goi-ghi"
                rows={2}
                maxLength={NOTE_MAX}
                placeholder="VD: Khách bận, chiều mai mới có nhà"
                value={form.note}
                onChange={(e) => {
                  set({ note: e.target.value });
                }}
              />
            </Field>
          </fieldset>
        )}
        {failed !== null && <PopupError>{failed}</PopupError>}
      </div>
      {!closed && (
        <SheetFooter className="border-t">
          <Button className="h-10 max-md:h-11" disabled={busy} onClick={() => void submit()}>
            {busy && <Spinner />} Lưu
          </Button>
        </SheetFooter>
      )}
    </>
  );
}

/** Một dòng nhãn, giá trị. */
const LINE = {
  className: "flex gap-3",
  labelClassName: "w-24 shrink-0 text-foreground-mid",
  valueClassName: "min-w-0 flex-1 break-words",
};

function Facts({ o, task }: { o: Order; task: CallbackTask }) {
  const a = o.shipAddress;
  const phone = a?.phone ?? "";
  const tel = telHref(phone);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5">
        <div className="min-w-0">
          <div className="truncate font-semibold">{a?.name ?? task.customerName}</div>
          <div className="text-base tabular-nums">{phone === "" ? "Chưa có SĐT" : displayPhone(phone)}</div>
        </div>
        {tel !== null && (
          <Button asChild className="h-10 px-4 max-md:h-11">
            <a href={tel}>
              <Phone /> Gọi
            </a>
          </Button>
        )}
      </div>
      <dl className="flex flex-col gap-2">
        <Fact label="Lý do" {...LINE}>
          {task.failedReason === undefined || task.failedReason === "" ? "Hãng không ghi lý do" : task.failedReason}
        </Fact>
        <Fact label="Địa chỉ" {...LINE}>
          {addressText(a)}
        </Fact>
        <Fact label="Thu hộ" {...LINE}>
          <Money value={o.codAmount} className="font-semibold" />
        </Fact>
        {task.trackingCode !== undefined && (
          <Fact label="Mã vận đơn" {...LINE}>
            <span className="break-all tabular-nums">{task.trackingCode}</span>
          </Fact>
        )}
      </dl>
      <ul className="flex flex-col gap-2">
        {o.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3">
            <Thumb src={thumbSrc(i.thumbnail)} className="size-10" />
            <div className="min-w-0 flex-1">
              <div className="truncate">{i.name}</div>
              <div className="truncate text-xs text-foreground-mid">{i.sku}</div>
            </div>
            <span className="shrink-0 tabular-nums">x{i.qty}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Calls({ id }: { id: string }) {
  const q = useQuery({
    queryKey: queryKey(CALLBACK_TOPIC, "calls", id),
    queryFn: () => unwrap(listCallbackTaskCalls({ path: { id }, query: { limit: CALLS } })),
  });
  if (q.data === undefined) {
    return q.isError ? (
      <ErrorBlock error={q.error} what="các lần đã gọi" onRetry={() => void q.refetch()} />
    ) : (
      <LoadingLines n={2} />
    );
  }
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <span className="font-semibold">Các lần đã gọi</span>
      {q.data.items.length === 0 && <p className="text-foreground-mid">Chưa gọi lần nào.</p>}
      <ul className="flex flex-col gap-2.5">
        {q.data.items.map((c) => (
          <li key={c.id}>
            <div>
              <span className="font-medium">{outcomeText(c.outcome)}</span>
              {c.nextCallAt !== undefined && `, hẹn ${formatDateTime(c.nextCallAt)}`}
            </div>
            {c.note !== undefined && c.note !== "" && <div className="break-words">{c.note}</div>}
            <div className="text-xs text-foreground-mid tabular-nums">
              {formatDateTime(c.createdAt)} · {c.actor?.name ?? "Hệ thống"} · lần thất bại {c.attemptNo}
            </div>
          </li>
        ))}
      </ul>
      {q.data.nextCursor !== undefined && q.data.nextCursor !== "" && (
        <p className="text-xs text-foreground-mid">Chỉ hiện {CALLS} lần gần nhất.</p>
      )}
    </div>
  );
}
