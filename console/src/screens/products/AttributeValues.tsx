// Popup giá trị của một thuộc tính (plan việc 9): lọc không dấu, thêm, đổi tên ngay tại dòng, xóa khi chưa dùng.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Plus, Search, Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { updateAttributeValue, type Attribute, type AttributeValue, type UpdateAttributeValueRequest } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { INPUT, Popup, PopupBody, PopupFooter, failToast, formatCount, isConflict } from "../../shared/khung";
import { addValue, attributesKey, reloadAttributes, removeValue } from "./attributeQuery";
import { attributeErrorText, filterValues, maxValueLength, renameNote, usedText, valueError } from "./attributeRules";
import { ConfirmDelete } from "./ConfirmDelete";

/** Dòng đang đổi tên: giữ bản lúc bấm Sửa, danh sách tự tải lại cũng không đổi version dưới tay người gõ. */
interface Editing {
  base: AttributeValue;
  text: string;
}

export function AttributeValues({
  attribute,
  canManage,
  onClose,
}: {
  attribute: Attribute;
  canManage: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [text, setText] = useState("");
  const [addError, setAddError] = useState<string>();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [renameError, setRenameError] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const [deleting, setDeleting] = useState("");
  const add = useWriteAction(addValue);
  const rename = useWriteAction((key, b: { id: string; body: UpdateAttributeValueRequest }) =>
    unwrap(updateAttributeValue({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const busy = add.pending || rename.pending;

  const values = [...attribute.values].sort((a, b) => a.position - b.position);
  const shown = filterValues(values, search);
  const noun = attribute.name.toLocaleLowerCase("vi");
  const max = maxValueLength(attribute.code);
  const doomed = values.find((v) => v.id === deleting);

  /** Đưa giá trị máy chủ vừa trả vào danh sách ngay, rồi tải lại. */
  const put = (v: AttributeValue) => {
    qc.setQueryData<Attribute[]>(attributesKey, (old) =>
      old?.map((a) =>
        a.id !== attribute.id
          ? a
          : {
              ...a,
              values: a.values.some((x) => x.id === v.id)
                ? a.values.map((x) => (x.id === v.id ? v : x))
                : [...a.values, v],
            },
      ),
    );
    void reloadAttributes(qc);
  };

  const submitAdd = async () => {
    if (busy || text.trim() === "") return;
    const bad = valueError(values, text, attribute.code);
    if (bad !== undefined) {
      setAddError(bad);
      return;
    }
    setAddError(undefined);
    const r = await add.run({ id: attribute.id, value: text.trim() });
    if (!r.ok) {
      failToast(`Chưa thêm được "${text.trim()}"`, attributeErrorText(r.error));
      setAddError(attributeErrorText(r.error));
      if (r.error instanceof ApiError && r.error.code === "already_exists") void reloadAttributes(qc);
      return;
    }
    put(r.data);
    setText("");
    // Đang lọc thì giá trị vừa thêm có thể bị ẩn.
    setSearch("");
    toast.success(`Đã thêm ${noun} ${r.data.value}`);
  };

  const stopEditing = () => {
    setEditing(null);
    setRenameError(undefined);
  };

  const submitRename = async () => {
    if (busy || editing === null) return;
    const name = editing.text.trim();
    if (name === editing.base.value) {
      stopEditing();
      return;
    }
    const bad = valueError(values, name, attribute.code, editing.base.id);
    if (bad !== undefined) {
      setRenameError(bad);
      return;
    }
    setRenameError(undefined);
    const r = await rename.run({ id: editing.base.id, body: { version: editing.base.version, value: name } });
    if (!r.ok) {
      failToast("Chưa đổi được tên", attributeErrorText(r.error));
      if (isConflict(r.error)) setConflict(true);
      else setRenameError(attributeErrorText(r.error));
      if (r.error instanceof ApiError && r.error.code === "not_found") void reloadAttributes(qc);
      return;
    }
    put(r.data);
    stopEditing();
    toast.success("Đã đổi tên");
  };

  const reload = async () => {
    await reloadAttributes(qc);
    setConflict(false);
    stopEditing();
  };

  // Gõ trùng thì báo ngay, không đợi bấm.
  const liveAdd = addError ?? (text.trim() === "" ? undefined : valueError(values, text, attribute.code));
  const liveRename =
    editing === null
      ? undefined
      : (renameError ??
        (editing.text.trim() === "" ? undefined : valueError(values, editing.text, attribute.code, editing.base.id)));

  const row = (v: AttributeValue) => {
    if (editing?.base.id === v.id) {
      const note = renameNote(v.productCount);
      return (
        <Field className="gap-1.5 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              autoFocus
              aria-label={`Tên mới của ${v.value}`}
              aria-invalid={liveRename !== undefined}
              placeholder={`Tên ${noun}`}
              maxLength={max}
              className={`${INPUT} min-w-40 flex-1`}
              disabled={busy || conflict}
              value={editing.text}
              onChange={(e) => {
                setRenameError(undefined);
                setEditing({ ...editing, text: e.target.value });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitRename();
                if (e.key === "Escape") {
                  // Chỉ bỏ đổi tên, không đóng popup.
                  e.stopPropagation();
                  stopEditing();
                }
              }}
            />
            <div className="ml-auto flex gap-2">
              <Button variant="outline" className="h-9 max-md:h-11" disabled={busy} onClick={stopEditing}>
                Hủy
              </Button>
              <Button className="h-9 max-md:h-11" disabled={busy || conflict} onClick={() => void submitRename()}>
                {rename.pending && <Spinner />} Lưu
              </Button>
            </div>
          </div>
          {liveRename !== undefined && <FieldError>{liveRename}</FieldError>}
          {note !== undefined && <FieldDescription className="text-xs text-st-amber-fg">{note}</FieldDescription>}
        </Field>
      );
    }
    return (
      <div className="flex min-h-11 items-center gap-2 py-1">
        <span className="min-w-0 flex-1 break-words">{v.value}</span>
        <span className="shrink-0 text-xs text-foreground-mid tabular-nums">
          {formatCount(v.productCount)} sản phẩm
        </span>
        {canManage && (
          <div className="flex shrink-0">
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-md:size-11"
              aria-label={`Đổi tên ${v.value}`}
              disabled={busy}
              onClick={() => {
                setRenameError(undefined);
                setConflict(false);
                setEditing({ base: v, text: v.value });
              }}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="max-md:size-11"
              aria-label={`Xóa ${v.value}`}
              disabled={busy}
              onClick={() => {
                setDeleting(v.id);
              }}
            >
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <Popup
        icon={Tags}
        title={attribute.name}
        text={`${formatCount(values.length)} giá trị`}
        busy={busy}
        onClose={onClose}
      >
        <div className="flex shrink-0 flex-col gap-3 border-b px-5 py-3">
          {conflict && (
            <Alert variant="destructive">
              <AlertTitle>Người khác vừa sửa giá trị này</AlertTitle>
              <AlertDescription className="flex flex-col items-start gap-2">
                Chưa đè lên bản của họ. Tải lại để xem bản mới rồi sửa tiếp; chữ đang gõ sẽ mất.
                <Button variant="outline" onClick={() => void reload()}>
                  Tải lại
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {canManage && (
            <Field className="gap-1.5" data-invalid={liveAdd !== undefined}>
              <div className="flex gap-2">
                <Input
                  aria-label={`Thêm ${noun}`}
                  aria-invalid={liveAdd !== undefined}
                  placeholder={`Thêm ${noun} mới`}
                  maxLength={max}
                  className={`${INPUT} min-w-0 flex-1`}
                  // Không tắt ô lúc đang lưu: tắt là mất con trỏ, gõ tiếp giá trị sau bị mất chữ đầu.
                  readOnly={busy}
                  value={text}
                  onChange={(e) => {
                    setAddError(undefined);
                    setText(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void submitAdd();
                  }}
                />
                <Button
                  className="h-9 max-md:h-11"
                  disabled={busy || text.trim() === ""}
                  onClick={() => void submitAdd()}
                >
                  {add.pending ? <Spinner /> : <Plus />} Thêm
                </Button>
              </div>
              {liveAdd !== undefined && <FieldError>{liveAdd}</FieldError>}
            </Field>
          )}
          <InputGroup className={INPUT}>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              aria-label={`Lọc ${noun}`}
              placeholder={`Lọc trong ${formatCount(values.length)} giá trị`}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
            />
          </InputGroup>
        </div>
        <PopupBody className="h-[50dvh] flex-initial gap-0 py-1">
          {shown.length === 0 ? (
            <p className="py-6 text-center text-foreground-mid">
              {values.length === 0 ? "Chưa có giá trị nào" : "Không có giá trị khớp"}
            </p>
          ) : (
            <ul className="divide-y">
              {shown.map((v) => (
                <li key={v.id}>{row(v)}</li>
              ))}
            </ul>
          )}
        </PopupBody>
        <PopupFooter cancel="Đóng" busy={busy} onCancel={onClose} />
      </Popup>
      {doomed !== undefined && (
        <ConfirmDelete
          title={`Xóa ${noun}?`}
          text={doomed.value}
          confirm="Xóa"
          warning="Xóa rồi không lấy lại được, muốn dùng lại thì thêm mới."
          blocked={doomed.productCount > 0 ? usedText(doomed.productCount) : undefined}
          target={{ id: doomed.id, version: doomed.version }}
          send={removeValue}
          done={`Đã xóa ${noun} ${doomed.value}`}
          onClose={() => {
            setDeleting("");
          }}
        />
      )}
    </>
  );
}
