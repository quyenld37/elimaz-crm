// Thêm, sửa chiến dịch giảm giá (plan docs/plan/khuyen-mai.md việc 6). Lưu xong là bản nháp, giá chưa đổi; hộp xem trước
// mở tiếp để bật.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { toast } from "sonner";
import type { WebCampaign, WebCampaignAppliesTo, WebCampaignScope } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import {
  DateField,
  ErrorBlock,
  FormDialog,
  FormFooter,
  INPUT,
  Labeled,
  LoadingLines,
  LockedField,
  Section,
  TimeSelects,
  failToast,
  formatDateTime,
  formatMoney,
  isConflict,
  useLeaveGuard,
  useReport,
  type FormReport,
} from "../../shared/khung";
import { TargetPicker } from "./TargetPicker";
import { createCampaign, reloadCampaigns, saveCampaign, useCampaign, useCap } from "./campaignApi";
import {
  EMPTY_CAMPAIGN,
  NAME_MAX,
  PLACE_TEXT,
  draftErrors,
  draftOf,
  savedTargets,
  toInput,
  vnMoment,
  type CampaignDraft,
  type DraftErrors,
} from "./campaignRules";

interface Props {
  onClose: () => void;
  onSaved: (c: WebCampaign) => void;
}

export function CampaignForm({ id, onClose, onSaved }: Props & { id: string | null }) {
  const leave = useLeaveGuard("Chiến dịch");
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) leave.guard(onClose);
  };
  const inner: Props & FormReport = {
    onClose: close,
    onSaved,
    report: (dirty, saving) => {
      leave.setDirty(dirty);
      busy.current = saving;
    },
  };
  return (
    <FormDialog
      title={id === null ? "Thêm chiến dịch" : "Sửa chiến dịch"}
      text="Nhập mức giảm, sản phẩm và thời gian rồi lưu"
      onClose={close}
    >
      {id === null ? <Editor {...inner} /> : <EditLoader id={id} {...inner} />}
      {leave.ask}
    </FormDialog>
  );
}

function EditLoader({ id, ...p }: Props & FormReport & { id: string }) {
  const q = useCampaign(id);
  /** Bản đang sửa: chỉ đổi khi người dùng bấm tải bản mới, không đổi lúc đang gõ. */
  const [base, setBase] = useState<WebCampaign | null>(null);
  if (base === null && q.data !== undefined && q.isFetchedAfterMount) setBase(q.data);
  if (base !== null) {
    if (base.state === "enabled") {
      return <p className="p-6 text-foreground-mid">Chiến dịch đang bật. Tạm dừng trước rồi mới sửa được.</p>;
    }
    return (
      <Editor
        key={base.revision}
        old={base}
        {...p}
        onReload={async () => {
          const r = await q.refetch();
          if (r.data !== undefined) setBase(r.data);
        }}
      />
    );
  }
  if (q.isError) return <ErrorBlock error={q.error} what="chiến dịch" onRetry={() => void q.refetch()} />;
  return (
    <div className="p-6">
      <LoadingLines n={6} />
    </div>
  );
}

function Editor({ old, onReload, ...p }: Props & FormReport & { old?: WebCampaign; onReload?: () => Promise<void> }) {
  const qc = useQueryClient();
  const cap = useCap();
  const [first] = useState(() => (old === undefined ? EMPTY_CAMPAIGN : draftOf(old, savedTargets(old))));
  const [d, setD] = useState<CampaignDraft>(first);
  const [tried, setTried] = useState(false);
  const create = useWriteAction(createCampaign);
  const update = useWriteAction(saveCampaign);
  const write = old === undefined ? create : update;
  // Lưu xong thì không nhận cú bấm nữa, để không tạo hai chiến dịch.
  const taken = useRef(false);
  useReport(p, JSON.stringify(d) !== JSON.stringify(first), write.pending);
  const errors = draftErrors(d, cap);
  const conflict = isConflict(write.error);

  const save = async () => {
    if (taken.current) return;
    setTried(true);
    if (Object.keys(errors).length > 0) {
      toast.warning("Chưa lưu được chiến dịch", { description: "Còn ô chưa đúng, xem chữ đỏ ở từng ô." });
      return;
    }
    taken.current = true;
    const campaign = toInput(d);
    const r =
      old === undefined
        ? await create.run(campaign)
        : await update.run({ id: old.id, revision: old.revision, campaign });
    if (!r.ok) {
      taken.current = false;
      failToast("Chưa lưu được chiến dịch", isConflict(r.error) ? "Người khác vừa sửa chiến dịch này" : r.error);
      return;
    }
    p.report(false, false);
    reloadCampaigns(qc);
    toast.success(`Đã lưu ${campaign.name}`, { description: "Giá chưa đổi. Xem trước rồi bật chiến dịch." });
    p.onSaved(r.data);
  };

  return (
    <>
      <Body
        d={d}
        errors={tried ? errors : {}}
        cap={cap}
        busy={write.pending}
        onChange={(x) => {
          setD((now) => ({ ...now, ...x }));
        }}
      />
      <FormFooter
        failed={conflict ? "Người khác vừa sửa chiến dịch này." : write.message}
        action={
          conflict && onReload !== undefined ? (
            <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => void onReload()}>
              Bỏ phần đang sửa, tải bản mới
            </Button>
          ) : undefined
        }
        busy={write.pending}
        disabled={conflict}
        onCancel={p.onClose}
        onSave={() => void save()}
      />
    </>
  );
}

