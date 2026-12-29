// Ô chọn một khách: gõ tên hoặc SĐT, chọn xong hiện tên kèm nút chọn lại.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { X } from "lucide-react";
import { listCustomers } from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { INPUT, Suggest, displayPhone, useDebounced } from "../../../shared/khung";
import { searchable } from "../tabRules";

export interface Who {
  id: string;
  name: string;
}

export function CustomerPick({
  id,
  who,
  busy,
  missing,
  onPick,
}: {
  id: string;
  who: Who | null;
  busy: boolean;
  /** Đã bấm Lưu mà chưa chọn khách. */
  missing: boolean;
  onPick: (who: Who | null) => void;
}) {
  const [text, setText] = useState("");
  const typed = useDebounced(text.trim());
  const q = searchable(typed) ? typed : "";
  const hits = useQuery({
    queryKey: queryKey("customer.changed", "list", { q, limit: 10 }),
    enabled: q !== "",
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listCustomers({ query: { q, limit: 10 } })),
  });
  return (
    <Field className="gap-1.5" data-invalid={missing}>
      <FieldLabel htmlFor={id}>Khách hàng *</FieldLabel>
      {who === null ? (
        <Suggest
          id={id}
          look="search"
          className={INPUT}
          placeholder="Tìm tên hoặc SĐT"
          aria-invalid={missing}
          value={text}
          onValue={setText}
          items={q === "" || hits.isError ? undefined : hits.data?.items}
          loading={q !== "" && hits.isFetching}
          empty="Không có khách nào khớp"
          itemKey={(c) => c.id}
          render={(c) => (
            <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
              <span className="truncate font-semibold">{c.fullName}</span>
              <span className="shrink-0 text-xs text-foreground-mid tabular-nums">
                {c.phones[0] === undefined ? "Chưa có SĐT" : displayPhone(c.phones[0])}
              </span>
            </span>
          )}
          onPick={(c) => {
            onPick({ id: c.id, name: c.fullName });
            setText("");
          }}
        />
      ) : (
        <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-muted py-1 pr-1 pl-3 max-md:min-h-11">
          <span className="min-w-0 flex-1 truncate font-semibold">{who.name}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Chọn khách khác"
            disabled={busy}
            onClick={() => {
              onPick(null);
            }}
          >
            <X />
          </Button>
        </div>
      )}
      {hits.isError && who === null && <FieldError>Chưa tìm được khách. Gõ lại để thử.</FieldError>}
      {missing && <FieldError>Chọn một khách trong danh sách</FieldError>}
    </Field>
  );
}
