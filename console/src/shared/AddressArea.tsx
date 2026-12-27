// Khối chọn địa giới của địa chỉ khách, đơn. Mặc định địa chỉ 2 cấp (tỉnh, xã). Tắt "Địa chỉ 2 cấp" thì chọn theo địa
// chỉ cũ (tỉnh, quận, xã) và khối tự đổi sang tỉnh, xã mới; xã cũ tách ra nhiều xã mới thì nhân viên chọn.
import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { AreaField } from "./AreaField";
import { Suggest } from "./khung";
import { OLD_AREAS, type NewUnit } from "./oldAreasSample";

export interface Area {
  provinceCode: string;
  wardCode: string;
  wardName: string;
}

const NO_AREA: Area = { provinceCode: "", wardCode: "", wardName: "" };

interface OldArea {
  province: string;
  district: string;
  ward: string;
  /** Tỉnh, xã mới mà lần chọn này đã điền vào form; form đổi sang chỗ khác (đổi khách) thì lần chọn này hết hiệu lực. */
  filled: string;
}

const NO_OLD: OldArea = { province: "", district: "", ward: "", filled: "/" };

const areaKey = (a: Area) => `${a.provinceCode}/${a.wardCode}`;

/** Tỉnh mới tạm điền khi chưa chọn xã: tỉnh cũ nhập trọn vào một tỉnh mới, trừ một xã của Tiền Giang (chọn xã là đúng lại). */
const newProvince = (province: string) =>
  Object.values(OLD_AREAS[province] ?? {})
    .flatMap((wards) => Object.values(wards))
    .flat()[0]?.provinceCode ?? "";

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();

