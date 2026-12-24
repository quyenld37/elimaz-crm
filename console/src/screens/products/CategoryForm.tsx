// Popup thêm, sửa danh mục (plan việc 8), ô theo thứ tự của Nhanh. Dùng ở màn Danh mục và nút thêm nhanh của form sản phẩm.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { FolderPen, FolderPlus, Lock, Save } from "lucide-react";
import { toast } from "sonner";
import {
  createCategory,
  updateCategory,
  type Category,
  type CreateCategoryRequest,
  type UpdateCategoryRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  isConflict,
  useLeaveBlock,
  useLeaveGuard,
} from "../../shared/khung";
import { categoriesKey, categoriesQuery, useCategories } from "./categoryQuery";
import {
  categoryPatch,
  cleanSlug,
  draftErrors,
  draftOf,
  parentChoices,
  takenField,
  type CategoryDraft,
} from "./categoryTree";
import { TextField } from "./formFields";

const NONE = "none";
/** Form cao trên điện thoại: câu báo vừa hiện phải cuộn vào tầm nhìn. */
const show = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

export interface CategoryFormProps {
  /** Danh mục đang sửa; không có: thêm mới. */
  id?: string;
  /** Danh mục cha điền sẵn khi thêm mới. */
  parentId?: string;
  onClose: () => void;
  onSaved: (c: Category) => void;
}

export function CategoryForm(p: CategoryFormProps) {
  const categories = useCategories();
  const title = p.id === undefined ? "Thêm danh mục" : "Sửa danh mục";
  if (categories.data !== undefined) return <Editor {...p} title={title} rows={categories.data} />;
  return (
    <Popup icon={FolderPen} title={title} text="Danh mục sản phẩm" size="md" onClose={p.onClose}>
      <PopupBody>
        {categories.isError ? (
          <ErrorBlock error={categories.error} what="danh mục" onRetry={() => void categories.refetch()} />
        ) : (
          <LoadingLines n={5} />
        )}
      </PopupBody>
    </Popup>
  );
}

interface Problem {
  field?: keyof CategoryDraft;
  text: string;
  conflict?: true;
}

