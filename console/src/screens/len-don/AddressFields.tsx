// Phần "Giao tới" của màn Lên đơn (mockup docs/mockups/m2/len-don.html trạng thái A; HV06, HV07). Địa chỉ hai cấp
// (tỉnh, xã/phường) theo danh mục listAdminUnits. SĐT người nhận đang là SĐT của hồ sơ khác → cảnh báo "Có thể là cùng
// một khách" kèm liên kết xem hai hồ sơ; không bao giờ tự gộp.
import { Button, Select, Stack } from "../../ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { getCustomer, listAdminUnits, listCustomers, type Address } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { SEARCH_DELAY_MS, useDebounced } from "../inventory/Balances";
import type { CustomerChoice } from "./CustomerPicker";
import { CUSTOMER_TOPIC } from "./CustomerPicker";
import {
  EMPTY_ADDRESS,
  addressState,
  cleanPhone,
  displayPhone,
  hasPhoneIdentity,
  sameAddressInput,
  type AddressInput,
} from "./orderRules";
import { useCombo } from "./useCombo";

const ADMIN_TOPIC = "customer.admin-units";
/** SĐT đủ số mới hỏi chủ của số (đuôi số không đủ để nói "cùng một khách"). */
const FULL_PHONE_DIGITS = 10;
/** Lựa chọn "Nhập địa chỉ khác" của ô Giao tới (D14); các lựa chọn còn lại là mã địa chỉ đã lưu. */
const OTHER = "other";

export interface AddressFieldsProps {
  value: AddressInput;
  onChange: (a: AddressInput) => void;
  customer: CustomerChoice | null;
  phoneIsCustomers: boolean;
  onPhoneIsCustomers: (v: boolean) => void;
  /** "Dùng hồ sơ X": chọn hồ sơ đang giữ SĐT làm khách của đơn (không bao giờ tự gộp). */
  onUseCustomer: (c: { id: string; code: string; fullName: string }) => void;
}

