// Nút việc và các popup thao tác trên hồ sơ CTV (plan docs/plan/ctv.md việc 2). Nút nào hiện, khóa vì sao: actionsOf.
// Ghi qua useWriteAction, đang ghi thì khóa cả popup. 409: tải bản mới, giữ phần đang gõ, bấm lại mới ghi.
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Ban,
  ChevronDown,
  CirclePause,
  CirclePlay,
  CircleSlash,
  Coins,
  Link2,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  approveAffiliate,
  changeAffiliateCode,
  createAffiliateAdjustment,
  createAffiliateChangeRequest,
  eraseAffiliatePersonalData,
  setAffiliateStatus,
  verifyAffiliateIdentity,
  type AdjustmentRequest,
  type AffiliateBalances,
  type AffiliateChangeRequest,
  type AffiliateDetail,
  type AffiliateStatusRequest,
  type ApproveAffiliateRequest,
  type ChangeCodeRequest,
  type VerifyIdentityRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  INPUT,
  LockedItem,
  Money,
  MoneyInput,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TEXT_LATER,
  failToast,
  isConflict,
  parseMoney,
  useLeaveGuard,
  usePerms,
  type PopupTone,
} from "../../shared/khung";
import {
  ACTION_TEXT,
  METHODS,
  METHOD_TEXT,
  OPEN_TIERS,
  TIER_TEXT,
  adjustPreview,
  erasePhrase,
  longNumberError,
  primaryOf,
  samePhrase,
  validateAdjust,
  type Action,
  type ActionId,
  type AdjustDraft,
} from "./ctvRules";
import { TEXT_SELF_PROFILE, duplicateIdentity } from "./requestRules";

const ICON: Readonly<Record<ActionId, LucideIcon>> = {
  verify: ShieldCheck,
  approve: BadgeCheck,
  resume: CirclePlay,
  edit: Pencil,
  suspend: CirclePause,
  reject: Ban,
  close: CircleSlash,
  code: RefreshCw,
  attach: Link2,
  adjust: Coins,
  erase: Trash2,
};

