// Màn Danh mục (plan việc 8): bảng cây, lọc Tên, Mã, thêm, sửa, sửa Thứ tự tại dòng, xóa (cất đi).
import { useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { ChevronDown, FolderTree, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { archiveCategory, updateCategory, type Category } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { useIsMobile } from "@/hooks/use-mobile";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItem,
  PageHeader,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TEXT_LATER,
  failToast,
  formatCount,
  isConflict,
  useColumns,
  usePerms,
} from "../../shared/khung";
import { CATEGORY_COLUMNS, CATEGORY_COLUMNS_KEY, TIGHT_HIDDEN } from "./categoryColumns";
import { CategoryForm } from "./CategoryForm";
import { categoriesKey, useCategories } from "./categoryQuery";
import { CategoryCards, CategoryTable, type CategoryActions } from "./CategoryTable";
import { activeTree, filterTree, inUseText } from "./categoryTree";

const TIGHT = "(width < 1100px)";
const onTight = (changed: () => void) => {
  const media = window.matchMedia(TIGHT);
  media.addEventListener("change", changed);
  return () => {
    media.removeEventListener("change", changed);
  };
};
const isTight = () => window.matchMedia(TIGHT).matches;

/** Popup form đang mở. */
type Editing = { id?: string; parentId?: string } | null;

export function CategoryList() {
  const { can, loaded } = usePerms();
  const canManage = can("catalog.manage");
  const phone = useIsMobile();
  const tight = useSyncExternalStore(onTight, isTight);
  const columns = useColumns(CATEGORY_COLUMNS_KEY, CATEGORY_COLUMNS, tight ? TIGHT_HIDDEN : []);
  const categories = useCategories();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  // Sửa Thứ tự gặp người khác vừa sửa: báo trên đầu bảng, người xem bấm Tải lại.
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState("");
  const position = useWriteAction((key, b: { id: string; version: number; position: number }) =>
    unwrap(
      updateCategory({
        path: { id: b.id },
        body: { version: b.version, position: b.position },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const reload = () => {
    setConflict(false);
    void qc.invalidateQueries({ queryKey: categoriesKey });
  };

  const tree = activeTree(categories.data ?? []);
  const rows = filterTree(tree, name, code);
  const total = tree.reduce((sum, c) => sum + (c.productCount ?? 0), 0);

  const actions: CategoryActions = {
    canManage,
    busy: position.pending,
    saving,
    onEdit: (c) => {
      setEditing({ id: c.id });
    },
    onAddChild: (c) => {
      setEditing({ parentId: c.id });
    },
    onDelete: setDeleting,
    onPosition: (c, value) => {
      setSaving(c.id);
      void position.run({ id: c.id, version: c.version, position: value }).then((r) => {
        setSaving("");
        if (!r.ok) {
          failToast(`Chưa đổi được thứ tự của ${c.name}`, r.error);
          if (isConflict(r.error)) setConflict(true);
          return;
        }
        toast.success("Đã đổi thứ tự");
        reload();
      });
    },
  };

  const add = () => {
    setEditing({});
  };

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Danh mục"
        actions={
          loaded &&
          canManage && (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="lg" disabled>
                <Lock /> Nhập excel
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="lg">
                    Thao tác <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {["Đổi trạng thái", "Xuất dữ liệu", "Xoá cache", "Xóa nhiều dòng"].map((t) => (
                    <LockedItem key={t} text={t} />
                  ))}
                  <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button size="lg" disabled={position.pending} onClick={add}>
                <Plus /> Thêm mới
              </Button>
            </div>
          )
        }
      />
      {conflict && (
        <Alert variant="destructive" className="shrink-0">
          <AlertTitle>Người khác vừa sửa danh mục này</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Chưa đè lên bản của họ. Tải lại để xem bản mới rồi sửa tiếp.
            <Button variant="outline" onClick={reload}>
              Tải lại
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs value="product">
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Loại danh mục"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              <TabsTrigger
                value="product"
                className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                Danh mục sản phẩm
              </TabsTrigger>
              <TabsTrigger value="internal" disabled className="flex-none gap-1.5 px-3">
                Danh mục nội bộ <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5" />
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          <Input
            aria-label="Tên danh mục"
            placeholder="Tên danh mục"
            className={`${INPUT} min-w-0 flex-1 md:max-w-64`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          <Input
            aria-label="Mã danh mục"
            placeholder="Mã danh mục"
            className={`${INPUT} min-w-0 flex-1 md:max-w-48`}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
          />
          {!phone && (
            <div className="ml-auto">
              <ColumnMenu c={columns} />
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {categories.data === undefined && categories.isError ? (
            <ErrorBlock error={categories.error} what="danh mục" onRetry={() => void categories.refetch()} />
          ) : categories.data === undefined || !loaded ? (
            <div className="p-4">
              <LoadingLines n={8} />
            </div>
          ) : tree.length === 0 ? (
            <EmptyBlock
              icon={FolderTree}
              title="Chưa có danh mục nào"
              text="Danh mục giúp xếp và lọc sản phẩm."
              action={
                canManage && (
                  <Button variant="outline" onClick={add}>
                    <Plus /> Thêm mới
                  </Button>
                )
              }
            />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không có danh mục khớp"
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setName("");
                    setCode("");
                  }}
                >
                  Xóa lọc
                </Button>
              }
            />
          ) : phone ? (
            <CategoryCards rows={rows} total={total} {...actions} />
          ) : (
            <CategoryTable rows={rows} total={total} columns={columns} measure={columns.measure} {...actions} />
          )}
        </div>
      </Card>
      {editing !== null && (
        <CategoryForm
          {...editing}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={() => {
            setEditing(null);
          }}
        />
      )}
      {deleting !== null && (
        <DeleteCategory
          category={deleting}
          onClose={() => {
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}

/** Xóa là cất đi (archiveCategory); máy chủ chặn khi còn sản phẩm hay danh mục con. */
function DeleteCategory({ category, onClose }: { category: Category; onClose: () => void }) {
  const qc = useQueryClient();
  const archive = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(archiveCategory({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const reload = () => qc.invalidateQueries({ queryKey: categoriesKey });
  const inUse =
    archive.error instanceof ApiError && archive.error.code === "category_in_use"
      ? inUseText(archive.error.details)
      : undefined;
  const conflict = isConflict(archive.error);
  const confirm = async () => {
    const r = await archive.run({ id: category.id, version: category.version });
    if (!r.ok) {
      const why =
        r.error instanceof ApiError && r.error.code === "category_in_use" ? inUseText(r.error.details) : undefined;
      failToast("Chưa xóa được danh mục", why ?? r.error);
      // Số sản phẩm trên bảng đã cũ.
      if (why !== undefined) void reload();
      return;
    }
    toast.success(`Đã xóa danh mục ${category.name}`);
    await reload();
    onClose();
  };
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title="Xóa danh mục?"
      text={`${category.name} · ${formatCount(category.productCount ?? 0)} sản phẩm`}
      busy={archive.pending}
      onClose={onClose}
    >
      <PopupBody>
        <p>Xóa rồi thì không chọn được cho sản phẩm nữa, và chưa có nút lấy lại. Mã và tên vẫn giữ chỗ.</p>
        {archive.error !== null && <PopupError>{inUse ?? errorMessage(archive.error)}</PopupError>}
        {conflict && (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              void reload();
              onClose();
            }}
          >
            Tải lại
          </Button>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Xóa danh mục"
        icon={Trash2}
        danger
        busy={archive.pending}
        disabled={conflict || inUse !== undefined}
        onCancel={onClose}
        onConfirm={() => void confirm()}
      />
    </Popup>
  );
}
