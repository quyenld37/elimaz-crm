// Khung giờ hiện của banner, bộ phối: ngày và giờ Việt Nam, để trống là không giới hạn.
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DateField, INPUT, formatDateTime } from "../../shared/khung";

const VN = 7 * 3_600_000;
const local = (iso: string) => new Date(Date.parse(iso) + VN).toISOString();
const toIso = (day: string, time: string) => new Date(Date.parse(`${day}T${time}:00+07:00`)).toISOString();

export interface Window {
  startsAt?: string;
  endsAt?: string;
}

export function windowText({ startsAt, endsAt }: Window): string {
  if (startsAt !== undefined && endsAt !== undefined) return `${formatDateTime(startsAt)} – ${formatDateTime(endsAt)}`;
  if (startsAt !== undefined) return `Từ ${formatDateTime(startsAt)}`;
  return endsAt === undefined ? "Luôn hiện" : `Đến ${formatDateTime(endsAt)}`;
}

export function WindowFields({
  value,
  error,
  onChange,
}: {
  value: Window;
  error: string | undefined;
  onChange: (w: Window) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Moment
          label="Bắt đầu hiện"
          first="00:00"
          value={value.startsAt}
          onChange={(v) => {
            onChange({ ...(v === undefined ? {} : { startsAt: v }), ...only("endsAt", value.endsAt) });
          }}
        />
        <Moment
          label="Kết thúc"
          first="23:59"
          value={value.endsAt}
          invalid={error !== undefined}
          onChange={(v) => {
            onChange({ ...only("startsAt", value.startsAt), ...(v === undefined ? {} : { endsAt: v }) });
          }}
        />
      </div>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </div>
  );
}

const only = (k: keyof Window, v: string | undefined): Window => (v === undefined ? {} : { [k]: v });

function Moment({
  label,
  first,
  value,
  invalid = false,
  onChange,
}: {
  label: string;
  /** Giờ điền sẵn khi vừa chọn ngày. */
  first: string;
  value: string | undefined;
  invalid?: boolean;
  onChange: (v: string | undefined) => void;
}) {
  const at = value === undefined ? "" : local(value);
  const day = at.slice(0, 10);
  const time = at === "" ? first : at.slice(11, 16);
  return (
    <Field className="gap-1.5">
      <FieldLabel>{label}</FieldLabel>
      <div className="flex gap-2">
        <DateField
          label={label}
          placeholder="Không giới hạn"
          className="min-w-0 flex-1"
          value={day}
          invalid={invalid}
          onChange={(d) => {
            onChange(toIso(d, time));
          }}
        />
        {day !== "" && (
          <>
            <Input
              type="time"
              aria-label={`Giờ ${label.toLowerCase()}`}
              placeholder={first}
              className={`${INPUT} w-24 shrink-0 tabular-nums`}
              value={time}
              aria-invalid={invalid}
              onChange={(e) => {
                if (e.target.value !== "") onChange(toIso(day, e.target.value));
              }}
            />
            <Button
              variant="ghost"
              size="icon-lg"
              className="shrink-0 max-md:size-11"
              aria-label={`Bỏ giờ ${label.toLowerCase()}`}
              onClick={() => {
                onChange(undefined);
              }}
            >
              <X />
            </Button>
          </>
        )}
      </div>
    </Field>
  );
}
