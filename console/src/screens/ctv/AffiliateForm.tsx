// Popup Thêm CTV (plan docs/plan/ctv.md việc 1) và Sửa thông tin (mở từ menu Thao tác của hồ sơ, chủ shop 25/12): cùng
// một bộ ô.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ComponentProps } from "react";
import { Lock, Pencil, TriangleAlert, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
  createAffiliate,
  getAffiliateSettings,
  updateAffiliate,
  type AffiliateDetail,
  type AffiliateInput,
  type UpdateAffiliateRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  INPUT,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  cleanPhone,
  failToast,
  useLeaveGuard,
} from "../../shared/khung";
import { useAct } from "./AffiliateActions";
import {
  EMPTY_DRAFT,
  OPEN_TIERS,
  TIER_TEXT,
  buildCreate,
  buildUpdate,
  draftOf,
  identityWarning,
  validateAffiliate,
  type AffiliateDraft,
} from "./ctvRules";

function Text({
  id,
  label,
  error,
  ...input
}: { id: string; label: string; error?: string | undefined } & ComponentProps<typeof Input>) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} autoComplete="off" className={INPUT} aria-invalid={error !== undefined} {...input} />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

function Fields({
  draft,
  set,
  busy,
  errors,
  onOwner,
}: {
  draft: AffiliateDraft;
  set: (patch: Partial<AffiliateDraft>) => void;
  busy: boolean;
  errors: Partial<Record<keyof AffiliateDraft, string | undefined>>;
  /** SĐT đang thuộc người khác: mở hồ sơ đó. */
  onOwner: (() => void) | undefined;
}) {
  return (
    <>
      <Text
        id="ctv-ten"
        label="Họ tên *"
        placeholder="Nhập họ tên CTV"
        maxLength={120}
        disabled={busy}
        error={errors.fullName}
        value={draft.fullName}
        onChange={(e) => {
          set({ fullName: e.target.value });
        }}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col items-start gap-1">
          <Text
            id="ctv-sdt"
            label="Số điện thoại *"
            placeholder="VD: 0912 345 678"
            inputMode="tel"
            maxLength={20}
            disabled={busy}
            error={errors.phone}
            value={draft.phone}
            onChange={(e) => {
              set({ phone: e.target.value });
            }}
          />
          {onOwner !== undefined && (
            <Button variant="link" className="h-auto p-0 text-primary-strong max-md:h-9" onClick={onOwner}>
              Mở hồ sơ đó
            </Button>
          )}
        </div>
        <Text
          id="ctv-email"
          label="Email"
          placeholder="VD: ten@gmail.com"
          inputMode="email"
          maxLength={200}
          disabled={busy}
          error={errors.email}
          value={draft.email}
          onChange={(e) => {
            set({ email: e.target.value });
          }}
        />
      </div>
      <Field className="gap-1.5">
        <FieldLabel htmlFor="ctv-nhom">Nhóm</FieldLabel>
        <Select
          value={draft.tier}
          disabled={busy}
          onValueChange={(v) => {
            const tier = OPEN_TIERS.find((t) => t === v);
            if (tier !== undefined) set({ tier });
          }}
        >
          <SelectTrigger id="ctv-nhom" className={`w-full ${INPUT}`}>
            <SelectValue placeholder="Chọn nhóm" />
          </SelectTrigger>
          <SelectContent>
            {OPEN_TIERS.map((t) => (
              <SelectItem key={t} value={t}>
                {TIER_TEXT[t]}
              </SelectItem>
            ))}
            <SelectItem value="referrer" disabled>
              {TIER_TEXT.referrer} <Lock aria-label="Đang khóa" className="size-3.5" />
            </SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field className="gap-1.5" data-invalid={errors.channels !== undefined}>
        <FieldLabel htmlFor="ctv-kenh">Kênh</FieldLabel>
        <Textarea
          id="ctv-kenh"
          rows={3}
          maxLength={1000}
          placeholder="Mỗi dòng một link, VD: https://tiktok.com/@ten-kenh"
          aria-invalid={errors.channels !== undefined}
          disabled={busy}
          value={draft.channels}
          onChange={(e) => {
            set({ channels: e.target.value });
          }}
        />
        {errors.channels !== undefined && <FieldError>{errors.channels}</FieldError>}
      </Field>
    </>
  );
}

