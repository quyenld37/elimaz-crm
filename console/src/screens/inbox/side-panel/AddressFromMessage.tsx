// Nút "Lấy địa chỉ từ tin 14:05 của khách" trên ô địa chỉ của form tạo đơn: điền vào đơn và thêm vào hồ sơ khách. Đơn được
// điền trước; hồ sơ lưu lỗi hay thiếu ô thì đơn vẫn giữ địa chỉ và dòng dưới nút nói rõ vì sao.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { addCustomerAddress, listAdminUnits, type Customer } from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { PERM, cleanPhone, usePerms, type OrderAddress, type OrderFormProps } from "../../../shared/khung";
import { isMasked } from "../../../shared/phone";
import { idem, latestMessagesQuery } from "../conversation/messageWrites";
import { phoneAdvice, readAddress, type ReadAddress } from "./addressMatch";
import { addressSuggestion } from "./addressRules";

const MISSING: Readonly<Record<NonNullable<ReadAddress["missing"]>, string>> = {
  province: "Chưa nhận ra tỉnh, xã trong tin, chọn giúp hai ô dưới.",
  ward: "Xã, phường trong tin không khớp danh mục, chọn lại ô Xã, phường.",
  units: "Chưa tải được danh mục tỉnh, xã, chọn giúp hai ô dưới.",
};

type Tool = Parameters<OrderFormProps["addressTool"]>[0];

/** Vì sao chưa lưu được vào hồ sơ khách; null: lưu được. */
function whyNotSaved(a: OrderAddress, customerId: string | undefined, canWrite: boolean): string | null {
  if (customerId === undefined) return "Hội thoại chưa có hồ sơ khách nên chỉ điền vào đơn.";
  if (!canWrite) return "Bạn không có quyền sửa khách nên chỉ điền vào đơn.";
  if (a.provinceCode === "" || a.wardCode === "") return "Chưa lưu vào hồ sơ khách vì thiếu tỉnh, xã.";
  if (a.name.trim() === "" || a.phone.trim() === "") return "Chưa lưu vào hồ sơ khách vì đơn chưa có tên, SĐT.";
  if (isMasked(a.phone)) return "Bạn không xem được SĐT của khách nên chỉ điền vào đơn.";
  return null;
}

