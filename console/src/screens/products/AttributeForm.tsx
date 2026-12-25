// Popup thêm, sửa thuộc tính (plan việc 9), ô theo thứ tự của Nhanh. Dùng ở màn Thuộc tính và nút tạo nhanh của form
// sản phẩm.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Lock, Pencil, Save, Tags } from "lucide-react";
import { toast } from "sonner";
import {
  createAttribute,
  updateAttribute,
  type Attribute,
  type CreateAttributeRequest,
  type UpdateAttributeRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  INPUT,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  isConflict,
  useLeaveBlock,
  useLeaveGuard,
} from "../../shared/khung";
import { attributesKey, attributesQuery, reloadAttributes, useAttributes } from "./attributeQuery";
import {
  attributeErrorText,
  attributeErrors,
  attributePatch,
  cleanCode,
  draftOfAttribute,
  renameNote,
  type AttributeDraft,
} from "./attributeRules";
import { TextField } from "./formFields";

interface Problem {
  field?: keyof AttributeDraft;
  text: string;
  conflict?: true;
}

/** Ô của Nhanh mà máy chủ chưa có chỗ lưu. */
function LockedField({ label, placeholder }: { label: string; placeholder: string }) {
  return (
    <Field className="gap-1.5">
      <FieldLabel>
        {label} <Lock aria-label="Đang khóa" className="size-3.5 text-muted-foreground" />
      </FieldLabel>
      <Input aria-label={`${label} (đang khóa)`} placeholder={placeholder} className={INPUT} disabled />
    </Field>
  );
}

function LockedSwitch({ label, on = false }: { label: string; on?: boolean }) {
  return (
    <Field orientation="horizontal" className="items-center gap-2">
      <Switch checked={on} disabled aria-label={`${label} (đang khóa)`} />
      <FieldLabel>
        {label} <Lock aria-label="Đang khóa" className="size-3.5 text-muted-foreground" />
      </FieldLabel>
    </Field>
  );
}

