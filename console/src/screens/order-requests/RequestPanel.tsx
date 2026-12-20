// Khung phải của Yêu cầu về đơn hàng (Task 726; chức năng từ màn cũ 41cddb47 RequestDetail, StatusPanel, Thread,
// History). Đơn và khách đọc thêm từ getOrder khi có order.read. Biến thể muốn đổi sang kèm số còn ở kho của đơn. Ảnh mở
// bằng link ký có hạn 10 phút ở tab mới, không nhúng. Thẻ Xử lý: mỗi trạng thái kế tiếp theo sơ đồ của máy chủ; Đang kiểm
// tra, Đã nhận hàng gửi về lưu ngay; Đã xác nhận đổi (hướng dẫn gửi trả), Cần bổ sung, Từ chối, Hoàn tất mở hộp riêng.
// Gửi version đã đọc; 409 version_conflict → báo, tải lại, giữ chữ đang gõ, không tự gửi lại. Đang ghi (kể cả đang
// gửi tin) thì khóa mọi thao tác. Trả lời không đổi version của yêu cầu nên không gửi version.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  replyOrderRequest,
  setOrderRequestStatus,
  type Order,
  type OrderRequest,
  type OrderRequestStatus,
  type ReplyOrderRequestRequest,
  type SetOrderRequestStatusRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  Code,
  EmptyBlock,
  ErrorBlock,
  FormDialog,
  LoadingLines,
  LongText,
  Money,
  Section,
  StatusBadge,
  formatDateTime,
} from "../../shared/khung";
import { headers, reloadRequests, useRequest, useRequestOrder } from "./requestData";
import { historyEntries } from "./requestHistory";
import {
  KIND_TITLE,
  MSG_MAX,
  REASON_MAX,
  STATUS_TEXT,
  TRACKING_MAX,
  isClosed,
  lineReasonText,
  messageError,
  nextStatuses,
  reasonText,
  runeCount,
  safeImageUrl,
  shipBackErrors,
  statusTone,
  vnToday,
  type ShipBackInput,
} from "./requestRules";

const isConflict = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "version_conflict";

/** Một dòng "nhãn · giá trị". */
function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 wrap-anywhere">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const customerRow = (o: Order | undefined): [string, ReactNode][] =>
  o?.customer === undefined ? [] : [["Khách", o.customer.fullName]];

function OrderBlock({ r, o, canOrder }: { r: OrderRequest; o: Order | undefined; canOrder: boolean }) {
  return (
    <Section title="Đơn và khách">
      <Kv
        rows={[
          [
            "Đơn",
            <span key="d" className="flex flex-wrap items-baseline gap-2">
              {canOrder ? (
                <Link className="font-medium text-primary" to={`/don?mo=${r.orderId}`}>
                  <Code>{r.orderCode}</Code>
                </Link>
              ) : (
                <Code>{r.orderCode}</Code>
              )}
              {o !== undefined && <Money value={o.grandTotal} />}
            </span>,
          ],
          ...customerRow(o),
          ["Lý do", reasonText(r.reasonCode)],
        ]}
      />
    </Section>
  );
}