function Editor({
  id,
  parentId,
  onClose,
  onSaved,
  title,
  rows,
}: CategoryFormProps & { title: string; rows: readonly Category[] }) {
  const qc = useQueryClient();
  // Bản đang sửa giữ nguyên lúc mở: danh sách tự tải lại cũng không đổi version dưới tay người gõ.
  const [base, setBase] = useState(() => rows.find((c) => c.id === id));
  const [draft, setDraft] = useState(() => draftOf(base, parentId));
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const leave = useLeaveGuard("Danh mục");
  useLeaveBlock(leave);
  const create = useWriteAction((key, body: CreateCategoryRequest) =>
    unwrap(createCategory({ body, headers: { "Idempotency-Key": key } })),
  );
  const update = useWriteAction((key, b: { id: string; body: UpdateCategoryRequest }) =>
    unwrap(updateCategory({ path: { id: b.id }, body: b.body, headers: { "Idempotency-Key": key } })),
  );
  const busy = create.pending || update.pending;

  const errors = tried ? draftErrors(draft) : {};
  const errorOf = (k: keyof CategoryDraft) => errors[k] ?? (problem?.field === k ? problem.text : undefined);
  const set = (patch: Partial<CategoryDraft>) => {
    leave.setDirty(true);
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const close = () => {
    if (!busy) leave.guard(onClose);
  };

  const why = async (error: unknown): Promise<Problem> => {
    if (isConflict(error)) return { text: errorMessage(error), conflict: true };
    if (!(error instanceof ApiError)) return { text: errorMessage(error) };
    if (error.code === "already_exists") {
      const fresh = await categories();
      return takenField(fresh, draft, base?.id ?? "");
    }
    if (error.code === "category_cycle" || error.code === "category_too_deep") {
      return { field: "parentId", text: errorMessage(error) };
    }
    if (error.code === "not_found") {
      void qc.invalidateQueries({ queryKey: categoriesKey });
      return { text: "Danh mục này hoặc danh mục cha vừa bị xóa. Đóng rồi mở lại" };
    }
    return { text: errorMessage(error) };
  };
  /** Danh sách mới nhất; không tải được thì dùng bản đang có. */
  const categories = () => qc.query({ ...categoriesQuery, staleTime: 0 }).catch(() => [...rows]);

  const submit = async () => {
    setTried(true);
    setProblem(null);
    if (Object.keys(draftErrors(draft)).length > 0) return;
    let result;
    if (base === undefined) {
      const position = draft.position.trim();
      result = await create.run({
        name: draft.name.trim(),
        slug: cleanSlug(draft.slug),
        ...(draft.parentId === "" ? {} : { parentId: draft.parentId }),
        ...(position === "" ? {} : { position: Number(position) }),
      });
    } else {
      const body = categoryPatch(base, draft);
      if (Object.keys(body).length === 1) {
        onClose();
        return;
      }
      result = await update.run({ id: base.id, body });
    }
    if (!result.ok) {
      failToast("Chưa lưu được danh mục", result.error);
      setProblem(await why(result.error));
      return;
    }
    const saved = result.data;
    // Hiện ngay ở ô chọn danh mục, rồi mới tải lại số sản phẩm.
    qc.setQueryData<Category[]>(categoriesKey, (old) => {
      const before = old?.find((c) => c.id === saved.id);
      const next = { productCount: before?.productCount ?? 0, ...saved };
      return before === undefined ? [...(old ?? []), next] : old?.map((c) => (c.id === saved.id ? next : c));
    });
    void qc.invalidateQueries({ queryKey: categoriesKey });
    toast.success(base === undefined ? "Đã thêm danh mục" : "Đã lưu danh mục");
    leave.setDirty(false);
    onSaved(saved);
  };

  const reload = async () => {
    const fresh = (await categories()).find((c) => c.id === base?.id);
    if (fresh?.status !== "active") {
      toast.error("Danh mục này vừa bị xóa");
      onClose();
      return;
    }
    leave.setDirty(false);
    setBase(fresh);
    setDraft(draftOf(fresh));
    setProblem(null);
  };

  const parents = parentChoices(rows, base?.id ?? "");
  return (
    <>
      <Popup
        icon={base === undefined ? FolderPlus : FolderPen}
        title={title}
        text={base === undefined ? "Danh mục sản phẩm" : base.name}
        size="md"
        busy={busy}
        onClose={close}
      >
        <PopupBody>
          {problem?.conflict === true && (
            <Alert ref={show} variant="destructive">
              <AlertTitle>Người khác vừa sửa danh mục này</AlertTitle>
              <AlertDescription className="flex flex-col items-start gap-2">
                Chưa đè lên bản của họ. Tải lại để xem bản mới rồi sửa tiếp; chữ đang gõ sẽ mất.
                <Button type="button" variant="outline" onClick={() => void reload()}>
                  Tải lại
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {problem !== null && problem.field === undefined && problem.conflict !== true && (
            <div ref={show}>
              <PopupError>{problem.text}</PopupError>
            </div>
          )}
          <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
            <Field className="gap-1.5">
              <FieldLabel>
                Trạng thái <Lock aria-label="Đang khóa" className="size-3.5 text-muted-foreground" />
              </FieldLabel>
              <Select value="active" disabled>
                <SelectTrigger aria-label="Trạng thái (đang khóa)" className="w-full data-[size=default]:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Hoạt động</SelectItem>
                  <SelectItem value="hidden">Ẩn</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <TextField
              label="Tên"
              required
              placeholder="VD: Sơ mi nữ"
              maxLength={100}
              value={draft.name}
              error={errorOf("name")}
              onValue={(name) => {
                set({ name });
              }}
            />
            <div className="flex flex-col gap-1.5">
              <TextField
                label="Mã"
                required
                placeholder="VD: so-mi-nu"
                maxLength={80}
                value={draft.slug}
                error={errorOf("slug")}
                onValue={(slug) => {
                  set({ slug });
                }}
              />
              <FieldDescription className="text-xs">
                Chữ không dấu, số, gạch nối. Dùng làm đường dẫn web.
              </FieldDescription>
            </div>
            <Field className="gap-1.5" data-invalid={errorOf("parentId") !== undefined}>
              <FieldLabel>Danh mục cha</FieldLabel>
              <Select
                value={draft.parentId === "" ? NONE : draft.parentId}
                onValueChange={(v) => {
                  set({ parentId: v === NONE ? "" : v });
                }}
              >
                <SelectTrigger
                  aria-label="Danh mục cha"
                  aria-invalid={errorOf("parentId") !== undefined}
                  className="w-full min-w-0 data-[size=default]:h-9"
                >
                  <SelectValue placeholder="Chọn danh mục cha" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Không có (danh mục gốc)</SelectItem>
                  {parents.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.path}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errorOf("parentId") !== undefined && <FieldError>{errorOf("parentId")}</FieldError>}
            </Field>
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
          </fieldset>
          <LockedItems
            items={[
              "Hiển thị trang chủ",
              "Mô tả",
              "Tag website",
              "Tiêu đề trang (meta)",
              "Mô tả trang (meta)",
              "Từ khóa trang (meta)",
              "Ảnh",
              "Icon",
              "Mô tả chi tiết",
            ]}
          />
        </PopupBody>
        <PopupFooter confirm="Lưu" icon={Save} busy={busy} onCancel={close} onConfirm={() => void submit()} />
      </Popup>
      {leave.ask}
    </>
  );
}