const SCOPES: readonly { key: WebCampaignScope; text: string }[] = [
  { key: "categories", text: "Chọn danh mục" },
  { key: "products", text: "Chọn sản phẩm" },
  { key: "all", text: "Mọi sản phẩm" },
];
const PLACES: readonly { key: WebCampaignAppliesTo; text: string }[] = [
  { key: "web", text: PLACE_TEXT.web },
  { key: "all_orders", text: PLACE_TEXT.all_orders },
];

function Pick<K extends string>({
  label,
  options,
  value,
  disabled,
  className,
  onChange,
}: {
  label: string;
  options: readonly { key: K; text: string }[];
  value: K;
  disabled: boolean;
  className?: string;
  onChange: (k: K) => void;
}) {
  return (
    <RadioGroup
      aria-label={label}
      value={value}
      disabled={disabled}
      className={cn("grid gap-2", className)}
      onValueChange={(v) => {
        const hit = options.find((o) => o.key === v);
        if (hit !== undefined) onChange(hit.key);
      }}
    >
      {options.map((o) => (
        <Label
          key={o.key}
          className={cn(
            "min-h-11 cursor-pointer gap-2.5 rounded-lg border px-3 py-2 font-normal",
            o.key === value && "border-primary bg-primary-soft font-medium",
          )}
        >
          <RadioGroupItem value={o.key} />
          {o.text}
        </Label>
      ))}
    </RadioGroup>
  );
}

function Moment({
  id,
  label,
  day,
  time,
  min,
  error,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  day: string;
  time: string;
  min?: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (day: string, time: string) => void;
}) {
  return (
    <Labeled id={id} label={`${label} *`} error={error}>
      <div className="flex flex-wrap items-center gap-2">
        <DateField
          id={id}
          label={label}
          className="min-w-36 flex-1"
          {...(min === undefined ? {} : { min })}
          disabled={disabled}
          invalid={error !== undefined}
          value={day}
          onChange={(v) => {
            onChange(v, time);
          }}
        />
        <div className="flex items-center gap-2">
          <TimeSelects
            label={label}
            hour={time.slice(0, 2)}
            minute={time.slice(3, 5)}
            disabled={disabled}
            invalid={error !== undefined}
            onChange={(h, m) => {
              onChange(day, `${h}:${m}`);
            }}
          />
        </div>
      </div>
    </Labeled>
  );
}

function Toggle({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={onChange} />
      <Label htmlFor={id} className="flex-col items-start gap-0.5 font-normal">
        <span className="font-medium">{label}</span>
        <span className="text-xs leading-4 text-foreground-mid">{hint}</span>
      </Label>
    </div>
  );
}

