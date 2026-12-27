// Khối chọn địa giới của địa chỉ khách, đơn. Mặc định địa chỉ 2 cấp (tỉnh, xã). Tắt "Địa chỉ 2 cấp" thì chọn theo địa
// chỉ cũ (tỉnh, quận, xã) và khối tự đổi sang tỉnh, xã mới; xã cũ tách ra nhiều xã mới thì nhân viên chọn.
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { ArrowRight } from "lucide-react";
import { listOldAdminUnits, type OldAdminUnit, type OldArea } from "../api";
import { unwrap } from "../app/errors";
import { queryKey } from "../app/queryClient";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { AreaField } from "./AreaField";
import { Suggest } from "./khung";

export interface Area {
  provinceCode: string;
  wardCode: string;
  wardName: string;
  /** Địa chỉ cũ khách đọc; đang chọn dở thì quận, xã còn rỗng và chưa có tỉnh, xã mới. */
  oldArea: OldArea | undefined;
}

const NO_AREA: Area = { provinceCode: "", wardCode: "", wardName: "", oldArea: undefined };
const NO_OLD: OldArea = {
  provinceCode: "",
  provinceName: "",
  districtCode: "",
  districtName: "",
  wardCode: "",
  wardName: "",
};

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();

/** Một cấp của danh mục cũ; parent rỗng: chưa chọn cấp trên, undefined: các tỉnh. */
const useOldUnits = (enabled: boolean, parent?: string) =>
  useQuery({
    queryKey: queryKey("customer.admin-units", "old", parent ?? "tinh"),
    enabled: enabled && parent !== "",
    staleTime: Infinity,
    queryFn: () => unwrap(listOldAdminUnits(parent === undefined ? {} : { query: { parent } })),
  });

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
  const [byOld, setByOld] = useState(false);
  const twoLevel = !byOld && value.oldArea === undefined;
  const old = value.oldArea ?? NO_OLD;
  const provinces = useOldUnits(!twoLevel);
  const districts = useOldUnits(!twoLevel, old.provinceCode);
  const wards = useOldUnits(!twoLevel, old.districtCode);
  const targets = wards.data?.items.find((w) => w.code === old.wardCode)?.newAreas ?? [];
  const [only] = targets.length === 1 ? targets : [];
  const missing = errors.province !== undefined || errors.ward !== undefined;

  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal" className="gap-2">
        <Switch
          id={`${id}-cap`}
          checked={twoLevel}
          disabled={disabled}
          onCheckedChange={(on) => {
            setByOld(!on);
            // Về địa chỉ 2 cấp: bỏ địa chỉ cũ, giữ tỉnh, xã mới đã đổi được.
            if (on && value.oldArea !== undefined) onChange({ ...value, oldArea: undefined });
          }}
        />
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
              onChange({ provinceCode: value.provinceCode, wardCode: u.code, wardName: u.name, oldArea: undefined });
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
              units={provinces}
              value={old.provinceName}
              disabled={disabled}
              error={missing && old.provinceCode === "" ? "Chọn tỉnh, thành phố" : undefined}
              onPick={(u) => {
                onChange({ ...NO_AREA, oldArea: { ...NO_OLD, provinceCode: u.code, provinceName: u.name } });
              }}
            />
            <OldPick
              id={`${id}-quan`}
              label="Quận, huyện"
              placeholder={old.provinceCode === "" ? "Chọn tỉnh trước" : "Chọn quận, huyện"}
              units={districts}
              value={old.districtName}
              disabled={disabled || old.provinceCode === ""}
              error={missing && old.provinceCode !== "" && old.districtCode === "" ? "Chọn quận, huyện" : undefined}
              onPick={(u) => {
                onChange({
                  ...NO_AREA,
                  oldArea: { ...old, districtCode: u.code, districtName: u.name, wardCode: "", wardName: "" },
                });
              }}
            />
            <OldPick
              id={`${id}-xa`}
              label="Xã, phường cũ"
              placeholder={old.districtCode === "" ? "Chọn quận trước" : "Chọn xã, phường"}
              units={wards}
              value={old.wardName}
              disabled={disabled || old.districtCode === ""}
              error={missing && old.districtCode !== "" && old.wardCode === "" ? "Chọn xã, phường" : undefined}
              onPick={(u) => {
                const [to] = u.newAreas.length === 1 ? u.newAreas : [];
                onChange({
                  provinceCode: to?.provinceCode ?? "",
                  wardCode: to?.wardCode ?? "",
                  wardName: to?.wardName ?? "",
                  oldArea: { ...old, wardCode: u.code, wardName: u.name },
                });
              }}
            />
          </div>
          {value.oldArea === undefined && value.wardCode !== "" && (
            <p className="text-xs text-foreground-mid">
              Đang giữ {value.wardName === "" ? "địa chỉ mới đã chọn" : value.wardName}. Chọn địa chỉ cũ để thay.
            </p>
          )}
          {only !== undefined && (
            <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2">
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                Địa chỉ mới:{" "}
                <span className="font-semibold">
                  {only.wardName}, {only.provinceName}
                </span>
              </span>
            </p>
          )}
          {targets.length > 1 && (
            <div className="flex flex-col gap-2 rounded-lg bg-st-amber-bg px-3 py-2">
              <p id={`${id}-tach`} className="text-st-amber-fg">
                {old.wardName} đã tách vào {targets.length} xã, phường mới. Hỏi khách rồi chọn một:
              </p>
              <RadioGroup
                aria-labelledby={`${id}-tach`}
                className="gap-0"
                disabled={disabled}
                value={value.wardCode}
                onValueChange={(code) => {
                  const to = targets.find((t) => t.wardCode === code);
                  if (to === undefined) return;
                  onChange({
                    provinceCode: to.provinceCode,
                    wardCode: to.wardCode,
                    wardName: to.wardName,
                    oldArea: value.oldArea,
                  });
                }}
              >
                {targets.map((t) => (
                  <label key={t.wardCode} className="flex min-h-9 cursor-pointer items-center gap-2 max-md:min-h-11">
                    <RadioGroupItem value={t.wardCode} className="bg-background" />
                    {t.wardName}, {t.provinceName}
                  </label>
                ))}
              </RadioGroup>
              {missing && value.wardCode === "" && <FieldError>Chọn xã, phường mới</FieldError>}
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
  units,
  value,
  disabled,
  error,
  onPick,
}: {
  id: string;
  label: string;
  placeholder: string;
  units: ReturnType<typeof useOldUnits>;
  value: string;
  disabled: boolean;
  error: string | undefined;
  onPick: (u: OldAdminUnit) => void;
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
        items={units.data?.items.filter((u) => text === null || plain(u.name).includes(plain(text.trim())))}
        loading={units.isPending}
        empty={units.isError ? "Chưa tải được danh sách, thử lại sau" : "Không có tên này"}
        itemKey={(u) => u.code}
        render={(u) => u.name}
        onBlurCapture={() => {
          setText(null);
        }}
        onPick={(u) => {
          setText(null);
          onPick(u);
        }}
      />
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
