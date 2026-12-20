// Khối Địa chỉ giao của màn Lên đơn (HV06, HV07, D14; bản thử src/khung1812/LenDon.tsx). Địa chỉ hai cấp (tỉnh,
// xã/phường) theo listAdminUnits. Khách có địa chỉ đã lưu: ô chọn "Giao tới", mặc định địa chỉ mặc định của khách; "Nhập
// địa chỉ khác" mới mở các ô. SĐT người nhận đang là SĐT của hồ sơ khác: báo "Có thể là cùng một khách", không bao giờ
// tự gộp.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { listAdminUnits, listCustomers, type Address, type AdminUnit } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Section } from "../../shared/khung";
import { CUSTOMER_TOPIC, useCustomer, type CustomerChoice } from "./CustomerBlock";
import {
  EMPTY_ADDRESS,
  addressState,
  cleanPhone,
  displayPhone,
  hasPhoneIdentity,
  sameAddressInput,
  type AddressInput,
} from "./orderRules";
import { SearchPick, useDebounced } from "../../shared/khung";

const ADMIN_TOPIC = "customer.admin-units";
/** SĐT đủ số mới hỏi chủ của số (đuôi số không đủ để nói "cùng một khách"). */
const FULL_PHONE_DIGITS = 10;
/** Lựa chọn "Nhập địa chỉ khác" của ô Giao tới; các lựa chọn khác là mã địa chỉ đã lưu. */
const OTHER = "other";

export const asInput = (a: Address): AddressInput => ({
  name: a.name,
  phone: displayPhone(a.phone),
  line: a.line,
  provinceCode: a.provinceCode ?? "",
  wardCode: a.wardCode ?? "",
  wardName: a.wardName ?? "",
});

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export interface AddressBlockProps {
  value: AddressInput;
  onChange: (a: AddressInput) => void;
  customer: CustomerChoice | null;
  phoneIsCustomers: boolean;
  onPhoneIsCustomers: (v: boolean) => void;
  /** "Dùng hồ sơ X": chọn hồ sơ đang giữ SĐT làm khách của đơn. */
  onUseCustomer: (c: { id: string; code: string; fullName: string }) => void;
}