export function AddressFromMessage({
  address,
  fill,
  conversationId,
  customerId,
}: Tool & { conversationId: string; customerId: string | undefined }) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const now = useNow();
  const messages = useQuery(latestMessagesQuery(conversationId)).data;
  const hint = addressSuggestion(messages?.items ?? [], now);
  const gone = useAbortOnUnmount();
  const [reading, setReading] = useState(false);
  /** Địa chỉ đọc được, đang chờ nhân viên đồng ý thay địa chỉ có sẵn trong đơn. */
  const [asking, setAsking] = useState<ReadAddress | null>(null);
  const [report, setReport] = useState<{ text: string; bad: boolean } | null>(null);
  // Danh mục về chậm: xét theo địa chỉ lúc đó, không theo lúc bấm.
  const latest = useRef(address);
  useEffect(() => {
    latest.current = address;
  });
  const save = useWriteAction(
    (key, b: { id: string; address: Parameters<typeof addCustomerAddress>[0]["body"]["address"] }) =>
      unwrap(addCustomerAddress({ path: { id: b.id }, body: { address: b.address }, headers: idem(key) })),
  );

  const apply = async (read: ReadAddress) => {
    setAsking(null);
    const { missing, phone: typed, manyPhones, ...area } = read;
    const advice = phoneAdvice(latest.current.phone, typed);
    const filled = { ...area, ...(advice === "fill" && typed !== undefined ? { phone: typed } : {}) };
    fill(filled);
    const full: OrderAddress = { name: latest.current.name, phone: latest.current.phone, ...filled };
    const withPhone = advice === "fill" ? ", SĐT" : "";
    const parts = [
      missing === null
        ? `Đã điền địa chỉ${withPhone} vào đơn.`
        : `Đã điền số nhà${withPhone} vào đơn. ${MISSING[missing]}`,
      ...(manyPhones === true ? ["Tin có nhiều SĐT, xem lại giúp."] : []),
      ...(advice === "differ" ? ["SĐT trong tin khác SĐT của đơn, xem lại giúp."] : []),
    ];
    const why = whyNotSaved(full, customerId, can(PERM.customerUpdate));
    if (why !== null || customerId === undefined) {
      setReport({ text: [...parts, why ?? ""].join(" "), bad: missing !== null });
      return;
    }
    const profileKey = queryKey("customer.changed", "detail", customerId);
    const has = qc
      .getQueryData<Customer>(profileKey)
      ?.addresses.some(
        ({ address: a }) =>
          a.line.trim() === full.line && a.provinceCode === full.provinceCode && a.wardCode === full.wardCode,
      );
    if (has === true) {
      setReport({ text: [...parts, "Hồ sơ khách đã có địa chỉ này."].join(" "), bad: false });
      return;
    }
    const { name, phone, line, provinceCode, wardCode } = full;
    const r = await save.run({
      id: customerId,
      address: { name: name.trim(), phone: cleanPhone(phone), line, provinceCode, wardCode },
    });
    if (r.ok) {
      qc.setQueryData<Customer>(profileKey, r.data);
      setReport({ text: [...parts, "Đã lưu vào hồ sơ khách."].join(" "), bad: false });
    } else {
      setReport({ text: [...parts, `Chưa lưu được vào hồ sơ khách: ${errorMessage(r.error)}`].join(" "), bad: true });
    }
  };

  const take = async (text: string) => {
    const { signal } = gone.current;
    setReport(null);
    setReading(true);
    const read = await readAddress(text, async (parent, q) => {
      const query = parent === undefined ? {} : { query: { parent, ...(q === undefined ? {} : { q }) } };
      const got = await qc.query({
        queryKey: queryKey("customer.admin-units", parent ?? "", q ?? ""),
        staleTime: Infinity,
        queryFn: () => unwrap(listAdminUnits(query)),
      });
      return got.items;
    });
    // Đã sang hội thoại khác hay đóng khung: không điền, không lưu gì.
    if (signal.aborted) return;
    setReading(false);
    const { line, provinceCode, wardCode } = latest.current;
    const same = line.trim() === read.line && provinceCode === read.provinceCode && wardCode === read.wardCode;
    if (!same && (line.trim() !== "" || provinceCode !== "")) setAsking(read);
    else await apply(read);
  };

  if (hint === null && report === null) return null;
  return (
    <div className="flex flex-col gap-2">
      {hint !== null && asking === null && (
        <Button
          variant="outline"
          size="sm"
          className="h-auto min-h-9 w-full border-primary/30 bg-primary-soft whitespace-normal text-primary-strong max-md:min-h-11"
          disabled={reading || save.pending}
          onClick={() => void take(hint.text)}
        >
          {reading || save.pending ? <Spinner /> : <MapPin />} {hint.label}
        </Button>
      )}
      {asking !== null && (
        <div role="alert" className="flex flex-col gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
          <p className="text-sm break-words">
            Đơn đang có địa chỉ “{address.line === "" ? "chưa có số nhà" : address.line}”. Thay bằng “{asking.line}”?
          </p>
          <div className="flex gap-2">
            <Button size="sm" className="max-md:h-11" onClick={() => void apply(asking)}>
              Thay địa chỉ
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-foreground max-md:h-11"
              onClick={() => {
                setAsking(null);
              }}
            >
              Giữ địa chỉ cũ
            </Button>
          </div>
        </div>
      )}
      {report !== null && (
        <p role="status" className={cn("text-xs break-words", report.bad ? "text-st-amber-fg" : "text-foreground-mid")}>
          {report.text}
        </p>
      )}
    </div>
  );
}
