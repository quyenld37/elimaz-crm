// Form thêm, sửa, copy một mức phí ship, đủ ô như form của Nhanh (docs/luong-nhanh/cai-dat.md); ô chưa làm có ổ khóa.
import { useQuery } from "@tanstack/react-query";
import { useState, type PropsWithChildren, type ReactNode } from "react";
import { BadgeDollarSign, Lock, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { createFeeRule, listAdminUnits, updateFeeRule, type FeeRule, type FeeRuleRequest } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label, StarText } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { AreaField } from "../../shared/AreaField";
import {
  INPUT,
  LockedItems,
  MoneyInput,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  moneyInput,
} from "../../shared/khung";
import { MAX_NAME, copyName, ruleError, validateFeeRule, type FeeDraft, type FeeField } from "./feeRules";

/** Hôm nay theo giờ Việt Nam, dạng của ô ngày. */
const todayVN = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
const num = (n: number | null) => (n === null ? "" : String(n));

function draftOf(r: FeeRule | undefined, copy: boolean): FeeDraft {
  return {
    name: r === undefined ? "" : copy ? copyName(r.name) : r.name,
    priority: r === undefined ? "1" : String(r.priority),
    active: r?.active ?? true,
    startsOn: r?.startsOn ?? todayVN(),
    endsOn: r?.endsOn ?? "",
    useValue: r !== undefined && (r.valueFrom !== null || r.valueTo !== null),
    valueFrom: moneyInput(r?.valueFrom ?? undefined),
    valueTo: moneyInput(r?.valueTo ?? undefined),
    useQty: r !== undefined && (r.qtyFrom !== null || r.qtyTo !== null),
    qtyFrom: num(r?.qtyFrom ?? null),
    qtyTo: num(r?.qtyTo ?? null),
    useWeight: r !== undefined && (r.weightFrom !== null || r.weightTo !== null),
    weightFrom: num(r?.weightFrom ?? null),
    weightTo: num(r?.weightTo ?? null),
    useArea: r !== undefined && r.provinceCodes.length + r.wardCodes.length > 0,
    provinceCodes: r?.provinceCodes ?? [],
    wardCodes: r?.wardCodes ?? [],
    feeKind: r?.fee === 0 ? "free" : "fixed",
    fee: r === undefined || r.fee === 0 ? "" : moneyInput(r.fee),
  };
}

