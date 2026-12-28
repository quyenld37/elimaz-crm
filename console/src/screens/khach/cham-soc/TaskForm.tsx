// Thêm việc (việc 1): chọn khách, việc gì, hạn, ghi chú.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CalendarPlus, X } from "lucide-react";
import { toast } from "sonner";
import { listCustomers } from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  DateField,
  INPUT,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Suggest,
  displayPhone,
  toKey,
  useDebounced,
} from "../../../shared/khung";
import { searchable } from "../tabRules";
import { createCareTask } from "./careApi";
import { ADD_KINDS, KIND_TEXT } from "./careRules";
import type { CareKind } from "./careTypes";
import { useCareReload } from "./useCare";

const KIND_OPTIONS = ADD_KINDS.map((id) => ({ id, name: KIND_TEXT[id] }));

export function TaskForm({ onClose }: { onClose: () => void }) {
  const reload = useCareReload();
  const today = toKey(new Date(useNow()));
  const [text, setText] = useState("");
  const [who, setWho] = useState<{ id: string; name: string } | null>(null);
  const [kind, setKind] = useState<CareKind>();
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const typed = useDebounced(text.trim());
  const q = searchable(typed) ? typed : "";
  const hits = useQuery({
    queryKey: queryKey("customer.changed", "list", { q, limit: 10 }),
    enabled: q !== "",
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listCustomers({ query: { q, limit: 10 } })),
  });
  const save = useWriteAction(createCareTask);
  const noteMissing = kind === "other" && note.trim() === "";
  const submit = async () => {
    setTried(true);
    if (who === null || kind === undefined || day === "" || noteMissing) return;
    const r = await save.run({
      customerId: who.id,
      kind,
      dueDay: day,
      ...(note.trim() === "" ? {} : { note: note.trim() }),
    });
    if (!r.ok) return;
    toast.success(`Đã thêm việc cho ${who.name}`);
    void reload();
    onClose();
  };
  const refused = save.error instanceof ApiError && save.error.code === "customer_do_not_contact";
  return (
    <Popup
      icon={CalendarPlus}
      title="Thêm việc"
      text="Việc chăm sóc một khách"
      busy={save.pending}
      dirty={who !== null || text !== "" || note !== ""}
      onClose={onClose}
    >
      <PopupBody>
        <Field className="gap-1.5" data-invalid={tried && who === null}>
          <FieldLabel htmlFor="cs-khach">Khách hàng *</FieldLabel>
          {who === null ? (
            <Suggest
              id="cs-khach"
              look="search"
              className={INPUT}
              placeholder="Tìm tên hoặc SĐT"
              aria-invalid={tried}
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
                setWho({ id: c.id, name: c.fullName });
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
                disabled={save.pending}
                onClick={() => {
                  setWho(null);
                }}
              >
                <X />
              </Button>
            </div>
          )}
          {hits.isError && who === null && <FieldError>Chưa tìm được khách. Gõ lại để thử.</FieldError>}
          {tried && who === null && <FieldError>Chọn một khách trong danh sách</FieldError>}
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <PickField
              label="Việc gì *"
              empty="Chọn việc"
              value={kind ?? ""}
              options={KIND_OPTIONS}
              disabled={save.pending}
              className="max-md:data-[size=default]:h-11"
              onChange={(v) => {
                setKind(ADD_KINDS.find((k) => k === v));
              }}
            />
            {tried && kind === undefined && <FieldError>Chọn việc cần làm</FieldError>}
          </div>
          <Field className="gap-1.5" data-invalid={tried && day === ""}>
            <FieldLabel htmlFor="cs-han">Hạn *</FieldLabel>
            <DateField id="cs-han" label="Hạn" min={today} disabled={save.pending} value={day} onChange={setDay} />
            {tried && day === "" && <FieldError>Chọn ngày cần làm</FieldError>}
          </Field>
        </div>
        <Field className="gap-1.5" data-invalid={tried && noteMissing}>
          <FieldLabel htmlFor="cs-ghi-chu">{kind === "other" ? "Ghi chú *" : "Ghi chú"}</FieldLabel>
          <Textarea
            id="cs-ghi-chu"
            maxLength={500}
            placeholder="VD: Khách dặn báo khi có màu be size M"
            disabled={save.pending}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
          {tried && noteMissing && <FieldError>Ghi rõ việc cần làm</FieldError>}
        </Field>
        {save.message !== null && (
          <PopupError>
            {refused ? "Khách này đang bật Không liên hệ. Tắt trong hồ sơ khách rồi thêm việc." : save.message}
          </PopupError>
        )}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={save.pending} onCancel={onClose} onConfirm={() => void submit()} />
    </Popup>
  );
}
