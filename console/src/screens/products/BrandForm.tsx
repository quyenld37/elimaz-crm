// Popup thêm, sửa thương hiệu (plan việc 15). Dùng ở màn Thương hiệu và nút thêm nhanh của form sản phẩm.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Award, Pencil } from "lucide-react";
import { toast } from "sonner";
import { createBrand, updateBrand, type Brand, type BrandInput, type UpdateBrandRequest } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PopupError, failToast, isConflict } from "../../shared/khung";
import { reloadAttributes } from "./attributeQuery";
import {
  BRAND_STATUS,
  brandBody,
  brandErrorText,
  brandErrors,
  brandsKey,
  brandsQuery,
  draftOfBrand,
  type BrandDraft,
} from "./brandQuery";
import { ConflictAlert, EditPopup, PositionField, useDraftForm } from "./editPopup";
import { TextField } from "./formFields";

interface Problem {
  text: string;
  conflict: boolean;
}

export function BrandForm({
  brand,
  onClose,
  onSaved,
}: {
  /** Thương hiệu đang sửa; không có: thêm mới. */
  brand?: Brand | undefined;
  onClose: () => void;
  onSaved: (b: Brand) => void;
}) {
  const qc = useQueryClient();
  // Bản đang sửa giữ nguyên lúc mở.
  const [base, setBase] = useState(brand);
  const { draft, setDraft, tried, setTried, problem, setProblem, leave, set } = useDraftForm<BrandDraft, Problem>(
    "Thương hiệu",
    () => draftOfBrand(brand),
  );
  const create = useWriteAction((key, body: BrandInput) =>
    unwrap(createBrand({ body, headers: { "Idempotency-Key": key } })),
  );
  const update = useWriteAction((key, b: { id: string; body: UpdateBrandRequest }) =>
    unwrap(updateBrand({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const busy = create.pending || update.pending;
  const errors = tried ? brandErrors(draft) : {};

  const submit = async () => {
    setTried(true);
    setProblem(null);
    if (Object.keys(brandErrors(draft)).length > 0) return;
    const body = brandBody(draft);
    const result =
      base === undefined
        ? await create.run(body)
        : await update.run({ id: base.id, body: { ...body, version: base.version } });
    if (!result.ok) {
      const text = brandErrorText(result.error);
      failToast("Chưa lưu được thương hiệu", text);
      setProblem({ text, conflict: isConflict(result.error) });
      return;
    }
    const saved = result.data;
    // Hiện ngay ở ô chọn của form sản phẩm, rồi mới tải lại.
    qc.setQueryData<Brand[]>(brandsKey, (old) => [...(old ?? []).filter((b) => b.id !== saved.id), saved]);
    void reloadAttributes(qc);
    toast.success(base === undefined ? "Đã thêm thương hiệu" : "Đã lưu thương hiệu");
    leave.setDirty(false);
    onSaved(saved);
  };

  const reload = async () => {
    const fresh = (await qc.query({ ...brandsQuery, staleTime: 0 }).catch(() => undefined))?.find(
      (b) => b.id === base?.id,
    );
    if (fresh === undefined) {
      toast.error("Không tải lại được, có thể thương hiệu này vừa bị xóa");
      return;
    }
    leave.setDirty(false);
    setBase(fresh);
    setDraft(draftOfBrand(fresh));
    setProblem(null);
  };

  return (
    <EditPopup
      icon={base === undefined ? Award : Pencil}
      title={base === undefined ? "Thêm thương hiệu" : "Sửa thương hiệu"}
      text={base === undefined ? "Gắn cho sản phẩm để lọc và phân loại" : base.name}
      busy={busy}
      leave={leave}
      onClose={onClose}
      onSave={() => void submit()}
    >
      {problem?.conflict === true && <ConflictAlert what="thương hiệu" onReload={() => void reload()} />}
      {problem?.conflict === false && <PopupError>{problem.text}</PopupError>}
      <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <TextField
          label="Tên thương hiệu"
          required
          placeholder="VD: Elimaz"
          maxLength={100}
          value={draft.name}
          error={errors.name}
          onValue={(name) => {
            set({ name });
          }}
        />
        <TextField
          label="Mã"
          placeholder="VD: ELZ"
          maxLength={64}
          value={draft.code}
          onValue={(code) => {
            set({ code });
          }}
        />
        <PositionField
          value={draft.position}
          error={errors.position}
          onValue={(position) => {
            set({ position });
          }}
        />
        <Field className="gap-1.5">
          <FieldLabel>Trạng thái</FieldLabel>
          <Select
            value={draft.status}
            onValueChange={(v) => {
              set({ status: v === "hidden" ? "hidden" : "active" });
            }}
          >
            <SelectTrigger aria-label="Trạng thái" className="w-full data-[size=default]:h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">{BRAND_STATUS.active.label}</SelectItem>
              <SelectItem value="hidden">{BRAND_STATUS.hidden.label}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <TextField
          label="Ghi chú"
          className="sm:col-span-2"
          placeholder="Mô tả ngắn về thương hiệu"
          maxLength={1000}
          value={draft.note}
          onValue={(note) => {
            set({ note });
          }}
        />
      </fieldset>
    </EditPopup>
  );
}