export function FeeRuleForm({
  rule,
  copy = false,
  onClose,
  onChanged,
}: {
  rule?: FeeRule;
  copy?: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(rule, copy));
  const [tried, setTried] = useState(false);
  /** Tỉnh, xã đang chọn mà chưa bấm Thêm. */
  const [pending, setPending] = useState({ province: "", ward: "", wardName: "" });
  const [wardNames, setWardNames] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries((rule?.wards ?? []).map((w) => [w.code, w.name])),
  );
  const set = (patch: Partial<FeeDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  };
  const editing = rule !== undefined && !copy;
  const save = useWriteAction((key, b: { body: FeeRuleRequest; old?: { id: string; version: number } }) => {
    const headers = { "Idempotency-Key": key };
    // Không có `old`: thêm mới (Copy cũng vậy).
    return b.old === undefined
      ? unwrap(createFeeRule({ body: b.body, headers }))
      : unwrap(updateFeeRule({ path: { feeRuleId: b.old.id }, body: { ...b.body, version: b.old.version }, headers }));
  });
  const { errors: found, body } = validateFeeRule(draft);
  const areaPending = draft.useArea && pending.province !== "";
  const errors = tried
    ? { ...found, ...(areaPending ? { area: "Bấm Thêm để đưa nơi đang chọn vào danh sách" } : {}) }
    : {};

  const submit = async () => {
    if (save.pending) return;
    setTried(true);
    if (body === null || areaPending) return;
    const r = await save.run({ body, ...(editing ? { old: { id: rule.id, version: rule.version } } : {}) });
    onChanged();
    if (!r.ok) return;
    toast.success(editing ? `Đã lưu mức phí ${body.name}` : `Đã thêm mức phí ${body.name}`);
    onClose();
  };

  const text = (
    k: "name" | "priority" | "startsOn" | "endsOn",
    label: string,
    props: { placeholder?: string; type?: string; inputMode?: "numeric"; maxLength?: number },
  ) => {
    const error = errors[k];
    return (
      <Field className="content-start gap-1.5" data-invalid={error !== undefined}>
        <FieldLabel htmlFor={`phi-${k}`}>{label}</FieldLabel>
        <Input
          id={`phi-${k}`}
          className={INPUT}
          autoComplete="off"
          aria-invalid={error !== undefined}
          value={draft[k]}
          onChange={(e) => {
            set({ [k]: e.target.value });
          }}
          {...props}
        />
        {error !== undefined && <FieldError>{error}</FieldError>}
      </Field>
    );
  };

  return (
    <Popup
      icon={BadgeDollarSign}
      title={editing ? "Sửa mức phí ship" : "Thêm mức phí ship"}
      text="Đơn phải thỏa mọi điều kiện đã bật."
      size="md"
      busy={save.pending}
      onClose={onClose}
    >
      <PopupBody className="gap-4" onEnter={() => void submit()}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
          {text("name", "Tên mức phí *", { placeholder: "VD: Miễn phí đơn từ 500.000đ", maxLength: MAX_NAME })}
          {text("priority", "Độ ưu tiên (1 đến 30) *", { placeholder: "VD: 1", inputMode: "numeric", maxLength: 2 })}
        </div>
        <Label className="w-fit font-normal max-md:min-h-11">
          <Switch
            checked={draft.active}
            onCheckedChange={(active) => {
              set({ active });
            }}
          />
          Đang bật
        </Label>

        <Group title="Điều kiện">
          <div className="grid gap-3 sm:grid-cols-2">
            {text("startsOn", "Ngày bắt đầu *", { type: "date" })}
            {text("endsOn", "Ngày kết thúc (bỏ trống là không hạn)", { type: "date" })}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2" role="group" aria-label="Kênh bán">
            <span className="text-small font-semibold text-foreground-mid">Kênh bán</span>
            <Label className="font-normal">
              <Checkbox checked disabled /> Admin
            </Label>
            {["Website", "Vpage"].map((c) => (
              <Label key={c} className="font-normal text-muted-foreground">
                <Checkbox disabled /> {c} <Lock aria-label="Đang khóa" className="size-3.5" />
              </Label>
            ))}
          </div>
          <Range
            id="value"
            title="Giá trị đơn hàng"
            on={draft.useValue}
            onToggle={(useValue) => {
              set({ useValue });
            }}
            error={errors.value}
          >
            {(["valueFrom", "valueTo"] as const).map((k) => (
              <MoneyInput
                key={k}
                label={k === "valueFrom" ? "Giá trị đơn từ" : "Giá trị đơn đến"}
                placeholder={k === "valueFrom" ? "Từ" : "Đến"}
                disabled={false}
                invalid={errors.value !== undefined}
                value={draft[k]}
                onChange={(v) => {
                  set({ [k]: v });
                }}
              />
            ))}
          </Range>
          {(
            [
              ["qty", "Số lượng sản phẩm", "useQty", "qtyFrom", "qtyTo"],
              ["weight", "Khối lượng đơn hàng (gram)", "useWeight", "weightFrom", "weightTo"],
            ] as const
          ).map(([id, title, use, from, to]) => (
            <Range
              key={id}
              id={id}
              title={title}
              on={draft[use]}
              onToggle={(on) => {
                set({ [use]: on });
              }}
              error={errors[id]}
            >
              {[from, to].map((k) => (
                <Input
                  key={k}
                  className={INPUT}
                  inputMode="numeric"
                  aria-label={`${title} ${k === from ? "từ" : "đến"}`}
                  aria-invalid={errors[id] !== undefined}
                  placeholder={k === from ? "Từ" : "Đến"}
                  value={draft[k]}
                  onChange={(e) => {
                    set({ [k]: e.target.value });
                  }}
                />
              ))}
            </Range>
          ))}
          <Toggle
            title="Địa chỉ nhận hàng"
            on={draft.useArea}
            onToggle={(useArea) => {
              set({ useArea });
            }}
          />
          {draft.useArea && (
            <Areas
              draft={draft}
              wardNames={wardNames}
              pending={pending}
              error={errors.area}
              onPending={setPending}
              onAdd={() => {
                const { province, ward, wardName } = pending;
                if (ward === "") set({ provinceCodes: [...new Set([...draft.provinceCodes, province])] });
                else {
                  set({ wardCodes: [...new Set([...draft.wardCodes, ward])] });
                  setWardNames((n) => ({ ...n, [ward]: wardName }));
                }
                setPending({ province: "", ward: "", wardName: "" });
              }}
              onRemove={(patch) => {
                set(patch);
              }}
            />
          )}
        </Group>

        <Group title="Phí ship báo khách *">
          <RadioGroup
            aria-label="Phí ship báo khách"
            value={draft.feeKind}
            onValueChange={(v) => {
              set({ feeKind: v === "free" ? "free" : "fixed" });
            }}
            className="gap-2"
          >
            <LockedRadio text="Lấy theo bảng giá hãng vận chuyển" />
            <Label className="font-normal max-md:min-h-11">
              <RadioGroupItem value="free" /> Miễn phí vận chuyển
            </Label>
            <Label className="font-normal max-md:min-h-11">
              <RadioGroupItem value="fixed" /> Phí cố định
            </Label>
            <LockedRadio text="Liên hệ sau" />
          </RadioGroup>
          {draft.feeKind === "fixed" && (
            <Field className="max-w-48 gap-1.5" data-invalid={errors.fee !== undefined}>
              <MoneyInput
                label="Số tiền phí cố định"
                placeholder="VD: 30.000"
                disabled={false}
                invalid={errors.fee !== undefined}
                value={draft.fee}
                onChange={(fee) => {
                  set({ fee });
                }}
              />
              {errors.fee !== undefined && <FieldError>{errors.fee}</FieldError>}
            </Field>
          )}
        </Group>

        <Group title="Hãng vận chuyển">
          <LockedItems items={["Chọn hãng vận chuyển", "Địa chỉ 3 cấp"]} />
        </Group>
        {save.error !== null && <PopupError>{ruleError(save.error)}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={save.pending} onCancel={onClose} onConfirm={() => void submit()} />
    </Popup>
  );
}

