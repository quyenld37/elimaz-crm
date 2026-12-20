// Khối Khách của màn Lên đơn (bản thử src/khung1812/LenDon.tsx): tìm bằng listCustomers (mã KH, SĐT đủ hay đuôi 4 số
// trở lên, tên không dấu; luật ở customer.Search), gợi ý che giữa SĐT tới khi chọn; dòng cuối "+ Khách mới" lên đơn cho
// khách chưa có hồ sơ (tên, SĐT lấy từ người nhận). Đã chọn: thẻ khách (SĐT, số đơn thành công, hoàn, nhãn).
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { getCustomer, listCustomers, type CustomerListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Clamp, Code, Phone, Section, TagLine, formatCount } from "../../shared/khung";
import { customerQuery, maskPhone } from "./orderRules";
import { SearchPick, useDebounced } from "../../shared/khung";

/** Khách đang chọn trên form: hồ sơ có sẵn, hay khách mới (chưa có hồ sơ). */
export type CustomerChoice = { kind: "existing"; id: string; code: string; fullName: string } | { kind: "new" };

export const CUSTOMER_TOPIC = "customer.changed";
/** Số gợi ý tối đa; gõ thêm để thu hẹp. */
export const CUSTOMER_LIMIT = 8;

/** Một hồ sơ khách (thẻ đã chọn, địa chỉ đã lưu, SĐT của hồ sơ): cùng khóa nên chỉ tải một lần. */
export function useCustomer(id: string) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "detail", id),
    enabled: id !== "",
    queryFn: () => unwrap(getCustomer({ path: { id } })),
  });
}

type Hit = { kind: "hit"; c: CustomerListItem } | { kind: "new"; text: string };

export function CustomerBlock({
  value,
  onChange,
  inputRef,
}: {
  value: CustomerChoice | null;
  /** text: chữ đang gõ khi chọn "Khách mới" (điền sẵn người nhận). */
  onChange: (v: CustomerChoice | null, text: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState("");
  const typed = customerQuery(text);
  const term = useDebounced(typed.kind === "query" ? typed.q : "");
  const found = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "search", term),
    enabled: term !== "",
    queryFn: () => unwrap(listCustomers({ query: { q: term, limit: CUSTOMER_LIMIT } })),
    placeholderData: keepPreviousData,
  });
  const ready = typed.kind === "query" && term === typed.q && found.isSuccess && !found.isPlaceholderData;
  const items: Hit[] =
    typed.kind === "query" && term !== ""
      ? [
          ...(found.data?.items ?? []).map((c): Hit => ({ kind: "hit", c })),
          ...(ready ? [{ kind: "new", text: text.trim() } satisfies Hit] : []),
        ]
      : [];
  const status =
    typed.kind === "short"
      ? typed.text
      : typed.kind === "empty"
        ? null
        : found.isError
          ? "Chưa tìm được khách. Thử lại sau ít giây."
          : "Đang tìm…";

  return (
    <Section title="Khách">
      <div className="flex min-w-0 flex-col gap-3">
        {value === null ? (
          <SearchPick<Hit>
            label="Tìm khách theo đuôi SĐT, tên hoặc mã KH"
            placeholder="Đuôi SĐT, tên hoặc mã KH (F2)"
            text={text}
            onText={setText}
            items={items}
            itemKey={(h) => (h.kind === "hit" ? h.c.id : "moi")}
            status={status}
            inputRef={inputRef}
            render={(h) =>
              h.kind === "new" ? (
                <span className="min-w-0 wrap-anywhere">{`+ Khách mới "${h.text}"`}</span>
              ) : (
                <span className="flex min-w-0 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 truncate font-medium">{h.c.fullName}</span>
                    <Code cut className="max-w-1/2 text-xs text-muted-foreground">
                      {h.c.code}
                    </Code>
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {h.c.phones[0] === undefined ? "chưa có SĐT" : maskPhone(h.c.phones[0])} ·{" "}
                    {formatCount(h.c.stats.orderCount)} đơn
                    {h.c.stats.returnedCount > 0 ? ` · hoàn ${formatCount(h.c.stats.returnedCount)}` : ""}
                  </span>
                </span>
              )
            }
            onPick={(h) => {
              setText("");
              if (h.kind === "new") onChange({ kind: "new" }, h.text);
              else onChange({ kind: "existing", id: h.c.id, code: h.c.code, fullName: h.c.fullName }, "");
            }}
          />
        ) : (
          <Picked
            value={value}
            onClear={() => {
              onChange(null, "");
              setTimeout(() => inputRef.current?.focus(), 0);
            }}
          />
        )}
      </div>
    </Section>
  );
}

function Picked({ value, onClear }: { value: CustomerChoice; onClear: () => void }) {
  const detail = useCustomer(value.kind === "existing" ? value.id : "");
  const c = detail.data;
  const phone = c?.identities.find((x) => x.kind === "phone")?.value;
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-md border bg-muted p-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {value.kind === "new" ? (
          <>
            <span className="font-semibold">Khách mới</span>
            <span className="text-sm text-muted-foreground">
              Tên và SĐT lấy từ người nhận ở Địa chỉ giao; hồ sơ tạo khi lưu đơn.
            </span>
          </>
        ) : (
          <>
            <span className="flex min-w-0 items-start gap-2">
              <Clamp text={value.fullName} className="font-semibold" />
              <Code className="shrink-0 pt-0.5 text-xs text-muted-foreground">{value.code}</Code>
            </span>
            {c !== undefined && (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                {phone === undefined ? <span>Chưa có SĐT</span> : <Phone value={phone} />}
                <span className="tabular-nums">
                  {`Thành công ${formatCount(c.stats.deliveredCount)} · Hoàn ${formatCount(c.stats.returnedCount)}`}
                </span>
              </span>
            )}
            {c !== undefined && c.tags.length > 0 && <TagLine tags={c.tags.map((t) => t.tag.name)} max={4} />}
          </>
        )}
      </div>
      <Button variant="ghost" size="icon-sm" aria-label="Bỏ chọn khách" onClick={onClear}>
        <X />
      </Button>
    </div>
  );
}
