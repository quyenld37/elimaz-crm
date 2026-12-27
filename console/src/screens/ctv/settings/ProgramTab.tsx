// Tab Chương trình: chế độ và điều kiện mở, ghi nhận đơn, duyệt và chi, thuế. Sửa xong bấm Lưu ở thanh dưới.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { BadgeCheck, CircleCheck, CircleDashed, Lock, Power, TriangleAlert } from "lucide-react";
import {
  confirmAffiliateTaxPolicy,
  listAffiliateCommissionRules,
  listAffiliatePayoutRuns,
  listAffiliateTerms,
  updateAffiliateSettings,
  type AffiliateSettings,
  type TaxConfirmRequest,
} from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import {
  DateField,
  ErrorBlock,
  INPUT,
  LoadingLines,
  MoneyInput,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  formatCount,
  formatDate,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../../shared/khung";
import { usePayoutSettings } from "../PayoutRunDialog";
import {
  MODE_TEXT,
  formOf,
  missingFor,
  openConditions,
  toRequest,
  todayVN,
  validateSettings,
  type Condition,
  type ConditionId,
  type Mode,
  type SettingsForm,
} from "./settingsRules";
import { useSettingsWrite } from "./useSettingsWrite";

export function ProgramTab({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const settings = usePayoutSettings();
  const forbidden = settings.error instanceof ApiError && settings.error.status === 403;
  // Bản cũ còn đó mà tải lại lỗi: giữ phần đang nhập, chỉ khóa nút Lưu.
  if (settings.data === undefined || forbidden) {
    return settings.isError ? (
      <ErrorBlock error={settings.error} what="cài đặt CTV" onRetry={() => void settings.refetch()} />
    ) : (
      <Section title="Chế độ" outer="max-w-3xl">
        <LoadingLines n={8} />
      </Section>
    );
  }
  return (
    <Program
      server={settings.data}
      stale={settings.isError}
      fetching={settings.isFetching}
      onReload={() => void settings.refetch()}
      onBusy={onBusy}
    />
  );
}

/** Bốn điều kiện mở chương trình, đọc từ quy tắc, điều khoản, kỳ chi. */
function useConditions(server: AffiliateSettings) {
  const rules = useQuery({
    queryKey: queryKey("affiliate", "rules"),
    queryFn: () => unwrap(listAffiliateCommissionRules()),
  });
  const terms = useQuery({ queryKey: queryKey("affiliate", "terms"), queryFn: () => unwrap(listAffiliateTerms()) });
  const runs = useQuery({
    queryKey: queryKey("affiliate", "payout-runs"),
    queryFn: () => unwrap(listAffiliatePayoutRuns()),
  });
  const all = [rules, terms, runs];
  const failed = all.some((q) => q.isError);
  const list =
    !failed && rules.data !== undefined && terms.data !== undefined && runs.data !== undefined
      ? openConditions(server, rules.data.items, terms.data, runs.data.items)
      : undefined;
  return {
    list,
    failed,
    retry: () => {
      for (const q of all) if (q.isError) void q.refetch();
    },
  };
}

function Program({
  server,
  stale,
  fetching,
  onReload,
  onBusy,
}: {
  server: AffiliateSettings;
  stale: boolean;
  fetching: boolean;
  onReload: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { can } = usePerms();
  const manage = can("affiliate.settings.manage");
  const qc = useQueryClient();
  // Chỉ giữ ô đã sửa: ô chưa đụng theo bản mới nhất, để không ghi đè việc người khác vừa làm.
  const [patch, setPatch] = useState<Partial<SettingsForm>>({});
  const [tried, setTried] = useState(false);
  const [asking, setAsking] = useState<Mode | null>(null);
  const [blocked, setBlocked] = useState<Mode | null>(null);
  const [confirmingTax, setConfirmingTax] = useState(false);
  const saved = formOf(server);
  const form = { ...saved, ...patch };
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const leave = useLeaveGuard("Cài đặt CTV");
  leave.setDirty(dirty);
  useLeaveBlock(leave);
  const write = useSettingsWrite(
    (key, body: AffiliateSettings) => unwrap(updateAffiliateSettings({ body, headers: { "Idempotency-Key": key } })),
    { done: "Đã lưu cài đặt", failed: "Chưa lưu được cài đặt" },
    false,
  );
  const busy = write.busy;
  useEffect(() => {
    onBusy(busy);
    return () => {
      onBusy(false);
    };
  }, [busy, onBusy]);

  const conditions = useConditions(server);
  const chosen = form.mode === server.mode ? null : form.mode;
  const missing = chosen === null || conditions.list === undefined ? [] : missingFor(chosen, conditions.list);
  const errors = validateSettings(form);
  const shown = tried ? errors : {};
  const off = !manage || busy;

  const set = <K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) => {
    write.reset();
    setPatch((prev) => {
      const next: Partial<SettingsForm> = { ...prev, [key]: value };
      if (value === saved[key]) Reflect.deleteProperty(next, key);
      return next;
    });
  };
  const pickMode = (mode: Mode) => {
    setBlocked(null);
    if (mode === server.mode || mode === "off") set("mode", mode);
    else if (conditions.list !== undefined) {
      if (missingFor(mode, conditions.list).length > 0) setBlocked(mode);
      else setAsking(mode);
    }
  };
  const cancel = () => {
    write.reset();
    setPatch({});
    setTried(false);
    setBlocked(null);
  };
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    if (await write.run(toRequest(form, server))) {
      // Chờ bản mới rồi mới bỏ phần đang nhập, để ô không nhảy về số cũ.
      await qc.invalidateQueries({ queryKey: queryKey("affiliate", "settings") });
      setPatch({});
      setTried(false);
    }
  };

  const confirmedAt = server.tax.confirmedAt;
  const taxDirty = form.taxRate !== saved.taxRate || form.taxThreshold !== saved.taxThreshold;

  return (
    <div className="flex max-w-3xl flex-col gap-4 md:gap-6">
      <Section title="Chế độ" className="flex flex-col gap-4">
        <RadioGroup
          aria-label="Chế độ chương trình"
          className="grid gap-2 sm:grid-cols-3"
          value={form.mode}
          disabled={off}
          onValueChange={(v) => {
            if (v === "off" || v === "pilot" || v === "on") pickMode(v);
          }}
        >
          {(["off", "pilot", "on"] as const).map((m) => (
            <Label
              key={m}
              className={cn(
                "cursor-pointer items-start gap-2.5 rounded-lg border p-3 font-normal hover:bg-muted",
                form.mode === m && "border-primary bg-primary-soft hover:bg-primary-soft",
              )}
            >
              <RadioGroupItem value={m} className="mt-0.5" />
              <span className="flex flex-col gap-0.5">
                <span className="font-semibold">{MODE_TEXT[m]}</span>
                <span className="text-xs text-foreground-mid">
                  {m === "off"
                    ? "Chưa nhận CTV, chưa tính hoa hồng"
                    : m === "pilot"
                      ? `Tối đa ${formatCount(server.pilotMaxActive)} CTV đang hoạt động`
                      : "Không giới hạn số CTV"}
                </span>
              </span>
            </Label>
          ))}
        </RadioGroup>
        {blocked !== null && (
          <PopupError>
            Chưa chọn được chế độ {MODE_TEXT[blocked]}. Còn thiếu:{" "}
            {conditions.list === undefined
              ? ""
              : missingFor(blocked, conditions.list)
                  .map((c) => c.text.toLowerCase())
                  .join(", ")}
            .
          </PopupError>
        )}
        {missing.length > 0 && (
          <PopupError>
            Chưa lưu được chế độ này. Còn thiếu: {missing.map((c) => c.text.toLowerCase()).join(", ")}.
          </PopupError>
        )}
        <Conditions
          conditions={conditions}
          onTax={
            manage && !dirty
              ? () => {
                  setConfirmingTax(true);
                }
              : undefined
          }
        />
      </Section>

      <Section title="Ghi nhận đơn" className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            id="cd-nho"
            label="Nhớ link"
            unit="ngày"
            placeholder="VD: 7"
            value={form.windowDays}
            disabled={off}
            error={shown.windowDays}
            onChange={(v) => {
              set("windowDays", v);
            }}
          />
          <Field className="gap-1.5">
            <FieldLabel htmlFor="cd-link">Khách bấm nhiều link</FieldLabel>
            <Select
              value={form.model}
              disabled={off}
              onValueChange={(v) => {
                if (v === "last_click" || v === "first_click") set("model", v);
              }}
            >
              <SelectTrigger id="cd-link" className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11">
                <SelectValue placeholder="Chọn cách tính" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="last_click">Tính link cuối</SelectItem>
                <SelectItem value="first_click">Tính link đầu</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field className="gap-1.5" data-invalid={shown.buyerHoldAmount !== undefined}>
            <FieldLabel htmlFor="cd-moc">Giữ khi một người mua tới</FieldLabel>
            <MoneyInput
              id="cd-moc"
              label="Giữ khi một người mua tới"
              placeholder="VD: 3.000.000"
              value={form.buyerHoldAmount}
              disabled={off}
              invalid={shown.buyerHoldAmount !== undefined}
              onChange={(v) => {
                set("buyerHoldAmount", v);
              }}
            />
            {shown.buyerHoldAmount === undefined ? (
              <p className="text-xs text-foreground-mid">
                Cộng các đơn cùng SĐT hoặc cùng địa chỉ nhận, qua một CTV. Tới mốc thì giữ lại để người xem.
              </p>
            ) : (
              <FieldError>{shown.buyerHoldAmount}</FieldError>
            )}
          </Field>
          <NumberField
            id="cd-moc-ngay"
            label="Trong"
            unit="ngày"
            placeholder="VD: 30"
            value={form.buyerHoldDays}
            disabled={off}
            error={shown.buyerHoldDays}
            onChange={(v) => {
              set("buyerHoldDays", v);
            }}
          />
        </div>
        <Toggle
          label="Mã thắng link"
          help="Khách tự gõ mã thì tính cho CTV của mã"
          checked={form.codeBeatsLink}
          disabled={off}
          onChange={(v) => {
            set("codeBeatsLink", v);
          }}
        />
        <Toggle
          label="Cho CTV lên đơn hộ khách"
          checked={form.proxyOrders}
          disabled={off}
          onChange={(v) => {
            set("proxyOrders", v);
          }}
        />
        <Toggle label="Tính đơn chốt trong chat" checked={false} disabled locked />
        <Toggle label="Tự tạm dừng CTV khi nghi gian lận" checked={false} disabled locked />
        <Toggle label="Mở nhóm Người giới thiệu" checked={false} disabled locked />
      </Section>

      <Section title="Duyệt và chi" className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            id="cd-cho"
            label="Chờ sau khi giao"
            unit="ngày"
            placeholder="VD: 14"
            help="Hết số ngày này hoa hồng mới được duyệt"
            value={form.approveWaitDays}
            disabled={off}
            error={shown.approveWaitDays}
            onChange={(v) => {
              set("approveWaitDays", v);
            }}
          />
          <Field className="gap-1.5" data-invalid={shown.payoutThreshold !== undefined}>
            <FieldLabel htmlFor="cd-nguong">Ngưỡng chi</FieldLabel>
            <MoneyInput
              id="cd-nguong"
              label="Ngưỡng chi"
              placeholder="VD: 200.000"
              value={form.payoutThreshold}
              disabled={off}
              invalid={shown.payoutThreshold !== undefined}
              onChange={(v) => {
                set("payoutThreshold", v);
              }}
            />
            {shown.payoutThreshold === undefined ? (
              <p className="text-xs text-foreground-mid">Dưới mức này thì dồn sang kỳ sau</p>
            ) : (
              <FieldError>{shown.payoutThreshold}</FieldError>
            )}
          </Field>
        </div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium">Hai người duyệt kỳ chi</p>
            <p className="text-xs text-foreground-mid">
              {server.twoPersonPayout ? "Người lập kỳ không tự duyệt được." : "Người lập kỳ được tự duyệt."} Màn này
              không đổi được.
            </p>
          </div>
          <span className="shrink-0 font-semibold">{server.twoPersonPayout ? "Đang bật" : "Đang tắt"}</span>
        </div>
        <Toggle label="Cần tiền thu hộ đã về" help="Mở lại cùng module Tiền COD" checked={false} disabled locked />
      </Section>

      <Section title="Thuế khấu trừ" className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumberField
            id="cd-thue"
            label="Tỷ lệ thuế"
            unit="%"
            placeholder="VD: 10"
            decimal
            value={form.taxRate}
            disabled={off}
            error={shown.taxRate}
            onChange={(v) => {
              set("taxRate", v);
            }}
          />
          <Field className="gap-1.5" data-invalid={shown.taxThreshold !== undefined}>
            <FieldLabel htmlFor="cd-muc-thue">Khi một lần chi từ</FieldLabel>
            <MoneyInput
              id="cd-muc-thue"
              label="Khi một lần chi từ"
              placeholder="VD: 5.000.000"
              value={form.taxThreshold}
              disabled={off}
              invalid={shown.taxThreshold !== undefined}
              onChange={(v) => {
                set("taxThreshold", v);
              }}
            />
            {shown.taxThreshold !== undefined && <FieldError>{shown.taxThreshold}</FieldError>}
          </Field>
        </div>
        {taxDirty && confirmedAt !== undefined && (
          <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
            Lưu số thuế mới sẽ mất xác nhận, phải hỏi kế toán lại mới chi thật được.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">
              {confirmedAt === undefined ? "Chưa xác nhận thuế" : `Đã xác nhận ngày ${formatDate(confirmedAt)}`}
            </p>
            <p className="text-xs break-words text-foreground-mid">
              {confirmedAt === undefined ? "Chưa xác nhận thì chưa chi thật được." : (server.taxNote ?? "")}
            </p>
          </div>
          {manage && (
            <Button
              variant="outline"
              className="h-9 max-md:h-11"
              disabled={busy || dirty || stale || fetching}
              onClick={() => {
                setConfirmingTax(true);
              }}
            >
              <BadgeCheck /> Xác nhận sau khi hỏi kế toán
            </Button>
          )}
        </div>
        {manage && dirty && <p className="text-xs text-foreground-mid">Lưu hoặc hủy thay đổi rồi mới xác nhận được.</p>}
      </Section>

      {stale && (
        <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          Chưa tải được bản mới nên chưa lưu được.{" "}
          <Button variant="link" className="h-auto p-0 font-semibold text-st-amber-fg underline" onClick={onReload}>
            Thử lại
          </Button>
        </p>
      )}

      {manage && dirty && (
        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 flex flex-col gap-2 rounded-xl border bg-card p-3 shadow-lg md:bottom-4">
          {write.message !== null && <PopupError>{write.message}</PopupError>}
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto flex items-center gap-2 font-semibold max-md:w-full">
              <TriangleAlert className="size-4 text-st-amber-fg" aria-hidden /> Có thay đổi chưa lưu
            </p>
            <Button variant="outline" className="h-10 px-4 max-md:h-11 max-md:flex-1" disabled={busy} onClick={cancel}>
              Hủy
            </Button>
            <Button
              className="h-10 min-w-24 px-4 max-md:h-11 max-md:flex-1"
              disabled={busy || fetching || stale || missing.length > 0}
              onClick={() => void save()}
            >
              {busy && <Spinner />} Lưu
            </Button>
          </div>
        </div>
      )}

      {asking !== null && (
        <Popup
          icon={Power}
          tone="warning"
          title={`Chuyển sang chế độ ${MODE_TEXT[asking]}?`}
          text="Có hiệu lực khi bấm Lưu"
          onClose={() => {
            setAsking(null);
          }}
        >
          <PopupBody className="gap-2">
            <p>CTV dùng được mã và link, đơn website qua mã, link được tính hoa hồng.</p>
            <p>
              {asking === "pilot"
                ? `Chế độ Thử nhận tối đa ${formatCount(server.pilotMaxActive)} CTV đang hoạt động.`
                : "Chế độ Mở không giới hạn số CTV, hoa hồng được chi bằng tiền thật."}
            </p>
          </PopupBody>
          <PopupFooter
            confirm={`Chọn ${MODE_TEXT[asking]}`}
            onCancel={() => {
              setAsking(null);
            }}
            onConfirm={() => {
              set("mode", asking);
              setAsking(null);
            }}
          />
        </Popup>
      )}
      {confirmingTax && (
        <TaxPopup
          server={server}
          onClose={() => {
            setConfirmingTax(false);
          }}
        />
      )}
      {leave.ask}
    </div>
  );
}

const WHERE: Readonly<Record<ConditionId, { to: string; text: string } | null>> = {
  default_rule: { to: "/ctv/cai-dat?tab=quy-tac", text: "Mở quy tắc" },
  published_terms: { to: "/ctv/cai-dat?tab=dieu-khoan", text: "Mở điều khoản" },
  trial_run: { to: "/ctv/ky-chi", text: "Sang Kỳ chi" },
  tax_confirmation: null,
};

function Conditions({
  conditions,
  onTax,
}: {
  conditions: { list: Condition[] | undefined; failed: boolean; retry: () => void };
  /** Không có: chưa xác nhận được lúc này. */
  onTax: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <p className="text-small font-semibold text-foreground-mid">Điều kiện mở (Thử cần hai điều đầu)</p>
      {conditions.failed ? (
        <p role="alert" className="text-st-red-fg">
          Chưa kiểm được điều kiện.{" "}
          <Button variant="link" className="h-auto p-0 text-primary-strong" onClick={conditions.retry}>
            Thử lại
          </Button>
        </p>
      ) : conditions.list === undefined ? (
        <LoadingLines n={4} />
      ) : (
        <ul className="flex flex-col gap-1">
          {conditions.list.map((c) => {
            const where = WHERE[c.id];
            return (
              <li key={c.id} className="flex min-h-7 items-center gap-2 max-md:min-h-9">
                {c.done ? (
                  <CircleCheck className="size-4 shrink-0 text-st-green-fg" aria-label="Đã có" />
                ) : (
                  <CircleDashed className="size-4 shrink-0 text-st-amber-fg" aria-label="Còn thiếu" />
                )}
                <span className="min-w-0 flex-1">{c.text}</span>
                {!c.done &&
                  (where !== null ? (
                    <Button asChild variant="link" className="h-auto p-0 text-primary-strong">
                      <Link to={where.to}>{where.text}</Link>
                    </Button>
                  ) : (
                    onTax !== undefined && (
                      <Button variant="link" className="h-auto p-0 text-primary-strong" onClick={onTax}>
                        Xác nhận thuế
                      </Button>
                    )
                  ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function NumberField({
  id,
  label,
  unit,
  placeholder,
  help,
  value,
  disabled,
  error,
  decimal = false,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  placeholder: string;
  help?: string;
  value: string;
  disabled: boolean;
  error: string | undefined;
  decimal?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup className={INPUT}>
        <InputGroupInput
          id={id}
          inputMode={decimal ? "decimal" : "numeric"}
          autoComplete="off"
          className="text-right tabular-nums"
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={error !== undefined}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
        <InputGroupAddon align="inline-end">{unit}</InputGroupAddon>
      </InputGroup>
      {error !== undefined ? (
        <FieldError>{error}</FieldError>
      ) : (
        help !== undefined && <p className="text-xs text-foreground-mid">{help}</p>
      )}
    </Field>
  );
}

function Toggle({
  label,
  help,
  checked,
  disabled,
  locked = false,
  onChange,
}: {
  label: ReactNode;
  help?: string;
  checked: boolean;
  disabled: boolean;
  /** Chưa làm: có ổ khóa. */
  locked?: boolean;
  onChange?: (v: boolean) => void;
}) {
  return (
    <Label className="items-start justify-between gap-3 font-normal">
      <span className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 font-medium">
          {label}
          {locked && <Lock aria-label="Đang khóa" className="size-3.5 text-muted-foreground" />}
        </span>
        {help !== undefined && <span className="text-xs text-foreground-mid">{help}</span>}
      </span>
      <Switch
        checked={checked}
        disabled={disabled}
        onCheckedChange={(v) => {
          onChange?.(v);
        }}
      />
    </Label>
  );
}

function TaxPopup({ server, onClose }: { server: AffiliateSettings; onClose: () => void }) {
  const [who, setWho] = useState("");
  const [day, setDay] = useState("");
  const [tried, setTried] = useState(false);
  const leave = useLeaveGuard("Xác nhận thuế");
  leave.setDirty(who !== "" || day !== "");
  useLeaveBlock(leave);
  const write = useSettingsWrite(
    (key, body: TaxConfirmRequest) => unwrap(confirmAffiliateTaxPolicy({ body, headers: { "Idempotency-Key": key } })),
    { done: "Đã xác nhận thuế", failed: "Chưa xác nhận được thuế" },
  );
  const close = () => {
    leave.guard(onClose);
  };
  const save = async () => {
    setTried(true);
    if (who.trim() === "" || day === "") return;
    const note = `Đã hỏi ${who.trim()}, ngày ${day.split("-").reverse().join("/")}`;
    if (await write.run({ version: server.version, note })) {
      leave.setDirty(false);
      onClose();
    }
  };
  return (
    <>
      <Popup
        icon={BadgeCheck}
        title="Xác nhận thuế"
        text={`Khấu trừ ${formOf(server).taxRate}% khi một lần chi từ ${formOf(server).taxThreshold}đ`}
        busy={write.busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          <Field className="gap-1.5" data-invalid={tried && who.trim() === ""}>
            <FieldLabel htmlFor="cd-ai">Đã hỏi ai *</FieldLabel>
            <Input
              id="cd-ai"
              autoComplete="off"
              className={INPUT}
              maxLength={200}
              placeholder="VD: chị Lan, kế toán"
              disabled={write.busy}
              value={who}
              onChange={(e) => {
                setWho(e.target.value);
              }}
            />
            {tried && who.trim() === "" && <FieldError>Ghi người đã hỏi</FieldError>}
          </Field>
          <Field className="gap-1.5" data-invalid={tried && day === ""}>
            <FieldLabel htmlFor="cd-ngay">Ngày hỏi *</FieldLabel>
            <DateField
              id="cd-ngay"
              label="Ngày hỏi"
              value={day}
              max={todayVN()}
              disabled={write.busy}
              invalid={tried && day === ""}
              onChange={setDay}
            />
            {tried && day === "" && <FieldError>Chọn ngày đã hỏi</FieldError>}
          </Field>
          {write.message !== null && <PopupError>{write.message}</PopupError>}
        </PopupBody>
        <PopupFooter
          confirm="Xác nhận"
          icon={BadgeCheck}
          busy={write.busy}
          onCancel={close}
          onConfirm={() => void save()}
        />
      </Popup>
      {leave.ask}
    </>
  );
}