const Group = ({ title, children }: PropsWithChildren<{ title: string }>) => (
  <fieldset className="flex min-w-0 flex-col gap-3 border-t pt-3">
    <legend className="float-left w-full text-base font-semibold">
      <StarText>{title}</StarText>
    </legend>
    {children}
  </fieldset>
);

function LockedRadio({ text }: { text: string }) {
  return (
    <Label className="font-normal text-muted-foreground">
      <RadioGroupItem value={text} disabled /> {text} <Lock aria-label="Đang khóa" className="size-3.5" />
    </Label>
  );
}

function Toggle({ title, on, onToggle }: { title: string; on: boolean; onToggle: (on: boolean) => void }) {
  return (
    <Label className="w-fit font-normal max-md:min-h-11">
      <Switch checked={on} onCheckedChange={onToggle} />
      {title}
    </Label>
  );
}

/** Công tắc một điều kiện, bật thì hiện hai ô Từ, Đến. */
function Range({
  id,
  title,
  on,
  onToggle,
  error,
  children,
}: {
  id: FeeField;
  title: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2" data-field={id}>
      <Toggle title={title} on={on} onToggle={onToggle} />
      {on && <div className="grid grid-cols-2 gap-3">{children}</div>}
      {on && error !== undefined && <FieldError>{error}</FieldError>}
    </div>
  );
}

function Areas({
  draft,
  wardNames,
  pending,
  error,
  onPending,
  onAdd,
  onRemove,
}: {
  draft: FeeDraft;
  wardNames: Readonly<Record<string, string>>;
  pending: { province: string; ward: string; wardName: string };
  error: string | undefined;
  onPending: (p: { province: string; ward: string; wardName: string }) => void;
  onAdd: () => void;
  onRemove: (patch: Partial<FeeDraft>) => void;
}) {
  // Cùng khóa với ô chọn tỉnh, để gọi tên các tỉnh đã lưu.
  const provinces = useQuery({
    queryKey: queryKey("customer.admin-units", "", ""),
    staleTime: Infinity,
    queryFn: () => unwrap(listAdminUnits({})),
  });
  const chips = [
    ...draft.provinceCodes.map((code) => ({
      code,
      name: provinces.data?.items.find((u) => u.code === code)?.name ?? `Tỉnh ${code}`,
      remove: () => {
        onRemove({ provinceCodes: draft.provinceCodes.filter((c) => c !== code) });
      },
    })),
    ...draft.wardCodes.map((code) => ({
      code,
      name: wardNames[code] ?? `Xã ${code}`,
      remove: () => {
        onRemove({ wardCodes: draft.wardCodes.filter((c) => c !== code) });
      },
    })),
  ];
  return (
    <div className="flex flex-col gap-2">
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <AreaField
          label="Tỉnh, thành phố"
          value={pending.province}
          disabled={false}
          error={undefined}
          onChange={(u) => {
            onPending({ province: u.code, ward: "", wardName: "" });
          }}
        />
        <AreaField
          label="Xã, phường (bỏ trống là cả tỉnh)"
          parent={pending.province}
          value={pending.ward}
          valueName={pending.wardName}
          disabled={pending.province === ""}
          error={undefined}
          onChange={(u) => {
            onPending({ ...pending, ward: u.code, wardName: u.name });
          }}
        />
        <Button variant="outline" className="h-9 max-md:h-11" disabled={pending.province === ""} onClick={onAdd}>
          <Plus /> Thêm
        </Button>
      </div>
      {chips.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Nơi đã chọn">
          {chips.map((c) => (
            <li key={c.code}>
              <Button variant="secondary" size="sm" className="max-md:h-9" onClick={c.remove}>
                {c.name} <X aria-label="Bỏ" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </div>
  );
}
