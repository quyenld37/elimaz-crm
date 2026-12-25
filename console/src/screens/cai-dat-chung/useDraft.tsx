// Form sửa một bản ghi có version: chưa gõ thì hiện bản của máy chủ. Người khác vừa sửa (409) thì form hiện bản mới,
// chữ đang gõ giữ ở một khung riêng để chép sang, không đè.
import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export const TEXT_CONFLICT_LOADED =
  "Người khác vừa sửa. Các ô đã đổi sang bản mới, chữ bạn vừa gõ còn ở khung vàng để chép sang.";
/** Đọc lại bản của máy chủ. */
export type Reload = () => Promise<{ isError: boolean }>;

export function useDraft<T extends object>(server: T, version: number) {
  const [draft, setDraft] = useState<{ values: T; version: number } | null>(null);
  const [typed, setTyped] = useState<T | null>(null);
  const values = draft?.values ?? server;
  return {
    values,
    /** Version lúc bắt đầu gõ: dữ liệu tự tải lại giữa chừng không làm mất 409. */
    version: draft?.version ?? version,
    typed,
    set: (patch: Partial<T>) => {
      setDraft({ values: { ...values, ...patch }, version: draft?.version ?? version });
    },
    dirty: draft !== null,
    saved: () => {
      setDraft(null);
      setTyped(null);
    },
    conflict: () => {
      setTyped(values);
      setDraft(null);
    },
    forget: () => {
      setTyped(null);
    },
  };
}

/** `fields`: tên ô, chữ vừa gõ, chữ đang có. Chỉ hiện ô khác nhau. */
export function TypedBefore(props: { fields: readonly (readonly [string, string, string])[]; onClose: () => void }) {
  const rows = props.fields.filter(([, typed, now]) => typed !== now);
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      <p className="flex items-start gap-2 font-semibold">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        Người khác vừa sửa, các ô dưới đang là bản mới. Chữ bạn vừa gõ chưa được lưu:
      </p>
      {rows.length === 0 ? (
        <p>Chữ bạn gõ giống hệt bản mới.</p>
      ) : (
        <dl className="grid gap-x-3 gap-y-1 text-foreground md:grid-cols-[auto_minmax(0,1fr)]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-small text-foreground-mid">{label}</dt>
              <dd className="break-words">{value === "" ? "(để trống)" : value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Button variant="outline" size="sm" className="self-start text-foreground max-md:h-11" onClick={props.onClose}>
        Đã chép xong
      </Button>
    </div>
  );
}