export function AttributeForm({
  attribute,
  onClose,
  onSaved,
}: {
  /** Thuộc tính đang sửa; không có: thêm mới. */
  attribute?: Attribute | undefined;
  onClose: () => void;
  onSaved: (a: Attribute) => void;
}) {
  const qc = useQueryClient();
  const attributes = useAttributes();
  // Bản đang sửa giữ nguyên lúc mở.
  const [base, setBase] = useState(attribute);
  const [draft, setDraft] = useState(() => draftOfAttribute(attribute));
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const leave = useLeaveGuard("Thuộc tính");
  useLeaveBlock(leave);
  const create = useWriteAction((key, body: CreateAttributeRequest) =>
    unwrap(createAttribute({ body, headers: { "Idempotency-Key": key } })),
  );
  const update = useWriteAction((key, b: { id: string; body: UpdateAttributeRequest }) =>
    unwrap(updateAttribute({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const busy = create.pending || update.pending;

  const taken = (attributes.data ?? []).map((a) => a.code);
  const errors = tried ? attributeErrors(draft, taken, base !== undefined) : {};
  const errorOf = (k: keyof AttributeDraft) => errors[k] ?? (problem?.field === k ? problem.text : undefined);
  const set = (patch: Partial<AttributeDraft>) => {
    leave.setDirty(true);
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const close = () => {
    if (!busy) leave.guard(onClose);
  };

  const submit = async () => {
    setTried(true);
    setProblem(null);
    if (Object.keys(attributeErrors(draft, taken, base !== undefined)).length > 0) return;
    let result;
    if (base === undefined) {
      const position = draft.position.trim();
      result = await create.run({
        name: draft.name.trim(),
        code: cleanCode(draft.code),
        ...(position === "" ? {} : { position: Number(position) }),
      });
    } else {
      const body = attributePatch(base, draft);
      if (body === null) {
        onClose();
        return;
      }
      result = await update.run({ id: base.id, body });
    }
    if (!result.ok) {
      const text = attributeErrorText(result.error);
      failToast("Chưa lưu được thuộc tính", text);
      const code = result.error instanceof ApiError ? result.error.code : "";
      if (isConflict(result.error)) setProblem({ text, conflict: true });
      else if (code === "already_exists" && base === undefined) {
        setProblem({ field: "code", text: "Mã này đã có" });
        void reloadAttributes(qc);
      } else setProblem({ text });
      return;
    }
    const saved = result.data;
    // Hiện ngay ở khối Thuộc tính của form sản phẩm, rồi mới tải lại.
    qc.setQueryData<Attribute[]>(attributesKey, (old) =>
      old?.some((a) => a.id === saved.id) === true
        ? old.map((a) => (a.id === saved.id ? saved : a))
        : [...(old ?? []), saved],
    );
    void reloadAttributes(qc);
    toast.success(base === undefined ? "Đã thêm thuộc tính" : "Đã lưu thuộc tính");
    leave.setDirty(false);
    onSaved(saved);
  };

  const reload = async () => {
    const fresh = (await qc.query({ ...attributesQuery, staleTime: 0 }).catch(() => undefined))?.find(
      (a) => a.id === base?.id,
    );
    if (fresh === undefined) {
      toast.error("Không tải lại được, có thể thuộc tính này vừa bị xóa");
      return;
    }
    leave.setDirty(false);
    setBase(fresh);
    setDraft(draftOfAttribute(fresh));
    setProblem(null);
  };

  const note = base !== undefined && draft.name.trim() !== base.name ? renameNote(base.productCount) : undefined;
  return (
    <>
      <Popup
        icon={base === undefined ? Tags : Pencil}
        title={base === undefined ? "Thêm thuộc tính" : "Sửa thuộc tính"}
        text={base === undefined ? "Như màu, size, chất liệu" : base.name}
        size="md"
        busy={busy}
        onClose={close}
      >
        <PopupBody>
          {problem?.conflict === true && (
            <Alert variant="destructive">
              <AlertTitle>Người khác vừa sửa thuộc tính này</AlertTitle>
              <AlertDescription className="flex flex-col items-start gap-2">
                Chưa đè lên bản của họ. Tải lại để xem bản mới rồi sửa tiếp; chữ đang gõ sẽ mất.
                <Button type="button" variant="outline" onClick={() => void reload()}>
                  Tải lại
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {problem !== null && problem.field === undefined && problem.conflict !== true && (
            <PopupError>{problem.text}</PopupError>
          )}
          <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <LockedField label="Danh mục" placeholder="Mọi danh mục" />
            <LockedField label="Nhóm thuộc tính" placeholder="Chưa chia nhóm" />
            <LockedField label="Thuộc tính cha" placeholder="Không có" />
            <div className="flex flex-col gap-1.5">
              <TextField
                label="Tên thuộc tính"
                required
                placeholder="VD: Chất liệu vải"
                maxLength={100}
                value={draft.name}
                error={errorOf("name")}
                onValue={(name) => {
                  set({ name });
                }}
              />
              {note !== undefined && <FieldDescription className="text-xs text-st-amber-fg">{note}</FieldDescription>}
            </div>
            <div className="flex flex-col gap-1.5">
              <TextField
                label="Mã thuộc tính"
                required
                placeholder="VD: chat-lieu"
                maxLength={40}
                disabled={base !== undefined}
                value={draft.code}
                error={errorOf("code")}
                onValue={(code) => {
                  set({ code });
                }}
              />
              <FieldDescription className="text-xs">
                {base === undefined ? "Viết liền không dấu. Lưu rồi không đổi được." : "Mã không đổi được."}
              </FieldDescription>
            </div>
            <LockedField label="Đơn vị" placeholder="VD: cm" />
            <TextField
              label="Thứ tự"
              inputMode="numeric"
              placeholder="VD: 1 (số nhỏ đứng trước)"
              maxLength={9}
              value={draft.position}
              error={errorOf("position")}
              onValue={(position) => {
                set({ position });
              }}
            />
            <LockedField label="Mô tả" placeholder="Ghi chú về thuộc tính" />
            <LockedSwitch label="Phải nhập" />
            <LockedSwitch label="Có thể tìm kiếm" on />
          </fieldset>
        </PopupBody>
        <PopupFooter confirm="Lưu" icon={Save} busy={busy} onCancel={close} onConfirm={() => void submit()} />
      </Popup>
      {leave.ask}
    </>
  );
}