/** Menu Thao tác (mọi việc trừ nút đặc) và nút đặc. */
export function ActionButtons({
  actions,
  manage,
  onDo,
}: {
  actions: readonly Action[];
  /** Có quyền quản lý: hiện các mục chưa làm. */
  manage: boolean;
  onDo: (id: ActionId) => void;
}) {
  const main = primaryOf(actions);
  const rest = actions.filter((a) => a !== main);
  const MainIcon = main === undefined ? undefined : ICON[main.id];
  return (
    <>
      {(rest.length > 0 || manage) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="lg" className="h-10 max-md:h-11">
              Thao tác <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {rest.map((a) => {
              const Icon = ICON[a.id];
              return (
                <DropdownMenuItem
                  key={a.id}
                  disabled={a.locked !== undefined}
                  variant={a.id === "erase" ? "destructive" : "default"}
                  className="py-1.5"
                  onSelect={() => {
                    onDo(a.id);
                  }}
                >
                  <Icon />
                  <span>
                    {ACTION_TEXT[a.id]}
                    {a.locked !== undefined && <span className="block text-xs">{a.locked}</span>}
                  </span>
                </DropdownMenuItem>
              );
            })}
            {manage && (
              <>
                <LockedItem text="Nhắn tin cho CTV" />
                <LockedItem text="Gộp CTV" />
                <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {main !== undefined && MainIcon !== undefined && (
        <Button
          size="lg"
          className="h-10 max-md:h-11 max-md:flex-1"
          disabled={main.locked !== undefined}
          onClick={() => {
            onDo(main.id);
          }}
        >
          <MainIcon /> {ACTION_TEXT[main.id]}
        </Button>
      )}
    </>
  );
}

export interface PopupProps {
  detail: AffiliateDetail;
  /** Việc này trên hồ sơ hiện tại; undefined: hồ sơ đã đổi, không làm được nữa. */
  action: Action | undefined;
  onClose: () => void;
}

/** Popup của việc đang làm; Sửa thông tin dùng bộ ô của Thêm CTV (AffiliateForm). */
export function ActionPopup({ id, ...p }: PopupProps & { id: Exclude<ActionId, "edit" | "attach"> }) {
  switch (id) {
    case "verify":
      return <VerifyPopup {...p} />;
    case "approve":
      return <ApprovePopup {...p} />;
    case "code":
      return <CodePopup {...p} />;
    case "adjust":
      return <AdjustPopup {...p} />;
    case "erase":
      return <ErasePopup {...p} />;
    case "resume":
    case "suspend":
    case "reject":
    case "close":
      return <StatusPopup kind={id} {...p} />;
  }
}

const TEXT_CODE_TAKEN = "Mã này đã từng dùng, không cấp lại. Nhập mã khác";

/** Câu riêng của hồ sơ CTV, cho cả toast và popup; lỗi khác dùng câu chung. */
function textOf(e: unknown): string | undefined {
  if (isConflict(e))
    return "Người khác vừa sửa hồ sơ này. Đã tải bản mới, phần bạn nhập vẫn còn. Xem lại rồi bấm lần nữa.";
  if (!(e instanceof ApiError)) return undefined;
  const same = duplicateIdentity(e);
  if (same !== null) return same.text;
  if (e.code === "self_approval") return TEXT_SELF_PROFILE;
  // Câu chung của mã này nói về đơn.
  if (e.code === "invalid_transition") return "Hồ sơ đang ở trạng thái không làm được việc này. Đã tải bản mới.";
  return e.code === "code_taken" ? TEXT_CODE_TAKEN : undefined;
}

/** Một lần ghi của popup: khóa khi đang ghi, 409 thì tải bản mới và ở lại, xong thì đóng. */
export function useAct<T, R>(
  send: (key: string, body: T) => Promise<R>,
  /** Câu báo xong; hàm khi câu tùy theo máy chủ trả gì. */
  done: string | ((r: R) => string),
  failed: string,
  onClose: () => void,
) {
  const qc = useQueryClient();
  const write = useWriteAction(send);
  // Xong rồi thì không nhận thêm: cú bấm thứ hai còn trúng nút sẽ gửi lại bằng khóa mới.
  const finished = useRef(false);
  const run = async (body: T) => {
    if (finished.current) return;
    const r = await write.run(body);
    if (r.ok) {
      finished.current = true;
      toast.success(typeof done === "string" ? done : done(r.data));
      onClose();
      void qc.invalidateQueries({ queryKey: queryKey("affiliate") });
      return;
    }
    failToast(failed, textOf(r.error) ?? r.error);
    // Hồ sơ đã đổi ở máy chủ (409, hay không còn đúng trạng thái): lấy bản mới, giữ phần đang gõ.
    if (isConflict(r.error) || (r.error instanceof ApiError && r.error.status === 422)) {
      await qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    }
  };
  const code = write.error instanceof ApiError ? write.error.code : null;
  const message = textOf(write.error) ?? write.message;
  return { run, busy: write.pending, error: write.error, code, message };
}

/** Khung chung của popup thao tác: tên người đang làm, lỗi, chân nút; còn chữ đang gõ thì hỏi trước khi đóng. */
export function ActPopup({
  icon,
  tone = "primary",
  title,
  text,
  detail,
  action,
  dirty,
  busy,
  error,
  confirm,
  disabled = false,
  onConfirm,
  onClose,
  children,
}: PopupProps & {
  icon: LucideIcon;
  tone?: PopupTone;
  title: string;
  text: string;
  dirty: boolean;
  busy: boolean;
  error: string | null;
  confirm: string;
  disabled?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  const leave = useLeaveGuard("Hồ sơ CTV");
  leave.setDirty(dirty);
  const close = () => {
    leave.guard(onClose);
  };
  const stale =
    action === undefined ? "Hồ sơ đã đổi, không còn làm được việc này. Đóng lại để xem bản mới." : action.locked;
  const a = detail.affiliate;
  return (
    <>
      <Popup icon={icon} tone={tone} title={title} text={text} busy={busy} onClose={close}>
        <PopupBody className="gap-3">
          <div className="rounded-lg bg-muted px-3 py-2">
            <span className="font-semibold">{a.fullName}</span>
            <span className="text-foreground-mid tabular-nums"> · {a.code ?? "Chưa có mã"}</span>
          </div>
          {children}
          {stale !== undefined ? <PopupError>{stale}</PopupError> : error !== null && <PopupError>{error}</PopupError>}
        </PopupBody>
        <PopupFooter
          confirm={confirm}
          icon={icon}
          danger={tone === "danger"}
          busy={busy}
          disabled={disabled || stale !== undefined}
          onCancel={close}
          onConfirm={onConfirm}
        />
      </Popup>
      {leave.ask}
    </>
  );
}

export function Note({
  id,
  label,
  value,
  placeholder,
  help,
  error,
  disabled,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  help?: string;
  error?: string | undefined;
  disabled: boolean;
  /** Bỏ trống: không cắt chữ khi gõ, nơi gọi tự báo quá dài. */
  max?: number;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        rows={3}
        maxLength={max}
        placeholder={placeholder}
        aria-invalid={error !== undefined}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {help !== undefined && <FieldDescription>{help}</FieldDescription>}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

const TILE = "min-h-11 cursor-pointer gap-2.5 rounded-lg border px-3 py-2 font-normal hover:bg-muted";
const TILE_ON = "border-primary bg-primary-soft font-medium hover:bg-primary-soft";

export function Tiles<K extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: readonly { key: K; text: string }[];
  value: K | undefined;
  disabled: boolean;
  onChange: (k: K) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <RadioGroup
        aria-label={label}
        className="grid grid-cols-2 gap-2"
        value={value ?? ""}
        disabled={disabled}
        onValueChange={(v) => {
          const hit = options.find((o) => o.key === v);
          if (hit !== undefined) onChange(hit.key);
        }}
      >
        {options.map((o) => (
          <Label key={o.key} className={cn(TILE, value === o.key && TILE_ON)}>
            <RadioGroupItem value={o.key} />
            {o.text}
          </Label>
        ))}
      </RadioGroup>
    </div>
  );
}

function VerifyPopup(p: PopupProps) {
  const { id, version } = p.detail.affiliate;
  const [method, setMethod] = useState<VerifyIdentityRequest["method"]>();
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const act = useAct(
    (key, body: VerifyIdentityRequest & { id: string }) => {
      const { id: target, ...data } = body;
      return unwrap(verifyAffiliateIdentity({ path: { id: target }, body: data, headers: { "Idempotency-Key": key } }));
    },
    "Đã xác thực danh tính",
    "Chưa lưu được xác thực",
    p.onClose,
  );
  const noteError = longNumberError(note);
  return (
    <ActPopup
      {...p}
      icon={ShieldCheck}
      title="Xác thực danh tính"
      text="Ghi lại đã xác thực bằng cách nào"
      dirty={method !== undefined || note !== ""}
      busy={act.busy}
      error={act.message}
      confirm="Lưu"
      onConfirm={() => {
        setTried(true);
        if (method === undefined || noteError !== undefined) return;
        const trimmed = note.trim();
        void act.run({ id, version, method, ...(trimmed === "" ? {} : { note: trimmed }) });
      }}
    >
      <Tiles
        label="Cách xác thực *"
        options={METHODS.map((m) => ({ key: m, text: METHOD_TEXT[m] }))}
        value={method}
        disabled={act.busy}
        onChange={setMethod}
      />
      {tried && method === undefined && <FieldError>Chọn cách xác thực</FieldError>}
      <Note
        id="ctv-ghi-chu"
        label="Ghi chú"
        placeholder="VD: đã gọi video, khuôn mặt khớp"
        help="Không ghi số giấy tờ, không lưu ảnh giấy tờ."
        max={200}
        disabled={act.busy}
        value={note}
        error={noteError}
        onChange={setNote}
      />
    </ActPopup>
  );
}

const CODE_OK = /^[A-Za-z0-9]{4,12}$/u;
const codeFormatError = (code: string) =>
  code !== "" && !CODE_OK.test(code) ? "Mã từ 4 đến 12 chữ không dấu hoặc số, VD: HANH001" : undefined;

/** Ô mã để trống thì tự cấp. `taken`: máy chủ báo mã đã từng dùng. */
function CodeField({
  value,
  error,
  disabled,
  onChange,
}: {
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor="ctv-ma">Mã CTV</FieldLabel>
      <Input
        id="ctv-ma"
        autoComplete="off"
        maxLength={12}
        placeholder="VD: HANH001"
        className={cn(INPUT, "uppercase placeholder:normal-case")}
        aria-invalid={error !== undefined}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          onChange(e.target.value.trim());
        }}
      />
      <FieldDescription>Để trống thì hệ thống tự cấp: tên + 3 số.</FieldDescription>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

function ApprovePopup(p: PopupProps) {
  const a = p.detail.affiliate;
  const first = OPEN_TIERS.find((t) => t === a.tier) ?? "ctv";
  const [tier, setTier] = useState<(typeof OPEN_TIERS)[number]>(first);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState("");
  const act = useAct(
    (key, body: ApproveAffiliateRequest & { id: string }) => {
      const { id, ...data } = body;
      return unwrap(approveAffiliate({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
    },
    "Đã duyệt, CTV đã có mã và link",
    "Chưa duyệt được",
    p.onClose,
  );
  const taken = act.code === "code_taken" && sent === code;
  const error = codeFormatError(code) ?? (taken ? TEXT_CODE_TAKEN : undefined);
  return (
    <ActPopup
      {...p}
      icon={BadgeCheck}
      title="Duyệt CTV"
      text="Duyệt xong CTV có mã và link giới thiệu"
      dirty={code !== "" || tier !== first}
      busy={act.busy}
      error={act.code === "code_taken" ? null : act.message}
      confirm="Duyệt"
      onConfirm={() => {
        if (codeFormatError(code) !== undefined) return;
        setSent(code);
        void act.run({ id: a.id, version: a.version, tier, ...(code === "" ? {} : { code: code.toUpperCase() }) });
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel htmlFor="ctv-nhom-duyet">Nhóm</FieldLabel>
        <Select
          value={tier}
          disabled={act.busy}
          onValueChange={(v) => {
            const hit = OPEN_TIERS.find((t) => t === v);
            if (hit !== undefined) setTier(hit);
          }}
        >
          <SelectTrigger id="ctv-nhom-duyet" className={`w-full ${INPUT}`}>
            <SelectValue placeholder="Chọn nhóm" />
          </SelectTrigger>
          <SelectContent>
            {OPEN_TIERS.map((t) => (
              <SelectItem key={t} value={t}>
                {TIER_TEXT[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <CodeField value={code} error={error} disabled={act.busy} onChange={setCode} />
    </ActPopup>
  );
}

function CodePopup(p: PopupProps) {
  const a = p.detail.affiliate;
  const [code, setCode] = useState("");
  const [sent, setSent] = useState("");
  const act = useAct(
    (key, body: ChangeCodeRequest & { id: string }) => {
      const { id, ...data } = body;
      return unwrap(changeAffiliateCode({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
    },
    "Đã đổi mã",
    "Chưa đổi được mã",
    p.onClose,
  );
  const taken = act.code === "code_taken" && sent === code;
  return (
    <ActPopup
      {...p}
      icon={RefreshCw}
      tone="warning"
      title="Đổi mã CTV?"
      text="Link cũ sẽ không còn tác dụng. Mã cũ không cấp lại"
      dirty={code !== ""}
      busy={act.busy}
      error={act.code === "code_taken" ? null : act.message}
      confirm="Đổi mã"
      onConfirm={() => {
        if (codeFormatError(code) !== undefined) return;
        setSent(code);
        void act.run({ id: a.id, version: a.version, ...(code === "" ? {} : { code: code.toUpperCase() }) });
      }}
    >
      <CodeField
        value={code}
        error={codeFormatError(code) ?? (taken ? TEXT_CODE_TAKEN : undefined)}
        disabled={act.busy}
        onChange={setCode}
      />
    </ActPopup>
  );
}

type StatusKind = "resume" | "suspend" | "reject" | "close";

const STATUS_ACT: Readonly<
  Record<
    StatusKind,
    { to: AffiliateStatusRequest["status"]; tone: PopupTone; title: string; text: string; done: string }
  >
> = {
  resume: {
    to: "active",
    tone: "primary",
    title: "Kích hoạt lại CTV?",
    text: "Mã và link dùng lại được",
    done: "Đã kích hoạt lại",
  },
  suspend: {
    to: "suspended",
    tone: "warning",
    title: "Tạm dừng CTV?",
    text: "Mã ngừng dùng, tiền cũ vẫn giữ. Kích hoạt lại được",
    done: "Đã tạm dừng",
  },
  reject: {
    to: "rejected",
    tone: "danger",
    title: "Từ chối đăng ký?",
    text: "Người này không thành CTV",
    done: "Đã từ chối",
  },
  close: {
    to: "closed",
    tone: "danger",
    title: "Đóng CTV?",
    text: "Mã ngừng hẳn, không kích hoạt lại được. Tiền cũ vẫn giữ",
    done: "Đã đóng CTV",
  },
};

function StatusPopup({ kind, ...p }: PopupProps & { kind: StatusKind }) {
  const a = p.detail.affiliate;
  const meta = STATUS_ACT[kind];
  const needReason = kind !== "resume";
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const act = useAct(
    (key, body: AffiliateStatusRequest & { id: string }) => {
      const { id, ...data } = body;
      return unwrap(setAffiliateStatus({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
    },
    meta.done,
    "Chưa đổi được trạng thái",
    p.onClose,
  );
  const short = needReason && Array.from(reason.trim()).length < 3;
  return (
    <ActPopup
      {...p}
      icon={ICON[kind]}
      tone={meta.tone}
      title={meta.title}
      text={meta.text}
      dirty={reason !== ""}
      busy={act.busy}
      error={act.message}
      confirm={ACTION_TEXT[kind]}
      onConfirm={() => {
        setTried(true);
        if (short) return;
        void act.run({
          id: a.id,
          version: a.version,
          status: meta.to,
          ...(needReason ? { reason: reason.trim() } : {}),
        });
      }}
    >
      {needReason && (
        <Note
          id="ctv-ly-do"
          label="Lý do *"
          placeholder="Nhập lý do, VD: CTV xin nghỉ"
          max={500}
          disabled={act.busy}
          value={reason}
          error={tried && short ? "Nhập lý do, ít nhất 3 chữ" : undefined}
          onChange={setReason}
        />
      )}
    </ActPopup>
  );
}

function AdjustPopup(p: PopupProps) {
  const { owner } = usePerms();
  const id = p.detail.affiliate.id;
  const balance = p.detail.balances.approved;
  const [draft, setDraft] = useState<AdjustDraft>({ sign: "add", amount: "", reason: "" });
  const [tried, setTried] = useState(false);
  const act = useAct(
    (
      key,
      body: AdjustmentRequest & { id: string; ask: boolean },
    ): Promise<AffiliateBalances | AffiliateChangeRequest> => {
      const { id: target, ask: request, ...data } = body;
      return request
        ? unwrap(
            createAffiliateChangeRequest({
              body: { kind: "adjustment", affiliateId: target, ...data },
              headers: { "Idempotency-Key": key },
            }),
          )
        : unwrap(createAffiliateAdjustment({ path: { id: target }, body: data, headers: { "Idempotency-Key": key } }));
    },
    (r) =>
      "status" in r && r.status === "open"
        ? "Đã gửi duyệt. Người khác duyệt xong mới cộng tiền"
        : "Đã điều chỉnh số dư",
    "Chưa điều chỉnh được",
    p.onClose,
  );
  // Cộng tiền cần người thứ hai duyệt; trừ tiền, hay Chủ shop làm, thì có hiệu lực ngay.
  const ask = draft.sign === "add" && !owner;
  const errors = validateAdjust(draft);
  const shown = tried ? errors : {};
  const amount = errors.amount === undefined ? parseMoney(draft.amount) : null;
  const set = (patch: Partial<AdjustDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };
  return (
    <ActPopup
      {...p}
      icon={Coins}
      title="Điều chỉnh số dư"
      text={
        ask
          ? "Cộng tiền cần người khác duyệt mới có hiệu lực"
          : "Ghi thêm một dòng vào sổ. Dòng cũ không sửa, không xóa được"
      }
      dirty={draft.amount !== "" || draft.reason !== ""}
      busy={act.busy}
      error={act.message}
      confirm={ask ? "Gửi duyệt" : "Lưu"}
      onConfirm={() => {
        setTried(true);
        if (amount === null || errors.reason !== undefined) return;
        void act.run({ id, ask, amount: draft.sign === "add" ? amount : -amount, reason: draft.reason.trim() });
      }}
    >
      <Tiles
        label="Cộng hay trừ"
        options={[
          { key: "add", text: "Cộng thêm" },
          { key: "sub", text: "Trừ bớt" },
        ]}
        value={draft.sign}
        disabled={act.busy}
        onChange={(sign) => {
          set({ sign });
        }}
      />
      <Field className="gap-1.5" data-invalid={shown.amount !== undefined}>
        <FieldLabel htmlFor="ctv-tien">Số tiền *</FieldLabel>
        <MoneyInput
          id="ctv-tien"
          label="Số tiền"
          placeholder="VD: 50.000"
          value={draft.amount}
          disabled={act.busy}
          invalid={shown.amount !== undefined}
          onChange={(v) => {
            set({ amount: v });
          }}
        />
        {shown.amount !== undefined && <FieldError>{shown.amount}</FieldError>}
        <p className="text-small text-foreground-mid" aria-live="polite">
          Được duyệt: trước <Money value={balance} className="font-semibold text-foreground" />
          {amount !== null && (
            <>
              {ask ? ", duyệt xong " : ", sau "}
              <Money
                value={adjustPreview(balance, draft.sign, amount)}
                className={cn(
                  "font-semibold text-foreground",
                  adjustPreview(balance, draft.sign, amount) < 0 && "text-st-red-fg [&>span]:text-st-red-fg",
                )}
              />
            </>
          )}
        </p>
      </Field>
      <Note
        id="ctv-ly-do-tien"
        label="Lý do *"
        placeholder="VD: Thưởng thêm đợt bán Tết"
        help="Ít nhất 10 chữ."
        max={500}
        disabled={act.busy}
        value={draft.reason}
        error={shown.reason}
        onChange={(reason) => {
          set({ reason });
        }}
      />
    </ActPopup>
  );
}

function ErasePopup(p: PopupProps) {
  const a = p.detail.affiliate;
  const phrase = erasePhrase(a);
  const [typed, setTyped] = useState("");
  const act = useAct(
    (key, body: { id: string; version: number }) =>
      unwrap(
        eraseAffiliatePersonalData({
          path: { id: body.id },
          body: { version: body.version },
          headers: { "Idempotency-Key": key },
        }),
      ),
    "Đã xóa hồ sơ CTV",
    "Chưa xóa được",
    p.onClose,
  );
  const ok = samePhrase(typed, phrase);
  return (
    <ActPopup
      {...p}
      icon={Trash2}
      tone="danger"
      title="Xóa hồ sơ CTV?"
      text="Hồ sơ ẩn khỏi các màn, chỉ còn xem ở ô lọc Đã xóa. Sổ và kỳ chi cũ vẫn giữ"
      dirty={typed !== ""}
      busy={act.busy}
      error={act.message}
      confirm="Xóa"
      disabled={!ok}
      onConfirm={() => {
        if (ok) void act.run({ id: a.id, version: a.version });
      }}
    >
      <Field className="gap-1.5">
        <FieldLabel htmlFor="ctv-go-lai">
          <span>
            Gõ lại {a.code === undefined ? "họ tên" : "mã"} <span className="font-semibold">{phrase}</span> để xóa
          </span>
        </FieldLabel>
        <Input
          id="ctv-go-lai"
          autoComplete="off"
          className={INPUT}
          placeholder={a.code === undefined ? "Nhập họ tên CTV" : "Nhập mã CTV"}
          disabled={act.busy}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
          }}
        />
      </Field>
    </ActPopup>
  );
}