export function AddressBlock({
  value,
  onChange,
  customer,
  phoneIsCustomers,
  onPhoneIsCustomers,
  onUseCustomer,
}: AddressBlockProps) {
  const id = useId();
  const set = (patch: Partial<AddressInput>) => {
    onChange({ ...value, ...patch });
  };
  const customerId = customer?.kind === "existing" ? customer.id : "";
  const detail = useCustomer(customerId);
  const saved = customerId === "" ? [] : (detail.data?.addresses ?? []);
  // Khách có sẵn chưa có SĐT: ô "Số này là của khách" (bật sẵn, đơn đầu); đã có SĐT thì số mới chỉ ở địa chỉ giao.
  const existingNoPhone = customer?.kind === "existing" && detail.data !== undefined && !hasPhoneIdentity(detail.data);
  // Khách mới mà số đã thuộc hồ sơ khác, nhân viên bấm "Vẫn tạo khách mới" cho đúng số này.
  const [keepNewFor, setKeepNewFor] = useState("");
  // Lựa chọn rõ ràng của nhân viên ở ô Giao tới, gắn với khách đang chọn (đổi khách thì chọn lại).
  const [pick, setPick] = useState({ customerId: "", value: "" });
  const picked = pick.customerId === customerId ? pick.value : "";
  // Địa chỉ ta tự điền: để biết ô còn nguyên của ta hay nhân viên đã sửa.
  const [autoApplied, setAutoApplied] = useState<AddressInput | null>(null);
  const defaultSaved = saved.find((s) => s.isDefault) ?? saved[0];
  const matching = saved.find((s) => sameAddressInput(asInput(s.address), value));
  const untouched = addressState(value) === "empty";
  const appliedByUs = autoApplied !== null && sameAddressInput(value, autoApplied);
  let choice = OTHER;
  if (saved.length === 0) choice = "";
  else if (picked === OTHER) choice = OTHER;
  else if (picked !== "" && matching?.id === picked) choice = picked;
  else if (picked === "" && matching !== undefined && appliedByUs) choice = matching.id;
  else if (picked === "" && untouched && defaultSaved !== undefined) choice = defaultSaved.id;
  // Đồng bộ từ địa chỉ đã lưu của khách (tải bất đồng bộ) vào ô nhập của form cha.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    // Đổi sang khách không có địa chỉ đã lưu (hay bỏ khách): địa chỉ ta tự điền cho khách trước không được ở lại.
    if (saved.length === 0 && autoApplied !== null && sameAddressInput(value, autoApplied)) {
      setAutoApplied(null);
      onChange(EMPTY_ADDRESS);
      return;
    }
    if (defaultSaved === undefined || picked !== "") return;
    const fresh = addressState(value) === "empty";
    const stale = autoApplied !== null && sameAddressInput(value, autoApplied);
    if (!fresh && !stale) return;
    if (matching !== undefined && !fresh) return;
    const a = asInput(defaultSaved.address);
    setAutoApplied(a);
    onChange(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ phản ứng khi khách, danh sách địa chỉ hoặc địa chỉ đổi
  }, [defaultSaved?.id, saved.length, picked, value]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const showFields = saved.length === 0 || choice === OTHER;

  const phone = useDebounced(cleanPhone(value.phone));
  const owners = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "search", phone),
    enabled: phone.replace(/\D/g, "").length >= FULL_PHONE_DIGITS,
    queryFn: () => unwrap(listCustomers({ query: { q: phone, limit: 5 } })),
  });
  const other = (owners.data?.items ?? []).find(
    (c) => (c.matchedBy === "phone" || c.matchedBy === undefined) && c.id !== customerId,
  );

  // Cảnh báo SĐT thuộc hồ sơ khác và ô "Số này là của khách": hiện cả khi chọn địa chỉ đã lưu (số của địa chỉ đó vẫn
  // được gửi), không thì cờ gắn số bật sẵn mà nhân viên không thấy.
  const phoneNotes = (
    <>
      {other !== undefined && (
        <Alert className="md:col-span-2">
          {customer?.kind === "new" ? (
            <>
              <AlertTitle className="wrap-anywhere">{`Số này đang là của khách ${other.fullName} (${other.code}).`}</AlertTitle>
              <AlertDescription className="flex flex-col gap-2">
                <span>
                  Khách mới sẽ không giữ số này, không tự gộp vào hồ sơ đó; đơn ghi cảnh báo "SĐT thuộc hồ sơ khách
                  khác".
                </span>
                {keepNewFor === phone ? (
                  <span>{`Đã chọn: vẫn tạo khách mới, không gắn số ${displayPhone(phone)}.`}</span>
                ) : (
                  <span className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-auto max-w-full py-1 whitespace-normal"
                      onClick={() => {
                        onUseCustomer({ id: other.id, code: other.code, fullName: other.fullName });
                      }}
                    >
                      <span className="wrap-anywhere">{`Dùng hồ sơ ${other.fullName}`}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setKeepNewFor(phone);
                      }}
                    >
                      Vẫn tạo khách mới
                    </Button>
                  </span>
                )}
              </AlertDescription>
            </>
          ) : (
            <>
              <AlertTitle>Có thể là cùng một khách.</AlertTitle>
              <AlertDescription className="flex flex-col gap-2">
                <span className="wrap-anywhere">
                  {`Số ${displayPhone(phone)} đang là SĐT của hồ sơ khác (${other.code} · ${other.fullName}). `}
                  {customer?.kind === "existing"
                    ? `Số này chỉ ghi ở địa chỉ giao, không gắn vào hồ sơ ${customer.fullName}. Không tự gộp.`
                    : "Không tự gộp."}
                </span>
                {customer?.kind === "existing" && (
                  <span>
                    <Button size="sm" variant="outline" asChild>
                      <Link to={`/khach/${customer.id}/gop?voi=${other.id}`}>Xem hai hồ sơ</Link>
                    </Button>
                  </span>
                )}
              </AlertDescription>
            </>
          )}
        </Alert>
      )}
      {(customer?.kind === "new" || existingNoPhone) && other === undefined && (
        <div className="flex min-w-0 flex-col gap-1 md:col-span-2">
          <div className="flex items-center gap-2">
            <Switch id={`${id}-cua-khach`} checked={phoneIsCustomers} onCheckedChange={onPhoneIsCustomers} />
            <Label htmlFor={`${id}-cua-khach`} className="font-normal">
              Số này là của khách (gắn vào hồ sơ)
            </Label>
          </div>
          <p className="text-xs text-muted-foreground">
            {customer.kind === "new"
              ? "Bật sẵn cho khách mới; tắt khi khách đặt hộ người khác."
              : "Hồ sơ này chưa có SĐT: bật sẵn để gắn số vào hồ sơ ở đơn đầu; tắt khi khách đặt hộ người khác."}
          </p>
        </div>
      )}
    </>
  );

  return (
    <Section title="Địa chỉ giao">
      <div className="flex min-w-0 flex-col gap-3">
        {saved.length > 0 && (
          <Field id={`${id}-gt`} label="Giao tới">
            <Select
              value={choice}
              onValueChange={(v) => {
                setPick({ customerId, value: v });
                if (v === OTHER) {
                  setAutoApplied(null);
                  onChange(EMPTY_ADDRESS);
                  return;
                }
                const s = saved.find((x) => x.id === v);
                if (s === undefined) return;
                const next = asInput(s.address);
                setAutoApplied(next);
                onChange(next);
              }}
            >
              <SelectTrigger
                id={`${id}-gt`}
                className="h-auto min-h-ctl w-full py-1.5 *:data-[slot=select-value]:line-clamp-2 *:data-[slot=select-value]:whitespace-normal"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {saved.map((s) => (
                  <SelectItem key={s.id} value={s.id} className="wrap-anywhere">
                    {`${s.address.name} · ${displayPhone(s.address.phone)} · ${[s.address.line, s.address.wardName, s.address.provinceName].filter(Boolean).join(", ")}`}
                  </SelectItem>
                ))}
                <SelectItem value={OTHER}>Nhập địa chỉ khác</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        )}
        {!showFields && (other !== undefined || customer?.kind === "new" || existingNoPhone) && (
          <div className="grid min-w-0 gap-3 md:grid-cols-2">{phoneNotes}</div>
        )}
        {showFields && (
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            <Field id={`${id}-ten`} label="Người nhận *">
              <Input
                id={`${id}-ten`}
                maxLength={120}
                placeholder="VD: Nguyễn Thị Lan"
                autoComplete="off"
                value={value.name}
                onChange={(e) => {
                  set({ name: e.target.value });
                }}
              />
            </Field>
            <Field id={`${id}-sdt`} label="SĐT người nhận *">
              <Input
                id={`${id}-sdt`}
                inputMode="tel"
                maxLength={20}
                placeholder="VD: 0912 345 678"
                autoComplete="off"
                className="tabular-nums"
                value={value.phone}
                onChange={(e) => {
                  set({ phone: e.target.value });
                }}
              />
            </Field>
            {phoneNotes}
            <ProvinceField id={`${id}-tinh`} value={value} onChange={onChange} />
            <WardField id={`${id}-xa`} value={value} onChange={onChange} />
            <div className="flex min-w-0 flex-col gap-1.5 md:col-span-2">
              <Label htmlFor={`${id}-nha`}>Số nhà, đường *</Label>
              <Input
                id={`${id}-nha`}
                maxLength={500}
                placeholder="VD: 12 ngõ 45 Trần Duy Hưng"
                autoComplete="off"
                value={value.line}
                onChange={(e) => {
                  set({ line: e.target.value });
                }}
              />
              <p className="text-xs text-muted-foreground">
                Thiếu tỉnh hoặc xã/phường: chỉ lưu nháp hoặc đơn mới, chưa xác nhận được.
              </p>
            </div>
          </div>
        )}
      </div>
    </Section>
  );
}

