// Popup một yêu cầu (plan việc 15), 4 khối: khách muốn gì, tin qua lại, việc cần làm, lịch sử. Trả lời khách và ghi chú
// nội bộ là hai ô riêng, hai nút riêng, hai lệnh riêng: không có công tắc nào để gửi nhầm.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ImageOff, Lock, MessageSquare, Send, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import {
  getOrder,
  getOrderRequest,
  replyOrderRequest,
  setOrderRequestStatus,
  type OrderRequest,
  type OrderRequestEvent,
  type OrderRequestFile,
  type OrderRequestLine,
  type OrderRequestMessage,
  type OrderRequestStatus,
  type ReplyOrderRequestRequest,
  type SetOrderRequestStatusRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction, type WriteResult } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  DateField,
  ErrorBlock,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  TextField,
  failToast,
  formatCount,
  formatDate,
  formatDateTime,
  isConflict,
  orderSlots,
  toKey,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import {
  ADDRESS_MAX,
  CODE_MAX,
  EMPTY_FORM,
  KIND_TEXT,
  MSG_MAX,
  MSG_MIN,
  REASON_MAX,
  STATUS_HUE,
  STATUS_TEXT,
  TRACKING_MAX,
  actionsOf,
  formReady,
  hasForm,
  isClosed,
  noteBody,
  reasonText,
  replyBody,
  runeCount,
  shipBackErrors,
  statusBody,
  textError,
  type Action,
  type StatusForm,
} from "./requestRules";

export const REQUEST_TOPIC = "order_request.changed";

const TEXT_CONFLICT = "Người khác vừa đổi yêu cầu này. Đã tải bản mới, chữ đang gõ còn nguyên, xem lại rồi bấm lại.";
/** Lỗi do trạng thái đã đổi ở chỗ khác: tải lại rồi mới làm tiếp. */
const stale = (e: unknown) => isConflict(e) || (e instanceof ApiError && e.code === "invalid_transition");

const title = (r: OrderRequest) => `${KIND_TEXT[r.kind]} ${r.ref}`;

export function RequestDetail({
  id,
  onClose,
  onOpenOrder,
}: {
  id: string;
  onClose: () => void;
  /** undefined: người xem không được mở đơn. */
  onOpenOrder: ((orderId: string) => void) | undefined;
}) {
  const leave = useLeaveGuard("Yêu cầu");
  // Mở đơn đè lên popup chỉ đổi đường link trong cùng màn: chữ đang gõ còn nguyên nên không hỏi.
  useLeaveBlock(leave, { keptOnPage: true });
  const [dirty, setDirty] = useState(false);
  const q = useQuery({
    queryKey: queryKey(REQUEST_TOPIC, "detail", id),
    meta: { realtimeEntity: id },
    queryFn: () => unwrap(getOrderRequest({ path: { id } })),
  });
  const r = q.data;
  return (
    <>
      <Popup
        icon={MessageSquare}
        size="lg"
        title={r === undefined ? "Yêu cầu về đơn hàng" : title(r)}
        text={r === undefined ? "Đang tải" : `Đơn ${r.orderCode}, gửi ${formatDateTime(r.createdAt)}`}
        dirty={dirty}
        onClose={() => {
          leave.guard(onClose);
        }}
      >
        {r === undefined ? (
          <PopupBody>
            {q.isError ? (
              <ErrorBlock error={q.error} what="yêu cầu này" onRetry={() => void q.refetch()} />
            ) : (
              <LoadingLines n={6} />
            )}
          </PopupBody>
        ) : (
          <Body
            key={r.id}
            r={r}
            onOpenOrder={onOpenOrder}
            onDirty={(v) => {
              leave.setDirty(v);
              setDirty(v);
            }}
          />
        )}
      </Popup>
      {leave.ask}
    </>
  );
}