export function AffiliateForm({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  /** Mở hồ sơ: CTV vừa thêm, hoặc người đang giữ SĐT. */
  onOpen: (id: string) => void;
}) {
  const [draft, setDraft] = useState<AffiliateDraft>(EMPTY_DRAFT);
  const [tried, setTried] = useState(false);
  const qc = useQueryClient();
  const leave = useLeaveGuard("CTV");
  const create = useWriteAction((key, body: AffiliateInput) =>
    unwrap(createAffiliate({ body, headers: { "Idempotency-Key": key } })),
  );
  const busy = create.pending;
  leave.setDirty(JSON.stringify(draft) !== JSON.stringify(EMPTY_DRAFT));

  // Giai đoạn thử đã đủ người: vẫn thêm được, chỉ chưa duyệt được. Không đọc được cài đặt thì thôi nhắc.
  const settings = useQuery({
    queryKey: queryKey("affiliate", "settings"),
    queryFn: () => unwrap(getAffiliateSettings()),
  }).data;
  const full =
    settings !== undefined && settings.mode !== "on" && (settings.activeCount ?? 0) >= settings.pilotMaxActive;

  const errors = validateAffiliate(draft);
  const shown = tried ? errors : {};
  // Lỗi của máy chủ về SĐT chỉ đúng với số đã gửi.
  const [sentPhone, setSentPhone] = useState("");
  const same = cleanPhone(draft.phone) === sentPhone;
  const taken = same && create.error !== null ? phoneOwnerOf(create.error) : null;
  const phoneTaken = same && create.message !== null && isPhoneTaken(create.error);

  const set = (patch: Partial<AffiliateDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };

  // Lưu xong thì không nhận thêm: cú bấm thứ hai còn trúng nút sẽ gửi lại bằng khóa mới.
  const done = useRef(false);
  const save = async () => {
    if (done.current) return;
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    setSentPhone(cleanPhone(draft.phone));
    const r = await create.run(buildCreate(draft));
    if (!r.ok) {
      failToast("Chưa thêm được CTV", r.error);
      return;
    }
    done.current = true;
    leave.setDirty(false);
    void qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    toast.success("Đã thêm CTV");
    onOpen(r.data.id);
  };

  return (
    <>
      <Popup
        icon={UserPlus}
        title="Thêm CTV"
        text="Người mới ở trạng thái Chờ duyệt, xác thực và duyệt trong hồ sơ"
        busy={busy}
        onClose={() => {
          leave.guard(onClose);
        }}
      >
        <PopupBody className="gap-3">
          {full && (
            <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
              <TriangleAlert />
              <AlertDescription className="text-st-amber-fg">
                Đã đủ {settings.pilotMaxActive} CTV đang hoạt động của giai đoạn thử. Vẫn thêm được, nhưng chưa duyệt
                được người mới.
              </AlertDescription>
            </Alert>
          )}
          <Fields
            draft={draft}
            set={set}
            busy={busy}
            errors={{ ...shown, ...(phoneTaken ? { phone: create.message ?? undefined } : {}) }}
            onOwner={
              taken === null
                ? undefined
                : () => {
                    leave.guard(() => {
                      onOpen(taken);
                    });
                  }
            }
          />
          {same && create.message !== null && !phoneTaken && <PopupError>{create.message}</PopupError>}
        </PopupBody>
        <PopupFooter
          confirm="Lưu"
          icon={UserPlus}
          busy={busy}
          onCancel={() => {
            leave.guard(onClose);
          }}
          onConfirm={() => void save()}
        />
      </Popup>
      {leave.ask}
    </>
  );
}

export function AffiliateEditForm({
  detail,
  gone,
  onClose,
  onOpen,
}: {
  detail: AffiliateDetail;
  /** Hồ sơ vừa đổi (bị xóa, mất quyền): không lưu được nữa. */
  gone: boolean;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const a = detail.affiliate;
  // Chỉ giữ ô đã sửa: ô chưa đụng theo bản mới nhất, để không ghi đè việc người khác vừa làm.
  const [patch, setPatch] = useState<Partial<AffiliateDraft>>({});
  const [tried, setTried] = useState(false);
  const saved = draftOf(a);
  const draft = { ...saved, ...patch };
  const leave = useLeaveGuard("Hồ sơ CTV");
  leave.setDirty(JSON.stringify(draft) !== JSON.stringify(saved));
  const act = useAct(
    (key, body: UpdateAffiliateRequest & { id: string }) => {
      const { id, ...data } = body;
      return unwrap(updateAffiliate({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
    },
    "Đã lưu thông tin",
    "Chưa lưu được thông tin",
    onClose,
  );
  const busy = act.busy;
  const errors = validateAffiliate(draft);
  const shown = tried ? errors : {};
  // Lỗi của máy chủ về SĐT chỉ đúng với số đã gửi.
  const [sentPhone, setSentPhone] = useState("");
  const same = cleanPhone(draft.phone) === sentPhone;
  const phoneTaken = same && act.code === "affiliate_phone_taken";
  const taken = same ? phoneOwnerOf(act.error) : null;
  const warning = identityWarning(a, draft);
  const close = () => {
    leave.guard(onClose);
  };
  const save = () => {
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    setSentPhone(cleanPhone(draft.phone));
    void act.run({ id: a.id, ...buildUpdate(draft, a.version) });
  };
  return (
    <>
      <Popup
        icon={Pencil}
        title="Sửa thông tin CTV"
        text={`${a.fullName} · ${a.code ?? "Chưa có mã"}`}
        busy={busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          <Fields
            draft={draft}
            set={(p) => {
              setPatch((d) => ({ ...d, ...p }));
            }}
            busy={busy}
            errors={{ ...shown, ...(phoneTaken ? { phone: act.message ?? undefined } : {}) }}
            onOwner={
              taken === null
                ? undefined
                : () => {
                    leave.guard(() => {
                      onOpen(taken);
                    });
                  }
            }
          />
          {warning !== null && (
            <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
              <TriangleAlert />
              <AlertDescription className="text-st-amber-fg">{warning}</AlertDescription>
            </Alert>
          )}
          {gone ? (
            <PopupError>Hồ sơ đã đổi, không còn sửa được. Đóng lại để xem bản mới.</PopupError>
          ) : (
            act.message !== null && !phoneTaken && <PopupError>{act.message}</PopupError>
          )}
        </PopupBody>
        <PopupFooter confirm="Lưu" icon={Pencil} busy={busy} disabled={gone} onCancel={close} onConfirm={save} />
      </Popup>
      {leave.ask}
    </>
  );
}

const isPhoneTaken = (e: unknown) => e instanceof ApiError && e.code === "affiliate_phone_taken";

/** Hồ sơ đang giữ SĐT, để đưa link mở; máy chủ không kèm thì chỉ báo lỗi. */
function phoneOwnerOf(e: unknown): string | null {
  const id = e instanceof ApiError && isPhoneTaken(e) ? e.details.affiliateId : undefined;
  return typeof id === "string" ? id : null;
}