export function AddressFields({
  value,
  onChange,
  customer,
  phoneIsCustomers,
  onPhoneIsCustomers,
  onUseCustomer,
}: AddressFieldsProps) {
  const id = useId();
  const set = (patch: Partial<AddressInput>) => {
    onChange({ ...value, ...patch });
  };
  const customerId = customer?.kind === "existing" ? customer.id : "";
  const detail = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "detail", customerId),
    enabled: customerId !== "",
    queryFn: () => unwrap(getCustomer({ path: { id: customerId } })),
  });
  const saved = customerId === "" ? [] : (detail.data?.addresses ?? []);
  // A-05: khách có sẵn chưa có SĐT → ô "Số này là của khách" (bật sẵn, đơn đầu); đã có SĐT → số mới chỉ ở địa chỉ giao.
  const existingNoPhone = customer?.kind === "existing" && detail.data !== undefined && !hasPhoneIdentity(detail.data);
  // A-01: khách mới mà số đã thuộc hồ sơ khác, nhân viên bấm "Vẫn tạo khách mới" cho đúng số này.
  const [keepNewFor, setKeepNewFor] = useState("");
  // D14: khách có địa chỉ đã lưu thì "Giao tới" là một ô chọn; "Nhập địa chỉ khác" mới mở các ô. `picked` là lựa chọn
  // rõ ràng của nhân viên, gắn với khách đang chọn (đổi khách thì chọn lại); chưa chọn thì suy từ địa chỉ đang có.
  const [pick, setPick] = useState<{ customerId: string; value: string }>({ customerId: "", value: "" });
  const picked = pick.customerId === customerId ? pick.value : "";
  const choose = (v: string) => {
    setPick({ customerId, value: v });
  };
  // Địa chỉ ta tự điền (hoặc nhân viên chọn từ ô chọn): để biết ô còn nguyên của ta hay đã bị nhân viên sửa.
  const [autoApplied, setAutoApplied] = useState<AddressInput | null>(null);
  const asInput = (a: Address): AddressInput => ({
    name: a.name,
    phone: displayPhone(a.phone),
    line: a.line,
    provinceCode: a.provinceCode ?? "",
    wardCode: a.wardCode ?? "",
    wardName: a.wardName ?? "",
  });
  const defaultSaved = saved.find((s) => s.isDefault) ?? saved[0];
  const matching = saved.find((s) => sameAddressInput(asInput(s.address), value));
  // Ô trống, hoặc còn nguyên địa chỉ tự điền của khách trước: nhân viên chưa gõ gì → điền địa chỉ mặc định.
  const untouched = addressState(value) === "empty";
  // Địa chỉ trùng địa chỉ đã lưu nhưng do nhân viên/đơn đang sửa mang vào (không phải ta tự điền): giữ các ô mở sẵn.
  const appliedByUs = autoApplied !== null && sameAddressInput(value, autoApplied);
  let choice = OTHER;
  if (saved.length === 0) choice = "";
  else if (picked === OTHER) choice = OTHER;
  else if (picked !== "" && matching?.id === picked) choice = picked;
  else if (picked === "" && matching !== undefined && appliedByUs) choice = matching.id;
  else if (picked === "" && untouched && defaultSaved !== undefined) choice = defaultSaved.id;
  // Đồng bộ từ kết quả tải địa chỉ đã lưu của khách (nguồn bất đồng bộ) vào ô nhập của form cha.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    // Đổi sang khách không có địa chỉ đã lưu (hoặc bỏ khách): địa chỉ ta tự điền cho khách trước không được ở lại.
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

  const phone = useDebounced(cleanPhone(value.phone), SEARCH_DELAY_MS);
  const owners = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "search", phone),
    enabled: phone.replace(/\D/g, "").length >= FULL_PHONE_DIGITS,
    queryFn: () => unwrap(listCustomers({ query: { q: phone, limit: 5 } })),
  });
  const other = (owners.data?.items ?? []).find(
    (c) => (c.matchedBy === "phone" || c.matchedBy === undefined) && c.id !== customerId,
  );

  return (
    <section className="card" aria-labelledby={`${id}-h`}>
      <div className="row-between">
        <h2 id={`${id}-h`}>Giao tới</h2>
      </div>
      <Stack gap="ms">
        {saved.length > 0 && (
          <Select
            label="Địa chỉ giao"
            value={choice}
            onChange={(v) => {
              if (v === OTHER) {
                setAutoApplied(null);
                onChange(EMPTY_ADDRESS);
                choose(OTHER);
                return;
              }
              const s = saved.find((x) => x.id === v);
              if (s === undefined) return;
              const next = asInput(s.address);
              setAutoApplied(next);
              onChange(next);
              choose(v);
            }}
            options={[
              ...saved.map((s) => ({
                value: s.id,
                label: `${s.address.name} · ${displayPhone(s.address.phone)} · ${[s.address.line, s.address.wardName, s.address.provinceName].filter(Boolean).join(", ")}`,
              })),
              { value: OTHER, label: "Nhập địa chỉ khác" },
            ]}
          />
        )}
        {showFields && (
          <>
            <div className="grid-f">
              <label className="field">
                <span>Người nhận *</span>
                <input
                  className="input"
                  maxLength={120}
                  placeholder="VD: Nguyễn Thị Lan"
                  autoComplete="off"
                  value={value.name}
                  onChange={(e) => {
                    set({ name: e.target.value });
                  }}
                />
              </label>
              <label className="field">
                <span>SĐT người nhận *</span>
                <input
                  className="input num"
                  inputMode="tel"
                  maxLength={20}
                  placeholder="VD: 0912 345 678"
                  autoComplete="off"
                  value={value.phone}
                  onChange={(e) => {
                    set({ phone: e.target.value });
                  }}
                />
              </label>
            </div>
            {other !== undefined && (
              <div className="box box-soft stack-sm">
                {customer?.kind === "new" ? (
                  <>
                    <p>
                      <b>Số này đang là của khách {other.fullName}.</b> ({other.code}) Khách mới sẽ không giữ số này,
                      không tự gộp vào hồ sơ đó; đơn ghi cảnh báo "SĐT thuộc hồ sơ khách khác".
                    </p>
                    {keepNewFor === phone ? (
                      <p className="hint">Đã chọn: vẫn tạo khách mới, không gắn số {displayPhone(phone)}.</p>
                    ) : (
                      <div className="row">
                        <Button
                          onClick={() => {
                            onUseCustomer({ id: other.id, code: other.code, fullName: other.fullName });
                          }}
                        >
                          Dùng hồ sơ {other.fullName}
                        </Button>
                        <Button
                          variant="text"

                          onClick={() => {
                            setKeepNewFor(phone);
                          }}
                        >
                          Vẫn tạo khách mới
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      <b>Có thể là cùng một khách.</b> Số {displayPhone(phone)} đang là SĐT của hồ sơ khác ({other.code}{" "}
                      · {other.fullName}).{" "}
                      {customer?.kind === "existing"
                        ? `Số này chỉ ghi ở địa chỉ giao, không gắn vào hồ sơ ${customer.fullName}. Không tự gộp.`
                        : "Không tự gộp."}
                    </p>
                    {customer?.kind === "existing" && (
                      <div className="row">
                        <Button to={`/khach/${customer.id}/gop?voi=${other.id}`}>Xem hai hồ sơ</Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            {(customer?.kind === "new" || existingNoPhone) && other === undefined && (
              <Stack gap="xs">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={phoneIsCustomers}
                    onChange={(e) => {
                      onPhoneIsCustomers(e.target.checked);
                    }}
                  />{" "}
                  Số này là của khách (gắn vào hồ sơ)
                </label>
                <p className="hint">
                  {customer.kind === "new"
                    ? "Bật sẵn cho khách mới; tắt khi khách đặt hộ người khác."
                    : "Hồ sơ này chưa có SĐT: bật sẵn để gắn số vào hồ sơ ở đơn đầu; tắt khi khách đặt hộ người khác."}
                </p>
              </Stack>
            )}
            <div className="grid-f">
              <ProvinceField label="Tỉnh/thành *" value={value} onChange={onChange} />
              <WardField value={value} onChange={onChange} />
            </div>
            <Stack gap="xs">
              <label className="field">
                <span>Số nhà, đường *</span>
                <input
                  className="input"
                  maxLength={500}
                  placeholder="VD: 12 ngõ 45 Trần Duy Hưng"
                  autoComplete="off"
                  value={value.line}
                  onChange={(e) => {
                    set({ line: e.target.value });
                  }}
                />
              </label>
              <p className="hint">Thiếu tỉnh hoặc xã/phường: chỉ lưu nháp hoặc đơn mới, chưa xác nhận được.</p>
            </Stack>
          </>
        )}
      </Stack>
    </section>
  );
}

/** Ô chọn tỉnh/thành (danh mục listAdminUnits); đổi tỉnh thì xóa xã. Dùng lại ở hộp đổi địa chỉ sau khi gửi hãng và địa chỉ lấy hàng của kho. */
export function ProvinceField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: AddressInput;
  onChange: (a: AddressInput) => void;
}) {
  const provinces = useQuery({
    queryKey: queryKey(ADMIN_TOPIC, "provinces"),
    queryFn: () => unwrap(listAdminUnits({})),
    staleTime: Number.POSITIVE_INFINITY,
  });
  return (
    <label className="field">
      <span>{label}</span>
      <span className="select-wrap">
        <select
          value={value.provinceCode}
          onChange={(e) => {
            onChange({ ...value, provinceCode: e.target.value, wardCode: "", wardName: "" });
          }}
        >
          <option value="">Chọn tỉnh/thành</option>
          {(provinces.data?.items ?? []).map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

/** Ô xã/phường (gõ để lọc trong tỉnh đã chọn); dùng lại ở hộp đổi địa chỉ sau khi gửi hãng (Task 134) và địa chỉ lấy hàng của kho (Task 132). */
export function WardField({ value, onChange }: { value: AddressInput; onChange: (a: AddressInput) => void }) {
  const inputId = useId();
  const listId = useId();
  const [typing, setTyping] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const text = typing ?? value.wardName ?? "";
  const term = useDebounced(typing?.trim() ?? "", SEARCH_DELAY_MS);
  const wards = useQuery({
    queryKey: queryKey(ADMIN_TOPIC, "wards", value.provinceCode, term),
    enabled: open && value.provinceCode !== "",
    queryFn: () =>
      unwrap(listAdminUnits({ query: { parent: value.provinceCode, ...(term === "" ? {} : { q: term }) } })),
    placeholderData: keepPreviousData,
  });
  const items = open && value.provinceCode !== "" ? (wards.data?.items ?? []).slice(0, 8) : [];
  const pick = (i: number) => {
    const w = items[i];
    if (w === undefined) return;
    setTyping(null);
    setOpen(false);
    onChange({ ...value, wardCode: w.code, wardName: w.name });
  };
  const nav = useCombo(setOpen, items.length, pick);
  return (
    <div className="field">
      <label htmlFor={inputId}>Xã/phường *</label>
      <div className="combo" onBlur={nav.onBlur}>
        <input
          id={inputId}
          className="input"
          role="combobox"
          aria-expanded={items.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          maxLength={100}
          disabled={value.provinceCode === ""}
          placeholder={value.provinceCode === "" ? "Chọn tỉnh trước" : "Gõ để lọc xã/phường"}
          value={text}
          {...nav.input((s) => {
            setTyping(s);
            if (value.wardCode !== "") onChange({ ...value, wardCode: "", wardName: "" });
          })}
        />
        {items.length > 0 && (
          <div className="sugg" role="listbox" id={listId} aria-label="Xã/phường" onMouseDown={nav.keepFocus}>
            {items.map((w, i) => (
              <div
                key={w.code}
                className="sugg-i"
                role="option"
                aria-selected={nav.active === i}
                onClick={() => {
                  pick(i);
                }}
              >
                <span>{w.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
