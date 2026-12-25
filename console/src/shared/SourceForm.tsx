// Popup thêm, đổi tên nguồn đơn (docs/plan/cai-dat.md, việc 6): màn Cài đặt → Nguồn đơn hàng và nút Thêm nguồn ở form
// đơn. Không có thẻ <form>: popup mở giữa lúc đang lên đơn, Enter hay nút trong này không được gửi gì của đơn.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Save, Waypoints } from "lucide-react";
import { toast } from "sonner";
import { createTrafficSource, updateTrafficSource, type TrafficSource, type TrafficSourceList } from "../api";
import { ApiError, errorMessage, unwrap } from "../app/errors";
import { useWriteAction } from "../app/idempotency";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { INPUT, Popup, PopupBody, PopupError, PopupFooter, isConflict } from "./khung";
import { sourcesKey } from "./sources";

const isTaken = (e: unknown) => e instanceof ApiError && e.code === "already_exists";

export function SourceForm({
  source,
  onClose,
  onSaved,
}: {
  /** Nguồn đang đổi tên, bản mới nhất của danh sách; không có: thêm mới. */
  source?: TrafficSource | undefined;
  onClose: () => void;
  onSaved?: (s: TrafficSource) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(source?.name ?? "");
  const [tried, setTried] = useState(false);
  /** Tên vừa bị máy chủ từ chối vì trùng. */
  const [taken, setTaken] = useState<string>();
  const save = useWriteAction((key, b: { id?: string; version?: number; name: string }) => {
    const headers = { "Idempotency-Key": key };
    return b.id === undefined
      ? unwrap(createTrafficSource({ body: { name: b.name }, headers }))
      : unwrap(
          updateTrafficSource({ path: { sourceId: b.id }, body: { version: b.version ?? 0, name: b.name }, headers }),
        );
  });
  const clean = name.trim();
  const error =
    tried && clean === "" ? "Nhập tên nguồn" : taken === clean ? "Đã có nguồn tên này, kể cả nguồn đang ẩn" : null;

  const submit = async () => {
    setTried(true);
    if (clean === "" || save.pending) return;
    if (source?.name === clean) {
      onClose();
      return;
    }
    const r = await save.run({
      name: clean,
      ...(source === undefined ? {} : { id: source.id, version: source.version }),
    });
    if (!r.ok) {
      if (isTaken(r.error)) setTaken(clean);
      if (isConflict(r.error)) void qc.invalidateQueries({ queryKey: sourcesKey });
      return;
    }
    // Đặt vào bộ nhớ trước khi đọc lại: ô chọn ở form đơn có ngay nguồn vừa thêm.
    qc.setQueryData<TrafficSourceList>(sourcesKey, (old) =>
      old === undefined
        ? old
        : {
            items: old.items.some((s) => s.id === r.data.id)
              ? old.items.map((s) => (s.id === r.data.id ? r.data : s))
              : [...old.items, r.data],
          },
    );
    void qc.invalidateQueries({ queryKey: sourcesKey });
    toast.success(source === undefined ? `Đã thêm nguồn ${r.data.name}` : `Đã đổi tên nguồn thành ${r.data.name}`);
    onSaved?.(r.data);
    onClose();
  };

  return (
    <Popup
      icon={Waypoints}
      title={source === undefined ? "Thêm nguồn đơn" : "Sửa nguồn đơn"}
      text={source === undefined ? "Thêm xong chọn được ngay ở form đơn." : "Đơn cũ hiện tên mới."}
      busy={save.pending}
      onClose={onClose}
    >
      <PopupBody>
        <Field className="gap-1.5" data-invalid={error !== null}>
          <FieldLabel htmlFor="nguon-ten">Tên *</FieldLabel>
          <Input
            id="nguon-ten"
            className={INPUT}
            placeholder="VD: Facebook, Zalo, Live"
            autoComplete="off"
            maxLength={80}
            disabled={save.pending}
            aria-invalid={error !== null}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            onKeyDown={(e) => {
              // Enter đang chốt chữ của bộ gõ tiếng Việt thì chưa lưu.
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.stopPropagation();
              void submit();
            }}
          />
          {error !== null && <FieldError>{error}</FieldError>}
        </Field>
        {save.error !== null && !isTaken(save.error) && (
          <PopupError>
            {isConflict(save.error) && source !== undefined
              ? `Người khác vừa sửa nguồn này, tên hiện tại là "${source.name}". Bấm Lưu lần nữa để đổi theo chữ đang gõ.`
              : errorMessage(save.error)}
          </PopupError>
        )}
      </PopupBody>
      <PopupFooter confirm="Lưu" icon={Save} busy={save.pending} onCancel={onClose} onConfirm={() => void submit()} />
    </Popup>
  );
}