function Lines({ r }: { r: OrderRequest }) {
  if (r.lines.length === 0) return null;
  const exchange = r.kind === "exchange";
  return (
    <Section title={exchange ? "Món khách muốn đổi" : "Món trong yêu cầu"}>
      <ul className="flex flex-col gap-2">
        {r.lines.map((l) => (
          <li key={l.variantId} className="flex flex-col gap-1 rounded-md border p-2.5 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 wrap-anywhere">{l.name ?? "Biến thể"}</span>
              <span className="shrink-0 tabular-nums">× {l.qty}</span>
            </div>
            {l.sku !== undefined && (
              <Code cut className="text-xs text-muted-foreground">
                {l.sku}
              </Code>
            )}
            <span className="text-xs">{lineReasonText(l.reason)}</span>
            {l.note !== undefined && l.note !== "" && (
              <span className="text-xs wrap-anywhere text-muted-foreground">{l.note}</span>
            )}
            {exchange && (
              <span className="text-xs wrap-anywhere">
                <span className="text-muted-foreground">Muốn đổi sang: </span>
                {l.wantVariantId === undefined || l.wantVariantId === l.variantId ? (
                  "Cùng biến thể"
                ) : l.want === undefined ? (
                  "Biến thể khác (không còn trong danh mục)"
                ) : (
                  <>
                    <span>{`${l.want.color} / ${l.want.size}`}</span> · <Code>{l.want.sku}</Code>
                    {l.want.available !== undefined && l.want.warehouseName !== undefined && (
                      <>
                        {" · "}
                        <span className={l.want.available > 0 ? "text-st-green-fg" : "text-st-red-fg"}>
                          {l.want.available > 0
                            ? `còn ${String(l.want.available)} ở ${l.want.warehouseName}`
                            : `hết ở ${l.want.warehouseName}`}
                        </span>
                      </>
                    )}
                  </>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

const FILE_STATE: Readonly<Record<string, [string, string]>> = {
  processing: ["Đang xử lý ảnh…", "Ảnh sẽ hiện khi xử lý xong"],
  rejected: ["Ảnh bị từ chối", "Tệp không phải ảnh hợp lệ, không mở được"],
  missing: ["Ảnh không còn", "Tệp đã bị dọn hoặc hết hạn"],
};

function Photos({ r }: { r: OrderRequest }) {
  if (r.files.length === 0) return null;
  return (
    <Section title={`Ảnh khách gửi (${String(r.files.length)})`}>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {r.files.map((f, i) => {
          const url = safeImageUrl(f);
          const [title, note] = FILE_STATE[f.status] ?? [`Ảnh ${String(i + 1)}`, "Không mở được"];
          return (
            <li key={f.fileId} className="flex flex-col gap-1 rounded-md border p-2 text-xs">
              <span className="grid h-16 place-items-center rounded-sm bg-muted text-muted-foreground">
                {url === null ? title : `Ảnh ${String(i + 1)}`}
              </span>
              {url === null ? (
                <span className={f.status === "rejected" ? "text-destructive" : "text-muted-foreground"}>{note}</span>
              ) : (
                <>
                  <Button asChild variant="link" size="sm" className="h-auto justify-start p-0">
                    <a href={url} target="_blank" rel="noopener noreferrer">
                      Mở ảnh
                    </a>
                  </Button>
                  <span className="text-muted-foreground">Mở ở tab mới · link có hạn 10 phút</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** Yêu cầu hủy đơn đã gửi hãng: nút phụ "Mở đơn để hủy vận đơn". */
const shippedCancel = (r: OrderRequest, o: Order | undefined): boolean =>
  r.kind === "cancel" && !isClosed(r.status) && o?.currentShipmentId !== undefined;

function StateBox({ r, o, canOrder }: { r: OrderRequest; o: Order | undefined; canOrder: boolean }) {
  return (
    <>
      {r.status === "cancelled" && (
        <Alert>
          <AlertTitle>Khách đã rút yêu cầu trên website</AlertTitle>
          <AlertDescription>
            {r.resolvedAt === undefined ? "" : `lúc ${formatDateTime(r.resolvedAt)}. `}
            Không cần xử lý.
          </AlertDescription>
        </Alert>
      )}
      {(r.status === "resolved" || r.status === "rejected") && (
        <Alert>
          <AlertTitle>Yêu cầu đã đóng.</AlertTitle>
          <AlertDescription className="wrap-anywhere">
            {r.resolvedAt === undefined ? "" : `${STATUS_TEXT[r.status]} lúc ${formatDateTime(r.resolvedAt)}.`}
            {r.outcome?.reason !== undefined && ` Lý do khách thấy: "${r.outcome.reason}"`}
            {r.outcome?.trackingCode !== undefined && ` Mã vận đơn đơn đổi: ${r.outcome.trackingCode}.`}
          </AlertDescription>
        </Alert>
      )}
      {r.shipBack !== undefined && (
        <Section title="Khách gửi hàng về">
          <Kv
            rows={[
              ["Địa chỉ", r.shipBack.address],
              ["Mã trên kiện", <Code key="c">{r.shipBack.packageCode}</Code>],
              ["Gửi trước", formatDateTime(r.shipBack.deadline)],
            ]}
          />
        </Section>
      )}
      {shippedCancel(r, o) && (
        <Alert>
          <AlertTitle>Đơn {r.orderCode} đã gửi hãng nên website không tự hủy được.</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Hủy vận đơn ở màn Đơn, xong quay lại đây chọn Hoàn tất.
            {canOrder && (
              <Button asChild size="sm" variant="outline">
                <Link to={`/don?mo=${r.orderId}`}>Mở đơn để hủy vận đơn</Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}

type DialogStatus = "confirmed" | "needs_info" | "rejected" | "resolved";
const isDialog = (s: OrderRequestStatus): s is DialogStatus =>
  s === "confirmed" || s === "needs_info" || s === "rejected" || s === "resolved";

const DIALOG_TITLE: Readonly<Record<DialogStatus, string>> = {
  confirmed: "Đã xác nhận đổi",
  needs_info: "Cần khách bổ sung",
  rejected: "Từ chối yêu cầu này?",
  resolved: "Hoàn tất yêu cầu này?",
};
const DIALOG_GO: Readonly<Record<DialogStatus, string>> = {
  confirmed: "Lưu",
  needs_info: "Gửi và chuyển trạng thái",
  rejected: "Từ chối yêu cầu",
  resolved: "Hoàn tất yêu cầu",
};
/** Nút của trạng thái kế tiếp: có "…" khi mở hộp. */
const BUTTON_TEXT: Readonly<Partial<Record<OrderRequestStatus, string>>> = {
  in_review: "Đang kiểm tra",
  items_received: "Đã nhận hàng gửi về",
  confirmed: "Đã xác nhận đổi…",
  needs_info: "Cần bổ sung…",
  rejected: "Từ chối…",
  resolved: "Hoàn tất…",
};

interface Draft {
  message: string;
  reason: string;
  tracking: string;
  ship: ShipBackInput;
}
const EMPTY: Draft = {
  message: "",
  reason: "",
  tracking: "",
  ship: { address: "", packageCode: "", deadline: "" },
};

/** Thân gửi máy chủ: chỉ trường của trạng thái đã chọn; chữ đã cắt khoảng trắng; trường rỗng không gửi. */
export function statusBody(r: OrderRequest, status: OrderRequestStatus, d: Draft): SetOrderRequestStatusRequest {
  const req: SetOrderRequestStatusRequest = { status, version: r.version };
  const msg = d.message.trim();
  if ((status === "needs_info" || status === "confirmed") && msg !== "") req.message = msg;
  if (status === "confirmed")
    req.shipBack = {
      address: d.ship.address.trim(),
      packageCode: d.ship.packageCode.trim(),
      deadline: d.ship.deadline,
    };
  if (status === "rejected") req.outcome = { reason: d.reason.trim() };
  if (status === "resolved" && d.tracking.trim() !== "") req.outcome = { trackingCode: d.tracking.trim() };
  return req;
}

const firstShipError = (e: ReturnType<typeof shipBackErrors>): string | null =>
  e.address ?? e.packageCode ?? e.deadline ?? null;

/** Lỗi đang chặn nút của hộp; null khi gửi được. */
function dialogBlock(status: DialogStatus, d: Draft, today: string): string | null {
  if (status === "needs_info") return messageError(d.message, true);
  if (status === "confirmed") return messageError(d.message, false) ?? firstShipError(shipBackErrors(d.ship, today));
  if (status === "rejected") {
    const n = runeCount(d.reason.trim());
    return n === 0 ? "Cần nhập lý do từ chối." : n > REASON_MAX ? "Lý do tối đa 500 ký tự." : null;
  }
  return runeCount(d.tracking.trim()) > TRACKING_MAX ? "Mã vận đơn tối đa 60 ký tự." : null;
}

function StatusDialog(o: {
  status: DialogStatus;
  d: Draft;
  today: string;
  onChange: (p: Partial<Draft>) => void;
  busy: boolean;
  error: string | null;
  onGo: () => void;
  onClose: () => void;
}) {
  const { status, d } = o;
  const [tried, setTried] = useState(false);
  const block = dialogBlock(status, d, o.today);
  const ship = shipBackErrors(d.ship, o.today);
  const shipErr = (k: keyof ShipBackInput) => (tried || d.ship[k] !== "" ? ship[k] : null);
  const msgErr = tried || d.message.trim() !== "" ? messageError(d.message, status === "needs_info") : null;
  const ta = (
    id: string,
    label: string,
    value: string,
    set: (v: string) => void,
    err: string | null,
    hint?: string,
  ) => (
    <Field data-invalid={err !== null}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        value={value}
        aria-invalid={err !== null}
        maxLength={MSG_MAX + 200}
        onChange={(e) => {
          set(e.target.value);
        }}
      />
      {err !== null ? (
        <FieldError>{err}</FieldError>
      ) : (
        hint !== undefined && <FieldDescription>{hint}</FieldDescription>
      )}
    </Field>
  );
  return (
    <FormDialog
      open
      onOpenChange={(v) => {
        if (!v && !o.busy) o.onClose();
      }}
      title={DIALOG_TITLE[status]}
      submitLabel={DIALOG_GO[status]}
      danger={status === "rejected"}
      busy={o.busy}
      dirty={d !== EMPTY}
      {...(o.error === null ? {} : { error: o.error })}
      onSubmit={() => {
        setTried(true);
        if (block === null) o.onGo();
      }}
    >
      {status === "needs_info" &&
        ta(
          "rq-msg",
          "Lời nhắn cho khách *",
          d.message,
          (message) => {
            o.onChange({ message });
          },
          msgErr,
          'Khách thấy lời nhắn ở trang đơn hàng; yêu cầu quay về "Đang kiểm tra" khi nhân viên xem lại.',
        )}
      {status === "confirmed" && (
        <>
          <Field data-invalid={shipErr("address") !== null}>
            <FieldLabel htmlFor="rq-addr">Địa chỉ nhận hàng *</FieldLabel>
            <Input
              id="rq-addr"
              maxLength={400}
              value={d.ship.address}
              aria-invalid={shipErr("address") !== null}
              onChange={(e) => {
                o.onChange({ ship: { ...d.ship, address: e.target.value } });
              }}
            />
            {shipErr("address") !== null && <FieldError>{shipErr("address")}</FieldError>}
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field data-invalid={shipErr("packageCode") !== null}>
              <FieldLabel htmlFor="rq-pkg">Mã ghi trên kiện hàng *</FieldLabel>
              <Input
                id="rq-pkg"
                maxLength={60}
                value={d.ship.packageCode}
                aria-invalid={shipErr("packageCode") !== null}
                onChange={(e) => {
                  o.onChange({
                    ship: { ...d.ship, packageCode: e.target.value },
                  });
                }}
              />
              {shipErr("packageCode") === null ? (
                <FieldDescription>3–40 ký tự, khách ghi ngoài kiện</FieldDescription>
              ) : (
                <FieldError>{shipErr("packageCode")}</FieldError>
              )}
            </Field>
            <Field data-invalid={shipErr("deadline") !== null}>
              <FieldLabel htmlFor="rq-han">Gửi trước ngày (giờ Việt Nam) *</FieldLabel>
              <Input
                id="rq-han"
                type="date"
                min={o.today}
                value={d.ship.deadline}
                aria-invalid={shipErr("deadline") !== null}
                onChange={(e) => {
                  o.onChange({ ship: { ...d.ship, deadline: e.target.value } });
                }}
              />
              {shipErr("deadline") !== null && <FieldError>{shipErr("deadline")}</FieldError>}
            </Field>
          </div>
          {ta(
            "rq-msg",
            "Lời nhắn cho khách",
            d.message,
            (message) => {
              o.onChange({ message });
            },
            msgErr,
            "Không bắt buộc. Hạn tính tới 23:59 của ngày đã chọn (giờ Việt Nam).",
          )}
        </>
      )}
      {status === "rejected" && (
        <>
          <p className="text-sm">
            Khách sẽ thấy lý do từ chối. Yêu cầu đóng lại và <b>không mở lại được</b>.
          </p>
          {ta(
            "rq-ly-do",
            "Lý do từ chối *",
            d.reason,
            (reason) => {
              o.onChange({ reason });
            },
            tried ? dialogBlock("rejected", d, o.today) : null,
            `${String(runeCount(d.reason.trim()))} / ${String(REASON_MAX)}`,
          )}
        </>
      )}
      {status === "resolved" && (
        <>
          <p className="text-sm">
            Yêu cầu đóng lại và <b>không mở lại được</b>.
          </p>
          <Field data-invalid={block !== null}>
            <FieldLabel htmlFor="rq-vd">Mã vận đơn đơn đổi (nếu có)</FieldLabel>
            <Input
              id="rq-vd"
              className="font-mono"
              value={d.tracking}
              aria-invalid={block !== null}
              onChange={(e) => {
                o.onChange({ tracking: e.target.value });
              }}
            />
            {block === null ? (
              <FieldDescription>Khách thấy để tra đơn đổi.</FieldDescription>
            ) : (
              <FieldError>{block}</FieldError>
            )}
          </Field>
        </>
      )}
    </FormDialog>
  );
}

function StatusBlock({ r, busy, onPending }: { r: OrderRequest; busy: boolean; onPending: (p: boolean) => void }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [open, setOpen] = useState<DialogStatus | null>(null);
  const [conflict, setConflict] = useState(false);
  const [today] = useState(() => vnToday(Date.now()));
  const write = useWriteAction((key, req: SetOrderRequestStatusRequest) =>
    unwrap(
      setOrderRequestStatus({
        path: { id: r.id },
        body: req,
        headers: headers(key),
      }),
    ),
  );
  const options = nextStatuses(r.kind, r.status);
  const locked = write.pending || busy;
  const primary = options.find((s) => s !== "rejected") ?? options[0];
  const rest = options.filter((s) => s !== primary);
  // Sau khi tải lại (409, báo hiệu), trạng thái của hộp đang mở có thể không còn hợp lệ: đóng hộp.
  const shown = open !== null && options.includes(open) ? open : null;

  const submit = async (status: OrderRequestStatus) => {
    setConflict(false);
    onPending(true);
    const res = await write.run(statusBody(r, status, draft));
    onPending(false);
    if (res.ok) {
      setDraft(EMPTY);
      setOpen(null);
      reloadRequests(qc);
    } else if (isConflict(res.error)) {
      setOpen(null);
      setConflict(true);
      write.reset();
      reloadRequests(qc);
    }
  };
  const pick = (s: OrderRequestStatus) => {
    if (isDialog(s)) {
      write.reset();
      setOpen(s);
    } else void submit(s);
  };
  const label = (s: OrderRequestStatus) => BUTTON_TEXT[s] ?? STATUS_TEXT[s];

  return (
    <Section title="Xử lý yêu cầu">
      <div className="flex flex-col gap-2">
        {conflict && (
          <Alert variant="destructive">
            <AlertTitle>Yêu cầu vừa được người khác đổi trạng thái.</AlertTitle>
            <AlertDescription>
              Đã tải lại: yêu cầu giờ là &quot;{STATUS_TEXT[r.status]}&quot;. Chữ bạn đang gõ vẫn giữ; mở lại hộp để
              xem.
            </AlertDescription>
          </Alert>
        )}
        <div role="group" aria-label="Chuyển sang trạng thái" className="flex flex-wrap gap-2">
          {primary !== undefined && (
            <Button
              disabled={locked}
              onClick={() => {
                pick(primary);
              }}
            >
              {label(primary)}
            </Button>
          )}
          {rest.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" disabled={locked}>
                  Trạng thái khác
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {rest.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    variant={s === "rejected" ? "destructive" : "default"}
                    onSelect={() => {
                      pick(s);
                    }}
                  >
                    {label(s)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Hoàn tất, Từ chối không mở lại được.</p>
        {shown === null && write.message !== null && (
          <p className="text-sm text-destructive" role="alert">
            {write.message}
          </p>
        )}
      </div>
      {shown !== null && (
        <StatusDialog
          status={shown}
          d={draft}
          today={today}
          onChange={(p) => {
            setDraft((d) => ({ ...d, ...p }));
          }}
          busy={write.pending}
          error={write.message}
          onGo={() => void submit(shown)}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Section>
  );
}

function Thread(o: {
  r: OrderRequest;
  canWrite: boolean;
  busy: boolean;
  onPending: (p: boolean) => void;
  onDirty: (d: boolean) => void;
}) {
  const { r } = o;
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [visible, setVisible] = useState(true);
  const write = useWriteAction((key, req: ReplyOrderRequestRequest) =>
    unwrap(
      replyOrderRequest({
        path: { id: r.id },
        body: req,
        headers: headers(key),
      }),
    ),
  );
  const err = messageError(text, true);
  const send = async () => {
    o.onPending(true);
    const res = await write.run({
      body: text.trim(),
      visibleToCustomer: visible,
    });
    o.onPending(false);
    if (!res.ok) return;
    setText("");
    o.onDirty(false);
    reloadRequests(qc);
  };
  const bubble = (who: string, at: string, body: string, kind: "cust" | "staff" | "int", key: string) => (
    <li
      key={key}
      data-who={kind}
      className={cn(
        "flex max-w-4/5 flex-col gap-1 rounded-lg border p-2.5 text-sm",
        kind === "cust" ? "self-start bg-background" : "self-end",
        kind === "staff" && "bg-primary-soft",
        kind === "int" && "border-dashed border-st-amber-line bg-st-amber-bg",
      )}
    >
      <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{who}</span>
        {kind === "staff" && <StatusBadge hue="green">Khách thấy</StatusBadge>}
        {kind === "int" && <StatusBadge hue="gray">Nội bộ · khách không thấy</StatusBadge>}
        <span className="ml-auto tabular-nums">{formatDateTime(at)}</span>
      </span>
      <LongText text={body} />
    </li>
  );
  return (
    <Section title="Trao đổi với khách" aside={<span className="text-xs text-muted-foreground">Mới nhất ở dưới</span>}>
      <ul className="flex flex-col gap-2">
        {r.customerNote !== undefined &&
          r.customerNote !== "" &&
          bubble("Khách · qua website", r.createdAt, r.customerNote, "cust", "note")}
        {r.messages.map((m) =>
          bubble(
            m.authorType === "customer"
              ? "Khách · qua website"
              : m.authorType === "system"
                ? "Hệ thống"
                : (m.authorName ?? "Nhân viên"),
            m.createdAt,
            m.body,
            m.authorType === "customer" ? "cust" : m.visibleToCustomer ? "staff" : "int",
            m.id,
          ),
        )}
        {r.messages.length === 0 && (r.customerNote ?? "") === "" && (
          <li className="text-sm text-muted-foreground">Chưa có tin nào.</li>
        )}
      </ul>
      {o.canWrite && (
        <div className="mt-3 flex flex-col gap-2">
          <Field data-invalid={text.trim() !== "" && err !== null}>
            <FieldLabel htmlFor={`rq-viet-${r.id}`}>Viết tin</FieldLabel>
            <Textarea
              id={`rq-viet-${r.id}`}
              placeholder="Nhập nội dung (5–1000 ký tự)"
              maxLength={MSG_MAX + 200}
              value={text}
              disabled={write.pending}
              onChange={(e) => {
                setText(e.target.value);
                o.onDirty(e.target.value.trim() !== "");
              }}
            />
            {text.trim() !== "" && err !== null && <FieldError>{err}</FieldError>}
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <RadioGroup
              aria-label="Ai thấy tin này"
              className="flex gap-4"
              value={visible ? "customer" : "internal"}
              disabled={write.pending}
              onValueChange={(v) => {
                setVisible(v === "customer");
              }}
            >
              <span className="flex items-center gap-2">
                <RadioGroupItem id={`rq-kt-${r.id}`} value="customer" />
                <Label htmlFor={`rq-kt-${r.id}`}>Khách thấy</Label>
              </span>
              <span className="flex items-center gap-2">
                <RadioGroupItem id={`rq-nb-${r.id}`} value="internal" />
                <Label htmlFor={`rq-nb-${r.id}`}>Ghi chú nội bộ</Label>
              </span>
            </RadioGroup>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              {runeCount(text.trim())} / {MSG_MAX}
            </span>
            <Button size="sm" disabled={err !== null || o.busy || write.pending} onClick={() => void send()}>
              {write.pending ? "Đang gửi…" : "Gửi"}
            </Button>
          </div>
          {write.message !== null && (
            <p className="text-sm text-destructive" role="alert">
              {write.message}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Tin &quot;Khách thấy&quot; hiện ở trang đơn hàng của khách trên website.
          </p>
        </div>
      )}
    </Section>
  );
}

function History({ r }: { r: OrderRequest }) {
  return (
    <Section title="Lịch sử">
      <ol className="flex flex-col gap-2 text-sm">
        {historyEntries(r).map((e) => (
          <li key={e.key} className="grid grid-cols-[auto_1fr] gap-x-3">
            <span className="text-xs text-muted-foreground tabular-nums">{formatDateTime(e.at)}</span>
            <span className="min-w-0">
              <span className={e.what.startsWith("Chuyển sang") ? "font-medium" : ""}>{e.what}</span>
              <span className="block text-xs wrap-anywhere text-muted-foreground">{e.who}</span>
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function RequestPanel({
  id,
  canOrder,
  canManage,
  onDirty,
}: {
  id: string;
  canOrder: boolean;
  canManage: boolean;
  onDirty: (d: boolean) => void;
}) {
  const q = useRequest(id);
  const order = useRequestOrder(q.data?.orderId, canOrder);
  const [busy, setBusy] = useState(false);
  if (q.isError && q.error instanceof ApiError && q.error.status === 404)
    return (
      <div className="p-5">
        <EmptyBlock title="Không tìm thấy yêu cầu này" text="Yêu cầu không có hoặc đã bị xóa." />
      </div>
    );
  if (q.isError)
    return (
      <div className="p-5">
        <ErrorBlock
          what="yêu cầu"
          {...(q.error instanceof ApiError ? { requestId: q.error.requestId } : {})}
          onRetry={() => void q.refetch()}
        />
      </div>
    );
  if (q.data === undefined) return <LoadingLines rows={6} />;
  const r = q.data;
  const o = order.data;
  const closed = isClosed(r.status);
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
      <header className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 text-xl font-semibold wrap-anywhere">
            {KIND_TITLE[r.kind]} <Code>{r.ref}</Code>
          </h2>
          <StatusBadge hue={statusTone(r.status)}>{STATUS_TEXT[r.status]}</StatusBadge>
          {canOrder && !shippedCancel(r, o) && (
            <Button asChild variant="outline" size="sm" className="ml-auto">
              <Link to={`/don?mo=${r.orderId}`}>Mở đơn {r.orderCode}</Link>
            </Button>
          )}
        </div>
        <span className="text-xs text-muted-foreground">
          Gửi từ website lúc {formatDateTime(r.createdAt)} · cập nhật {formatDateTime(r.updatedAt)}
        </span>
      </header>
      {!closed && canManage && <StatusBlock r={r} busy={busy} onPending={setBusy} />}
      {!closed && !canManage && (
        <Alert>
          <AlertDescription>
            Bạn chỉ có quyền xem yêu cầu (thiếu quyền &quot;Xử lý yêu cầu về đơn hàng&quot;). Không gửi tin, không đổi
            trạng thái được.
          </AlertDescription>
        </Alert>
      )}
      <StateBox r={r} o={o} canOrder={canOrder} />
      <OrderBlock r={r} o={o} canOrder={canOrder} />
      <Lines r={r} />
      <Photos r={r} />
      <Thread r={r} canWrite={canManage && !closed} busy={busy} onPending={setBusy} onDirty={onDirty} />
      <History r={r} />
    </div>
  );
}