function Body({
  r,
  onOpenOrder,
  onDirty,
}: {
  r: OrderRequest;
  onOpenOrder: ((orderId: string) => void) | undefined;
  onDirty: (v: boolean) => void;
}) {
  const manage = usePerms().can("order.requests.manage");
  const qc = useQueryClient();
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [form, setForm] = useState<StatusForm>(EMPTY_FORM);
  /** Nút đang mở ô nhập. */
  const [picked, setPicked] = useState<Action | null>(null);
  /** Câu hỏi lại trước khi Hoàn tất một yêu cầu Hủy mà đơn chưa hủy. */
  const [asking, setAsking] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const change = useWriteAction((key, b: SetOrderRequestStatusRequest) =>
    unwrap(setOrderRequestStatus({ path: { id: r.id }, body: b, headers: { "Idempotency-Key": key } })),
  );
  const send = useWriteAction((key, b: ReplyOrderRequestRequest) =>
    unwrap(replyOrderRequest({ path: { id: r.id }, body: b, headers: { "Idempotency-Key": key } })),
  );
  const jot = useWriteAction((key, b: ReplyOrderRequestRequest) =>
    unwrap(replyOrderRequest({ path: { id: r.id }, body: b, headers: { "Idempotency-Key": key } })),
  );
  const busy = checking || change.pending || send.pending || jot.pending;
  const closed = isClosed(r.status);
  const actions = actionsOf(r.kind, r.status);
  const Jobs = orderSlots()?.Jobs;

  const typed = (next: { reply?: string; note?: string; form?: StatusForm }) => {
    const v = { reply, note, form, ...next };
    setReply(v.reply);
    setNote(v.note);
    setForm(v.form);
    onDirty([v.reply, v.note, ...Object.values(v.form).map(String)].some((x) => x.trim() !== ""));
  };

  /** Sau một lệnh ghi: đọc lại yêu cầu, danh sách, số đếm; lỗi thì báo. */
  const done = (res: WriteResult<unknown>, ok: string, fail: string) => {
    if (res.ok || stale(res.error)) void qc.invalidateQueries({ queryKey: queryKey(REQUEST_TOPIC) });
    if (res.ok) toast.success(ok);
    else failToast(fail, isConflict(res.error) ? TEXT_CONFLICT : res.error);
    return res.ok;
  };

  const submit = async (a: Action) => {
    setAsking(null);
    const res = await change.run(statusBody(a.to, r.version, form));
    if (done(res, `${r.ref}: ${STATUS_TEXT[a.to]}`, `Chưa đổi được yêu cầu ${r.ref}`)) {
      setPicked(null);
      typed({ form: EMPTY_FORM });
    }
  };

  const confirm = async (a: Action) => {
    if (a.to === "resolved" && r.kind === "cancel") {
      setChecking(true);
      // Đọc đơn ngay lúc bấm, không tin bản đã tải trước.
      const label = await unwrap(getOrder({ path: { id: r.orderId } })).then(
        (o) => o.label ?? "new",
        () => undefined,
      );
      setChecking(false);
      if (label !== "cancelled") {
        setAsking(
          label === undefined
            ? `Chưa kiểm được đơn ${r.orderCode} đã hủy chưa. Vẫn hoàn tất?`
            : `Đơn ${r.orderCode} vẫn chưa hủy. Vẫn hoàn tất?`,
        );
        return;
      }
    }
    await submit(a);
  };

  const sendText = async (kind: "reply" | "note") => {
    const res = kind === "reply" ? await send.run(replyBody(reply)) : await jot.run(noteBody(note));
    const ok = done(
      res,
      kind === "reply" ? "Đã gửi cho khách" : "Đã lưu ghi chú",
      kind === "reply" ? "Chưa gửi được cho khách" : "Chưa lưu được ghi chú",
    );
    if (ok) typed(kind === "reply" ? { reply: "" } : { note: "" });
  };

  return (
    <PopupBody>
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge hue={STATUS_HUE[r.status]}>{STATUS_TEXT[r.status]}</StatusBadge>
        <span className="text-foreground-mid">{reasonText(r.reasonCode)}</span>
        {onOpenOrder !== undefined && (
          <Button
            variant="link"
            className="ml-auto h-auto p-0 font-semibold"
            onClick={() => {
              onOpenOrder(r.orderId);
            }}
          >
            Mở đơn {r.orderCode}
          </Button>
        )}
      </div>

      <Block title="Khách muốn gì">
        {r.lines.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {r.lines.map((l) => (
              <Line key={l.variantId} l={l} exchange={r.kind === "exchange"} />
            ))}
          </ul>
        )}
        {r.customerNote !== undefined && (
          <p className="rounded-lg bg-st-amber-bg px-3 py-2 break-words whitespace-pre-wrap">{r.customerNote}</p>
        )}
        {r.files.length > 0 ? (
          <ul className="flex flex-wrap gap-2" aria-label="Ảnh khách gửi">
            {r.files.map((f, i) => (
              <li key={f.fileId}>
                <Photo key={f.url} f={f} n={i + 1} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Khách không gửi ảnh.</p>
        )}
        <Agreed r={r} />
      </Block>

      <Block title="Tin qua lại với khách">
        {r.messages.length === 0 ? (
          <p className="text-muted-foreground">Chưa có tin nào.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {r.messages.map((m) => (
              <Message key={m.id} m={m} />
            ))}
          </ul>
        )}
        {manage && (
          <>
            <Composer
              id="yc-tra-loi"
              label="Trả lời khách"
              help="Khách đọc được trên website."
              placeholder="VD: Shop đã nhận yêu cầu, sẽ báo chị trong hôm nay"
              button="Gửi cho khách"
              icon={<Send />}
              value={reply}
              disabled={busy || closed}
              blocked={closed ? "Yêu cầu đã đóng, không gửi tin cho khách được nữa." : undefined}
              pending={send.pending}
              onValue={(v) => {
                typed({ reply: v });
              }}
              onSend={() => void sendText("reply")}
            />
            <Composer
              internal
              id="yc-ghi-chu"
              label="Ghi chú nội bộ"
              help="Khách không thấy."
              placeholder="VD: Đã gọi khách, hẹn gửi hàng thứ Sáu"
              button="Lưu ghi chú"
              icon={<Lock />}
              value={note}
              disabled={busy}
              pending={jot.pending}
              onValue={(v) => {
                typed({ note: v });
              }}
              onSend={() => void sendText("note")}
            />
          </>
        )}
      </Block>

      <Block title="Việc cần làm">
        {!manage ? (
          <p className="text-muted-foreground">Bạn chỉ được xem yêu cầu này.</p>
        ) : closed ? (
          <p className="text-muted-foreground">Yêu cầu đã đóng. Chỉ thêm được ghi chú nội bộ.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {actions.map((a, i) => (
                <Button
                  key={a.to}
                  variant={a.to === "rejected" ? "destructive" : i === 0 ? "default" : "outline"}
                  className="h-10 max-md:h-11"
                  aria-pressed={hasForm(a.to) ? picked?.to === a.to : undefined}
                  disabled={busy}
                  onClick={() => {
                    change.reset();
                    if (hasForm(a.to)) setPicked(a);
                    else {
                      setPicked(null);
                      void submit(a);
                    }
                  }}
                >
                  {a.text}
                </Button>
              ))}
            </div>
            {Jobs !== undefined && (
              <>
                <p className="text-xs text-muted-foreground">
                  Đổi trạng thái yêu cầu không tự đụng vào đơn, tiền, kho.
                </p>
                <Jobs orderId={r.orderId} kind={r.kind} />
              </>
            )}
          </>
        )}
        {/* Người khác đổi trạng thái giữa chừng: ô đang gõ vẫn ở lại, chỉ không gửi được. */}
        {manage && picked !== null && (
          <StatusFields
            action={picked}
            kind={r.kind}
            allowed={actions.some((a) => a.to === picked.to)}
            form={form}
            busy={busy}
            pending={change.pending || checking}
            onForm={(f) => {
              typed({ form: f });
            }}
            onCancel={() => {
              setPicked(null);
              typed({ form: EMPTY_FORM });
            }}
            onConfirm={() => void confirm(picked)}
          />
        )}
        {change.message !== null && (
          <PopupError>{isConflict(change.error) ? TEXT_CONFLICT : change.message}</PopupError>
        )}
      </Block>

      <Block title="Lịch sử">
        <History r={r} />
      </Block>

      {asking !== null && picked !== null && (
        <Popup
          icon={TriangleAlert}
          tone="warning"
          title="Hoàn tất yêu cầu hủy"
          text={asking}
          onClose={() => {
            setAsking(null);
          }}
        >
          <PopupFooter
            confirm="Vẫn hoàn tất"
            focusCancel
            onCancel={() => {
              setAsking(null);
            }}
            onConfirm={() => void submit(picked)}
          />
        </Popup>
      )}
    </PopupBody>
  );
}

function Block({ title: heading, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={heading} className="flex flex-col gap-3 border-t pt-4">
      <h3 className="text-base font-semibold">{heading}</h3>
      {children}
    </section>
  );
}

function Line({ l, exchange }: { l: OrderRequestLine; exchange: boolean }) {
  const w = l.want;
  return (
    <li className="flex flex-col gap-1 px-3 py-2.5">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-words">{l.name ?? "Sản phẩm"}</span>
        <span className="shrink-0 font-semibold tabular-nums">× {formatCount(l.qty)}</span>
      </div>
      <div className="text-xs text-foreground-mid">
        {[l.sku, reasonText(l.reason), l.note].filter((x) => x !== undefined && x !== "").join(" · ")}
      </div>
      {exchange && w !== undefined && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-muted px-2.5 py-1.5">
          <span className="min-w-0 break-words">
            Đổi sang: <b className="font-semibold">{[w.color, w.size].filter((x) => x !== "").join(", ")}</b> ·{" "}
            {w.productName} ({w.sku})
          </span>
          {w.available === undefined ? (
            <span className="text-xs text-foreground-mid">Chưa đọc được tồn</span>
          ) : w.available <= 0 ? (
            <StatusBadge hue="orange">Hết hàng</StatusBadge>
          ) : (
            <StatusBadge hue="green">Còn bán được {formatCount(w.available)}</StatusBadge>
          )}
        </div>
      )}
    </li>
  );
}

const PHOTO_TEXT: Readonly<Record<OrderRequestFile["status"], string>> = {
  ready: "Không mở được ảnh",
  processing: "Ảnh đang xử lý",
  rejected: "Không mở được ảnh",
  missing: "Không mở được ảnh",
};
const BOX = "size-24 rounded-lg border";

function Photo({ f, n }: { f: OrderRequestFile; n: number }) {
  const [broken, setBroken] = useState(false);
  if (f.status !== "ready" || f.url === undefined || broken) {
    return (
      <span className={cn(BOX, "flex flex-col items-center justify-center gap-1 bg-muted p-1 text-center text-xs")}>
        <ImageOff className="size-4" aria-hidden />
        {PHOTO_TEXT[f.status]}
      </span>
    );
  }
  return (
    <a href={f.url} target="_blank" rel="noreferrer" className="block">
      <img
        src={f.url}
        alt={`Ảnh ${String(n)} khách gửi`}
        className={cn(BOX, "object-cover")}
        onError={() => {
          setBroken(true);
        }}
      />
    </a>
  );
}

/** Điều đã hẹn với khách và kết quả đóng yêu cầu. */
function Agreed({ r }: { r: OrderRequest }) {
  const rows: [string, string | undefined][] = [
    ["Gửi về", r.shipBack?.address],
    ["Mã ghi ngoài gói", r.shipBack?.packageCode],
    ["Hạn gửi", r.shipBack === undefined ? undefined : formatDate(r.shipBack.deadline)],
    ["Mã vận đơn gửi trả khách", r.outcome?.trackingCode],
    ["Lý do từ chối", r.outcome?.reason],
  ];
  const shown = rows.filter((x) => x[1] !== undefined);
  if (shown.length === 0) return null;
  return (
    <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-foreground-mid">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Message({ m }: { m: OrderRequestMessage }) {
  const internal = !m.visibleToCustomer;
  const who =
    m.authorType === "customer" ? "Khách" : m.authorType === "system" ? "Hệ thống" : (m.authorName ?? "Nhân viên");
  return (
    <li
      className={cn(
        "max-w-[85%] rounded-lg border px-3 py-2",
        internal ? "self-end border-st-amber-line bg-st-amber-bg" : "bg-card",
        !internal && m.authorType === "staff" && "self-end bg-primary-soft",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-foreground-mid">
        <span className="font-semibold">{who}</span>
        <span className="tabular-nums">{formatDateTime(m.createdAt)}</span>
        {internal && (
          <span className="flex items-center gap-1 font-semibold text-st-amber-fg">
            <Lock className="size-3" aria-hidden /> Khách không thấy
          </span>
        )}
      </div>
      <p className="break-words whitespace-pre-wrap">{m.body}</p>
    </li>
  );
}

function Composer({
  id,
  label,
  help,
  placeholder,
  button,
  icon,
  value,
  disabled,
  blocked,
  pending,
  internal = false,
  onValue,
  onSend,
}: {
  id: string;
  label: string;
  help: string;
  placeholder: string;
  button: string;
  icon: ReactNode;
  value: string;
  disabled: boolean;
  /** Vì sao ô này tắt. */
  blocked?: string | undefined;
  pending: boolean;
  internal?: boolean;
  onValue: (v: string) => void;
  onSend: () => void;
}) {
  const bad = textError(value, MSG_MIN, MSG_MAX);
  const show = value.trim() === "" ? undefined : bad;
  return (
    <Field
      className={cn("gap-1.5 rounded-lg border p-3", internal && "border-st-amber-line bg-st-amber-bg")}
      data-invalid={show !== undefined}
    >
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <FieldDescription>{blocked ?? help}</FieldDescription>
      <Textarea
        id={id}
        rows={2}
        className="max-h-40 bg-background"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        aria-invalid={show !== undefined}
        onChange={(e) => {
          onValue(e.target.value);
        }}
      />
      {show !== undefined && <FieldError>{show}</FieldError>}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-foreground-mid tabular-nums">
          {formatCount(runeCount(value.trim()))}/{formatCount(MSG_MAX)}
        </span>
        <Button
          variant={internal ? "outline" : "default"}
          className="max-md:h-11"
          disabled={disabled || bad !== undefined}
          onClick={onSend}
        >
          {pending ? <Spinner /> : icon} {button}
        </Button>
      </div>
    </Field>
  );
}

const FORM_HINT: Partial<Readonly<Record<OrderRequestStatus, string>>> = {
  needs_info: "Câu hỏi này khách đọc được trên website.",
  confirmed: "Khách thấy địa chỉ, mã và hạn này trên website.",
  rejected: "Khách đọc được lý do.",
};

function StatusFields({
  action,
  kind,
  allowed,
  form,
  busy,
  pending,
  onForm,
  onCancel,
  onConfirm,
}: {
  action: Action;
  kind: OrderRequest["kind"];
  allowed: boolean;
  form: StatusForm;
  busy: boolean;
  pending: boolean;
  onForm: (f: StatusForm) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const today = toKey(new Date(useNow()));
  const ship = shipBackErrors(form, today);
  const set = (k: keyof StatusForm) => (v: string) => {
    onForm({ ...form, [k]: v });
  };
  /** Ô còn trống thì chưa tô đỏ. */
  const err = (k: keyof StatusForm, e: string | undefined) => (form[k].trim() === "" ? undefined : e);
  const area = (k: "message" | "reason", label: string, placeholder: string, min: number, max: number) => {
    const bad = err(k, textError(form[k], min, max));
    return (
      <Field className="gap-1.5" data-invalid={bad !== undefined}>
        <FieldLabel htmlFor={`yc-${k}`}>{label}</FieldLabel>
        <Textarea
          id={`yc-${k}`}
          className="max-h-40"
          placeholder={placeholder}
          value={form[k]}
          disabled={busy}
          aria-invalid={bad !== undefined}
          onChange={(e) => {
            set(k)(e.target.value);
          }}
        />
        {bad !== undefined && <FieldError>{bad}</FieldError>}
      </Field>
    );
  };
  const line = (k: "address" | "packageCode" | "tracking", label: string, placeholder: string, error?: string) => (
    <TextField
      id={`yc-${k}`}
      label={label}
      placeholder={placeholder}
      value={form[k]}
      disabled={busy}
      error={err(k, error)}
      onChange={(e) => {
        set(k)(e.target.value);
      }}
    />
  );
  return (
    <div role="group" aria-label={action.text} className="flex flex-col gap-3 rounded-lg border bg-page p-3">
      {FORM_HINT[action.to] !== undefined && <p className="text-xs text-foreground-mid">{FORM_HINT[action.to]}</p>}
      {action.to === "needs_info" &&
        area("message", "Câu hỏi cho khách", "VD: Chị gửi thêm ảnh chỗ bị lỗi giúp shop", MSG_MIN, MSG_MAX)}
      {action.to === "confirmed" && (
        <>
          {line("address", "Địa chỉ gửi về", `10 đến ${String(ADDRESS_MAX)} ký tự`, ship.address)}
          <div className="grid gap-3 sm:grid-cols-2">
            {line("packageCode", "Mã ghi ngoài gói", `3 đến ${String(CODE_MAX)} ký tự`, ship.packageCode)}
            <Field className="gap-1.5">
              <FieldLabel htmlFor="yc-deadline">Hạn gửi</FieldLabel>
              <DateField
                id="yc-deadline"
                label="Hạn gửi"
                value={form.deadline}
                min={today}
                disabled={busy}
                onChange={set("deadline")}
              />
              {err("deadline", ship.deadline) !== undefined && <FieldError>{ship.deadline}</FieldError>}
            </Field>
          </div>
        </>
      )}
      {action.to === "resolved" &&
        (kind === "exchange" || kind === "return") &&
        line(
          "tracking",
          "Mã vận đơn gửi trả khách (không bắt buộc)",
          "VD: SPXVN012345678",
          textError(form.tracking, 0, TRACKING_MAX),
        )}
      {action.to === "rejected" && area("reason", "Lý do từ chối", "VD: Sản phẩm đã qua sử dụng", 1, REASON_MAX)}
      {!allowed && <PopupError>Trạng thái đã đổi, bước này không còn làm được.</PopupError>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" className="max-md:h-11" disabled={busy} onClick={onCancel}>
          Bỏ qua
        </Button>
        <Button
          className="max-md:h-11"
          disabled={busy || !allowed || !formReady(action.to, form, today)}
          onClick={onConfirm}
        >
          {pending && <Spinner />} Xác nhận: {action.text}
        </Button>
      </div>
    </div>
  );
}

const ACTOR: Readonly<Record<OrderRequestEvent["actorType"], string>> = {
  staff: "Nhân viên",
  customer: "Khách",
  system: "Hệ thống",
};

function History({ r }: { r: OrderRequest }) {
  return (
    <ol className="flex flex-col gap-2">
      <li>
        <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(r.createdAt)}</span>
        <div>Khách gửi yêu cầu</div>
      </li>
      {(r.history ?? []).map((e) => (
        <li key={`${e.at}-${e.toStatus}`}>
          <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(e.at)}</span>
          <div>
            {e.actorName ?? ACTOR[e.actorType]}: {STATUS_TEXT[e.fromStatus]} → {STATUS_TEXT[e.toStatus]}
          </div>
        </li>
      ))}
    </ol>
  );
}