export function AddressArea({
  value,
  disabled,
  errors,
  onChange,
}: {
  value: Area;
  disabled: boolean;
  errors: { province: string | undefined; ward: string | undefined };
  onChange: (a: Area) => void;
}) {
  const id = useId();
  const [twoLevel, setTwoLevel] = useState(true);
  const [picked, setPicked] = useState<OldArea>(NO_OLD);
  const old = picked.filled === areaKey(value) ? picked : NO_OLD;

  const districts = OLD_AREAS[old.province] ?? {};
  const wards = districts[old.district] ?? {};
  const targets = wards[old.ward] ?? [];
  const pick = (next: Omit<OldArea, "filled">, to?: NewUnit) => {
    // Chọn dở thì vẫn điền tỉnh mới: form biết địa chỉ còn thiếu xã và không cho lưu.
    const area: Area = {
      provinceCode: to?.provinceCode ?? newProvince(next.province),
      wardCode: to?.wardCode ?? "",
      wardName: to?.wardName ?? "",
    };
    setPicked({ ...next, filled: areaKey(area) });
    onChange(area);
  };
  const missing = errors.province !== undefined || errors.ward !== undefined;

  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal" className="gap-2">
        <Switch id={`${id}-cap`} checked={twoLevel} disabled={disabled} onCheckedChange={setTwoLevel} />
        <FieldLabel htmlFor={`${id}-cap`} className="flex-none!">
          Địa chỉ 2 cấp
        </FieldLabel>
        <span className="text-xs text-muted-foreground">
          {twoLevel ? "Tắt để nhập theo địa chỉ cũ" : "Đang nhập theo địa chỉ cũ"}
        </span>
      </Field>
      {twoLevel ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <AreaField
            label="Tỉnh, thành phố"
            value={value.provinceCode}
            disabled={disabled}
            error={errors.province}
            onChange={(u) => {
              // Xã thuộc tỉnh trước: bỏ.
              onChange({ ...NO_AREA, provinceCode: u.code });
            }}
          />
          <AreaField
            label="Xã, phường"
            parent={value.provinceCode}
            value={value.wardCode}
            valueName={value.wardName}
            disabled={disabled || value.provinceCode === ""}
            error={errors.ward}
            onChange={(u) => {
              onChange({ provinceCode: value.provinceCode, wardCode: u.code, wardName: u.name });
            }}
          />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <OldPick
              id={`${id}-tinh`}
              label="Tỉnh, thành phố cũ"
              placeholder="Chọn tỉnh cũ"
              names={Object.keys(OLD_AREAS)}
              value={old.province}
              disabled={disabled}
              error={missing && old.province === "" ? "Chọn tỉnh, thành phố" : undefined}
              onPick={(province) => {
                pick({ province, district: "", ward: "" });
              }}
            />
            <OldPick
              id={`${id}-quan`}
              label="Quận, huyện"
              placeholder={old.province === "" ? "Chọn tỉnh trước" : "Chọn quận, huyện"}
              names={Object.keys(districts)}
              value={old.district}
              disabled={disabled || old.province === ""}
              error={missing && old.province !== "" && old.district === "" ? "Chọn quận, huyện" : undefined}
              onPick={(district) => {
                pick({ province: old.province, district, ward: "" });
              }}
            />
            <OldPick
              id={`${id}-xa`}
              label="Xã, phường cũ"
              placeholder={old.district === "" ? "Chọn quận trước" : "Chọn xã, phường"}
              names={Object.keys(wards)}
              value={old.ward}
              disabled={disabled || old.district === ""}
              error={missing && old.district !== "" && old.ward === "" ? "Chọn xã, phường" : undefined}
              onPick={(ward) => {
                const to = wards[ward] ?? [];
                pick({ province: old.province, district: old.district, ward }, to.length === 1 ? to[0] : undefined);
              }}
            />
          </div>
          {targets.length === 0 && value.wardCode !== "" && (
            <p className="text-xs text-foreground-mid">
              Đang giữ {value.wardName === "" ? "địa chỉ mới đã chọn" : value.wardName}. Chọn địa chỉ cũ để thay.
            </p>
          )}
          {targets.length === 1 && targets[0] !== undefined && (
            <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2">
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                Địa chỉ mới:{" "}
                <span className="font-semibold">
                  {targets[0].wardName}, {targets[0].provinceName}
                </span>
              </span>
            </p>
          )}
          {targets.length > 1 && (
            <div className="flex flex-col gap-2 rounded-lg bg-st-amber-bg px-3 py-2">
              <p id={`${id}-tach`} className="text-st-amber-fg">
                {old.ward} đã tách vào {targets.length} xã, phường mới. Hỏi khách rồi chọn một:
              </p>
              <RadioGroup
                aria-labelledby={`${id}-tach`}
                className="gap-0"
                disabled={disabled}
                value={value.wardCode}
                onValueChange={(code) => {
                  pick(
                    { province: old.province, district: old.district, ward: old.ward },
                    targets.find((t) => t.wardCode === code),
                  );
                }}
              >
                {targets.map((t) => (
                  <label key={t.wardCode} className="flex min-h-9 cursor-pointer items-center gap-2 max-md:min-h-11">
                    <RadioGroupItem value={t.wardCode} className="bg-background" />
                    {t.wardName}, {t.provinceName}
                  </label>
                ))}
              </RadioGroup>
              {missing && <FieldError>Chọn xã, phường mới</FieldError>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function OldPick({
  id,
  label,
  placeholder,
  names,
  value,
  disabled,
  error,
  onPick,
}: {
  id: string;
  label: string;
  placeholder: string;
  names: string[];
  value: string;
  disabled: boolean;
  error: string | undefined;
  onPick: (name: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Suggest
        id={id}
        look="select"
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error !== undefined}
        value={text ?? value}
        onValue={setText}
        items={names.filter((n) => text === null || plain(n).includes(plain(text.trim())))}
        loading={false}
        empty="Không có tên này"
        itemKey={(n) => n}
        render={(n) => n}
        onBlurCapture={() => {
          setText(null);
        }}
        onPick={(n) => {
          setText(null);
          onPick(n);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