function Body({
  d,
  errors: e,
  cap,
  busy,
  onChange,
}: {
  d: CampaignDraft;
  errors: DraftErrors;
  cap: number | undefined;
  busy: boolean;
  onChange: (patch: Partial<CampaignDraft>) => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-5xl gap-4 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6">
        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          <Section title="Thông tin" className="grid gap-4 sm:grid-cols-2">
            <Labeled id="cd-ten" label="Tên chiến dịch *" error={e.name} className="sm:col-span-2">
              <Input
                id="cd-ten"
                className={INPUT}
                autoComplete="off"
                maxLength={NAME_MAX}
                placeholder="VD: Cuối tuần giảm áo sơ mi"
                disabled={busy}
                aria-invalid={e.name !== undefined}
                value={d.name}
                onChange={(x) => {
                  onChange({ name: x.target.value });
                }}
              />
            </Labeled>
            <Labeled
              id="cd-phan-tram"
              label="Giảm % *"
              error={e.percent}
              hint={cap === undefined ? undefined : `Shop đang cho giảm tối đa ${String(cap)}%`}
            >
              <Input
                id="cd-phan-tram"
                className={cn(INPUT, "text-right tabular-nums")}
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                placeholder="VD: 30"
                disabled={busy}
                aria-invalid={e.percent !== undefined}
                value={d.percent}
                onChange={(x) => {
                  onChange({ percent: x.target.value });
                }}
              />
            </Labeled>
            <LockedField label="Giảm theo số tiền" text="VD: 50.000đ mỗi sản phẩm" />
            <Moment
              id="cd-tu"
              label="Từ"
              day={d.fromDay}
              time={d.fromTime}
              error={e.from}
              disabled={busy}
              onChange={(fromDay, fromTime) => {
                onChange({ fromDay, fromTime });
              }}
            />
            <Moment
              id="cd-den"
              label="Đến"
              day={d.toDay}
              time={d.toTime}
              min={d.fromDay}
              error={e.to}
              disabled={busy}
              onChange={(toDay, toTime) => {
                onChange({ toDay, toTime });
              }}
            />
          </Section>
          <Section title="Áp cho" className="flex flex-col gap-4">
            <Pick
              label="Áp cho"
              className="sm:grid-cols-3"
              options={SCOPES}
              value={d.scope}
              disabled={busy}
              onChange={(scope) => {
                // Mục đã chọn thuộc loại cũ: bỏ để chọn lại.
                if (scope !== d.scope) onChange({ scope, targets: [] });
              }}
            />
            {d.scope !== "all" && (
              <Labeled
                id="cd-muc"
                label={d.scope === "products" ? "Sản phẩm *" : "Danh mục *"}
                error={e.targets}
                hint={
                  d.scope === "products"
                    ? "Tối đa 30 sản phẩm"
                    : "Tối đa 30 danh mục. Chọn danh mục cha thì tính cả danh mục con."
                }
              >
                <TargetPicker
                  key={d.scope}
                  id="cd-muc"
                  kind={d.scope === "products" ? "product" : "category"}
                  picked={d.targets}
                  disabled={busy}
                  invalid={e.targets !== undefined}
                  onChange={(targets) => {
                    onChange({ targets });
                  }}
                />
              </Labeled>
            )}
          </Section>
          <Section title="Nơi áp và cách dùng" className="flex flex-col gap-4">
            <Pick
              label="Nơi áp"
              className="sm:grid-cols-2"
              options={PLACES}
              value={d.appliesTo}
              disabled={busy}
              onChange={(appliesTo) => {
                onChange({ appliesTo });
              }}
            />
            <Toggle
              id="cd-ma"
              label="Cho dùng thêm mã giảm giá"
              hint="Tắt: sản phẩm của chiến dịch không được giảm thêm bằng coupon"
              checked={d.allowCoupon}
              disabled={busy}
              onChange={(allowCoupon) => {
                onChange({ allowCoupon });
              }}
            />
            <Toggle
              id="cd-sieu"
              label='Hiện là "Siêu ưu đãi" trên website'
              hint="Sản phẩm nằm trong mục Siêu ưu đãi khi chiến dịch đang chạy"
              checked={d.clearance}
              disabled={busy}
              onChange={(clearance) => {
                onChange({ clearance });
              }}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <LockedField label="Mua X tặng Y" text="Không áp dụng" />
              <LockedField label="Nhóm khách" text="Mọi khách" />
            </div>
          </Section>
        </div>
        <Summary d={d} cap={cap} />
      </div>
    </div>
  );
}

/** Câu tóm tắt đổi theo ô đang gõ, để soát lại trước khi lưu. */
function Summary({ d, cap }: { d: CampaignDraft; cap: number | undefined }) {
  const bad = draftErrors(d, cap);
  const from = vnMoment(d.fromDay, d.fromTime);
  const to = vnMoment(d.toDay, d.toTime);
  const lines = [
    ...(bad.percent === undefined ? [`Sản phẩm 500.000đ còn ${formatMoney(500_000 - 5_000 * Number(d.percent))}`] : []),
    ...(from !== null && to !== null && bad.to === undefined
      ? [`Từ ${formatDateTime(from)} đến ${formatDateTime(to)}`]
      : []),
    d.appliesTo === "web"
      ? "Đơn trên website được giảm, đơn nhân viên lên giữ giá thường"
      : "Đơn trên website và đơn nhân viên lên cùng giá",
  ];
  return (
    <Section title="Tóm tắt" outer="self-start lg:sticky lg:top-6" className="flex flex-col gap-2">
      <div aria-live="polite" className="flex flex-col gap-2">
        {lines.map((t) => (
          <p key={t} className="flex gap-2 tabular-nums">
            <Check className="mt-0.5 size-4 shrink-0 text-st-green-fg" aria-hidden />
            {t}
          </p>
        ))}
      </div>
      <p className="border-t pt-2 text-xs text-foreground-mid">
        Lưu xong là bản nháp, giá chưa đổi. Sản phẩm nằm trong hai chiến dịch thì lấy giá thấp nhất, không cộng dồn.
      </p>
    </Section>
  );
}
