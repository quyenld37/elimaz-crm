// Cài đặt nâng cao của công tắc "chỉ thấy đơn do mình tạo": bật riêng từng nhóm và số ngày được xem. Bấm Lưu mới lưu.
import { Lock, Save, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import { Popup, PopupBody, PopupFooter, useLeaveBlock, useLeaveGuard } from "../../shared/khung";
import type { ViewLimits } from "./pendingApi";
import { useSaveViewLimits } from "./useSaveViewLimits";
import { ADVANCED_GROUPS, buildLimits, draftOf, errorsOf } from "./viewLimitRules";

export function AdvancedDays({ limits, onClose }: { limits: ViewLimits; onClose: () => void }) {
  // `base`: bản mà các ô đang sửa trên đó.
  const [base, setBase] = useState(limits);
  const [draft, setDraft] = useState(() => draftOf(limits));
  const { save, busy } = useSaveViewLimits();
  const leave = useLeaveGuard("Cài đặt nâng cao");
  useLeaveBlock(leave);
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(base));
  leave.setDirty(dirty);
  const errors = errorsOf(draft);
  const body = buildLimits(base, draft);
  const close = () => {
    leave.guard(onClose);
  };

  const submit = async () => {
    if (body === null) return;
    const r = await save(body);
    if (r.saved) {
      leave.setDirty(false);
      onClose();
    } else if (r.fresh !== undefined) {
      setBase(r.fresh);
      setDraft(draftOf(r.fresh));
    }
  };

  const days = (key: string, label: string, value: string, locked: boolean, set: (v: string) => void) => (
    <Input
      inputMode="numeric"
      aria-label={label}
      aria-invalid={errors[key] !== undefined}
      aria-describedby={errors[key] === undefined ? undefined : `loi-ngay-${key}`}
      placeholder="VD: 30"
      className="ml-auto h-9 w-24 shrink-0 text-right tabular-nums max-md:h-11"
      disabled={locked || busy}
      value={value}
      onChange={(e) => {
        set(e.target.value);
      }}
    />
  );
  const error = (key: string) =>
    errors[key] !== undefined && (
      <p id={`loi-ngay-${key}`} role="alert" className="w-full text-right text-xs text-destructive">
        {errors[key]}
      </p>
    );

  return (
    <Popup
      icon={SlidersHorizontal}
      title="Cài đặt nâng cao"
      text="Chọn nhóm quyền cần giới hạn (và số ngày cho phép xem nếu có) rồi bấm Lưu"
      busy={busy}
      onClose={close}
    >
      <PopupBody className="gap-0 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-input py-3">
          <span className="font-semibold">Mặc định ngày xem (trừ giám đốc)</span>
          {days("", "Mặc định ngày xem", draft.common, false, (common) => {
            setDraft((d) => ({ ...d, common }));
          })}
          {error("")}
        </div>
        {ADVANCED_GROUPS.map(({ key, name }) => {
          const locked = key === null;
          const role = draft.roles[key ?? ""] ?? { on: false, days: "" };
          const set = (patch: Partial<typeof role>) => {
            if (key !== null) setDraft((d) => ({ ...d, roles: { ...d.roles, [key]: { ...role, ...patch } } }));
          };
          const id = `nhom-${key ?? name}`;
          return (
            <div key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b py-2 last:border-b-0">
              <Switch
                id={id}
                checked={role.on}
                disabled={locked || busy}
                onCheckedChange={(on) => {
                  set({ on });
                }}
              />
              <Label htmlFor={id} className={cn("min-w-0 flex-1 font-normal", locked && "text-muted-foreground")}>
                {name}
                {locked && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />}
              </Label>
              {days(key ?? name, `Số ngày của ${name}`, role.days, locked, (value) => {
                set({ days: value });
              })}
              {key !== null && error(key)}
            </div>
          );
        })}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        icon={Save}
        busy={busy}
        disabled={body === null}
        onCancel={close}
        onConfirm={() => void submit()}
      />
      {leave.ask}
    </Popup>
  );
}
