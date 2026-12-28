// Xem một kết quả chăm sóc; kết quả của chính mình trong ngày thì sửa được.
import { useState } from "react";
import { Headset } from "lucide-react";
import { toast } from "sonner";
import { useNow } from "../../../app/useNow";
import { Popup, PopupBody, PopupError, PopupFooter, formatDateTime, usePerms } from "../../../shared/khung";
import { ContactBadge, Reason } from "./careParts";
import { KIND_TEXT, METHOD_TEXT, canEdit } from "./careRules";
import type { CareResult } from "./careTypes";
import { DeclineAsk, ResultFields, useResult } from "./ResultFields";

export function ResultFacts({ r }: { r: CareResult }) {
  const facts = [
    { k: "Việc", v: r.kind === undefined ? "Ghi từ hồ sơ khách" : KIND_TEXT[r.kind] },
    { k: "Đơn", v: r.orderCode },
    { k: "Liên hệ bằng", v: METHOD_TEXT[r.method] },
    { k: "Kết quả", v: <ContactBadge contact={r.contact} method={r.method} /> },
    { k: "Khách nói", v: r.reasonName === undefined ? undefined : <Reason r={r} /> },
    { k: "Hẹn lại lúc", v: r.callbackAt === undefined ? undefined : formatDateTime(r.callbackAt) },
    { k: "Ghi chú", v: r.note },
    { k: "Người làm", v: `${r.byName} · ${formatDateTime(r.at)}` },
  ];
  return (
    <dl className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-4 gap-y-2.5">
      {facts.map(
        ({ k, v }) =>
          v !== undefined && (
            <div key={k} className="contents">
              <dt className="text-foreground-mid">{k}</dt>
              <dd className="break-words tabular-nums">{v}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

export function ResultPopup({ r, onClose }: { r: CareResult; onClose: () => void }) {
  const { userId } = usePerms();
  const now = useNow();
  const [editing, setEditing] = useState(false);
  if (editing) return <EditResult r={r} onClose={onClose} />;
  return (
    <Popup icon={Headset} title="Kết quả chăm sóc" text={r.customer.name} onClose={onClose}>
      <PopupBody>
        <ResultFacts r={r} />
      </PopupBody>
      <PopupFooter
        cancel="Đóng"
        {...(canEdit(r, userId, now) ? { confirm: "Sửa kết quả" } : {})}
        onCancel={onClose}
        onConfirm={() => {
          setEditing(true);
        }}
      />
    </Popup>
  );
}

function EditResult({ r, onClose }: { r: CareResult; onClose: () => void }) {
  const s = useResult({
    task:
      r.taskId === undefined || r.kind === undefined
        ? undefined
        : { id: r.taskId, kind: r.kind, missed: r.missed ?? 0 },
    customerId: r.customer.id,
    method: r.method,
    editing: r,
    onSaved: () => {
      toast.success("Đã sửa kết quả");
      onClose();
    },
  });
  return (
    <Popup icon={Headset} title="Sửa kết quả" text={r.customer.name} busy={s.busy} dirty={s.dirty} onClose={onClose}>
      <PopupBody>
        <ResultFields s={s} />
        {s.message !== null && <PopupError>{s.message}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={s.busy} onCancel={onClose} onConfirm={s.save} />
      <DeclineAsk s={s} name={r.customer.name} others={0} />
    </Popup>
  );
}
