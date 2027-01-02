// Popup lấy lý do (hủy đơn, báo hãng hủy, báo hãng hoàn): đơn nào, vì sao, chuyện gì xảy ra sau đó, một nút đỏ.
import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { Order } from "../../api";
import { Field, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { Popup, PopupBody, PopupError, PopupFooter } from "../../shared/khung";
import { OrderBrief } from "./OrderBrief";

export function ReasonDialog<K extends string>({
  o,
  icon,
  title,
  text,
  next,
  confirm,
  reasons,
  kinds,
  kind,
  onKind,
  note = true,
  pick = "first",
  start,
  ask,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  o: Order;
  icon: LucideIcon;
  title: string;
  text: string;
  /** Chuyện xảy ra sau khi bấm: [khi nào, thì sao]. */
  next: readonly (readonly [string, ReactNode])[];
  confirm: string;
  reasons: readonly { key: K; text: string }[];
  /** Có thì vẽ hàng chọn kiểu trước danh sách lý do; đổi kiểu thì bỏ lý do đã chọn. */
  kinds?: readonly { key: string; text: string }[];
  kind?: string;
  onKind?: (key: string) => void;
  /** Có ô ghi chú hay không. */
  note?: boolean;
  /** none: chưa chọn sẵn lý do nào, chưa chọn thì chưa bấm xác nhận được. */
  pick?: "first" | "none";
  /** Lý do chọn sẵn. */
  start?: K;
  /** Câu nhắc nền vàng, dưới tóm tắt đơn. */
  ask?: string;
  busy: boolean;
  error: string | null;
  onConfirm: (reason: K | undefined, note: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<K | undefined>(start ?? (pick === "first" ? reasons[0]?.key : undefined));
  const [value, setValue] = useState("");
  return (
    <Popup icon={icon} tone="danger" title={title} text={text} busy={busy} onClose={onClose}>
      <PopupBody>
        <OrderBrief o={o} />
        {ask !== undefined && <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">{ask}</p>}
        {kinds !== undefined && (
          <div className="flex flex-col gap-2">
            <span id="kieu-ten" className="text-sm font-medium">
              Kiểu hủy
            </span>
            <RadioGroup
              aria-labelledby="kieu-ten"
              className="grid grid-cols-2 gap-2"
              value={kind ?? ""}
              disabled={busy}
              onValueChange={(v) => {
                setReason(undefined);
                onKind?.(v);
              }}
            >
              {kinds.map((k) => (
                <Label
                  key={k.key}
                  className={cn(
                    "min-h-11 cursor-pointer gap-2.5 rounded-lg border px-3 py-2 font-normal hover:bg-muted",
                    kind === k.key && "border-primary bg-primary-soft font-medium hover:bg-primary-soft",
                  )}
                >
                  <RadioGroupItem value={k.key} />
                  {k.text}
                </Label>
              ))}
            </RadioGroup>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <span id="ly-do-ten" className="text-sm font-medium">
            Lý do
          </span>
          <RadioGroup
            aria-labelledby="ly-do-ten"
            className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2"
            value={reason ?? ""}
            disabled={busy}
            onValueChange={(v) => {
              setReason(reasons.find((r) => r.key === v)?.key);
            }}
          >
            {reasons.map((r) => (
              <Label
                key={r.key}
                className={cn(
                  "min-h-11 cursor-pointer gap-2.5 rounded-lg border px-3 py-2 font-normal hover:bg-muted",
                  reason === r.key && "border-primary bg-primary-soft font-medium hover:bg-primary-soft",
                )}
              >
                <RadioGroupItem value={r.key} />
                {r.text}
              </Label>
            ))}
          </RadioGroup>
        </div>
        {note && (
          <Field className="gap-2">
            <FieldLabel htmlFor="ly-do">
              Ghi chú <span className="font-normal text-foreground-mid">(không bắt buộc)</span>
            </FieldLabel>
            <Textarea
              id="ly-do"
              placeholder="VD: Khách muốn đổi sang màu khác"
              rows={2}
              maxLength={500}
              disabled={busy}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
              }}
            />
          </Field>
        )}
        <dl className="flex flex-col gap-1.5 rounded-lg bg-muted px-3 py-2.5 text-small">
          {next.map(([when, then]) => (
            <div key={when} className="flex gap-3">
              <dt className="w-28 shrink-0 text-foreground-mid">{when}</dt>
              <dd>{then}</dd>
            </div>
          ))}
        </dl>
        {error !== null && <PopupError>{error}</PopupError>}
      </PopupBody>
      <PopupFooter
        cancel="Quay lại"
        confirm={confirm}
        icon={icon}
        danger
        busy={busy}
        disabled={reason === undefined}
        onCancel={onClose}
        onConfirm={() => {
          onConfirm(reason, value.trim());
        }}
      />
    </Popup>
  );
}