function ProvinceField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: AddressInput;
  onChange: (a: AddressInput) => void;
}) {
  const provinces = useQuery({
    queryKey: queryKey(ADMIN_TOPIC, "provinces"),
    queryFn: () => unwrap(listAdminUnits({})),
    staleTime: Number.POSITIVE_INFINITY,
  });
  return (
    <Field id={id} label="Tỉnh/thành *">
      <Select
        value={value.provinceCode}
        onValueChange={(provinceCode) => {
          onChange({ ...value, provinceCode, wardCode: "", wardName: "" });
        }}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="Chọn tỉnh/thành" />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          {(provinces.data?.items ?? []).map((p) => (
            <SelectItem key={p.code} value={p.code}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** Xã/phường trong tỉnh đã chọn: gõ để lọc (máy chủ lọc), chọn thì ô hiện tên xã. */
function WardField({ id, value, onChange }: { id: string; value: AddressInput; onChange: (a: AddressInput) => void }) {
  const [typing, setTyping] = useState<string | null>(null);
  const term = useDebounced(typing?.trim() ?? "");
  const wards = useQuery({
    queryKey: queryKey(ADMIN_TOPIC, "wards", value.provinceCode, term),
    enabled: typing !== null && value.provinceCode !== "",
    queryFn: () =>
      unwrap(listAdminUnits({ query: { parent: value.provinceCode, ...(term === "" ? {} : { q: term }) } })),
    placeholderData: keepPreviousData,
  });
  const items = typing === null ? [] : (wards.data?.items ?? []).slice(0, 8);
  return (
    <Field id={id} label="Xã/phường *">
      <SearchPick<AdminUnit>
        id={id}
        label="Xã/phường"
        placeholder={value.provinceCode === "" ? "Chọn tỉnh trước" : "Gõ để lọc xã/phường"}
        inputDisabled={value.provinceCode === ""}
        text={typing ?? value.wardName ?? ""}
        onText={(s) => {
          setTyping(s);
          if (value.wardCode !== "") onChange({ ...value, wardCode: "", wardName: "" });
        }}
        items={items}
        itemKey={(w) => w.code}
        render={(w) => <span className="min-w-0 wrap-anywhere">{w.name}</span>}
        status={
          typing === null
            ? null
            : wards.isError
              ? "Chưa tải được xã/phường."
              : wards.isSuccess
                ? "Không thấy xã/phường này."
                : "Đang tìm…"
        }
        onPick={(w) => {
          setTyping(null);
          onChange({ ...value, wardCode: w.code, wardName: w.name });
        }}
      />
    </Field>
  );
}
