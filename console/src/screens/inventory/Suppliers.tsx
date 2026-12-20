// Nhà cung cấp /kho/nha-cung-cap (Task 729 làm lại trên khung; chức năng từ màn cũ 41cddb47: M1 Task 327, Task 570, 641).
// - Ba tab có số: Đang dùng, Đã lưu trữ (ẩn khỏi ô chọn phiếu nhập, dùng lại được), Đã xóa (HV23: khôi phục trong 30
//   ngày; còn phiếu nhập nháp thì máy chủ chặn xóa). Máy chủ trả cả mục lưu trữ (tối đa 200) nên chia tab, đếm ở máy.
// - Thêm, sửa trong hộp (FormDialog); lưu trữ, xóa có hộp hỏi lại. Mọi lệnh ghi gửi version đang xem; người khác vừa sửa
//   → version_conflict → câu riêng có Tải lại.
// - Nút ghi chỉ hiện khi có inventory.suppliers.manage; API vẫn kiểm từng yêu cầu.
// Khác màn cũ: không khung phải (danh bạ ba trường, sửa trong hộp như màn cũ); thao tác dòng là menu "⋯".
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, MoreHorizontal, Plus } from "lucide-react";
import { useState } from "react";
import {
  createSupplier,
  deleteSupplier,
  listDeletedSuppliers,
  listSuppliers,
  restoreSupplier,
  updateSupplier,
  type DeletedItem,
  type Supplier,
  type SupplierStatus,
} from "../../api";
import { ApiError, errorMessage, listState, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { DeletedItems } from "../../shared";
import {
  ConfirmDialog,
  DataTable,
  FilterBar,
  FormDialog,
  Num,
  OneLine,
  PageHeader,
  useDebounced,
  type Column,
} from "../../shared/khung";
import { useInventoryPerms } from "./inventoryData";
import {
  NAME_MAX,
  NOTE_MAX,
  PHONE_MAX,
  SUPPLIERS_KEY,
  TEXT_BAD_PHONE,
  TEXT_CONFLICT_DETAIL,
  TEXT_CONFLICT_TITLE,
  TEXT_EMPTY,
  TEXT_NAME_TAKEN,
  TEXT_NO_MATCH,
  formatPhone,
  phoneValid,
} from "./supplierRules";

const TEXT_ADD = "Thêm nhà cung cấp";
export const TEXT_DELETED_EMPTY = "Chưa có nhà cung cấp nào bị xóa";

type Editing = { mode: "new" } | { mode: "edit"; s: Supplier };
type TabKey = "active" | "archived" | "deleted";
interface Ask {
  kind: "archive" | "delete";
  s: Supplier;
}
const isTab = (v: string): v is TabKey => v === "active" || v === "archived" || v === "deleted";
const isConflict = (e: unknown) => e instanceof ApiError && e.code === "version_conflict";

/** Máy chủ chặn: người khác vừa sửa → câu riêng và nút Tải lại; lỗi khác → câu lỗi. */
function Refusal({ error, onReload }: { error: unknown; onReload: () => void }) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTriangle />
      <AlertTitle className="line-clamp-none wrap-anywhere">
        {isConflict(error) ? TEXT_CONFLICT_TITLE : errorMessage(error)}
      </AlertTitle>
      {isConflict(error) && (
        <AlertDescription>
          {TEXT_CONFLICT_DETAIL}
          <Button size="sm" variant="outline" onClick={onReload}>
            Tải lại
          </Button>
        </AlertDescription>
      )}
    </Alert>
  );
}

export function Suppliers() {
  const qc = useQueryClient();
  const perms = useInventoryPerms();
  const canManage = perms.can("inventory.suppliers.manage");
  const [tab, setTab] = useState<TabKey>("active");
  const [text, setText] = useState("");
  const term = useDebounced(text.trim().slice(0, NAME_MAX));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const list = useQuery({
    queryKey: [...SUPPLIERS_KEY, "list", { q: term }],
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listSuppliers({ query: { ...(term === "" ? {} : { q: term }), includeArchived: true } })),
  });
  const deleted = useQuery({
    queryKey: [...SUPPLIERS_KEY, "deleted"],
    queryFn: () => unwrap(listDeletedSuppliers()),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: SUPPLIERS_KEY });
  const setStatus = useWriteAction((key, b: { s: Supplier; status: SupplierStatus }) =>
    unwrap(
      updateSupplier({
        path: { id: b.s.id },
        body: { version: b.s.version, status: b.status },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const remove = useWriteAction((key, s: Supplier) =>
    unwrap(deleteSupplier({ path: { id: s.id }, body: { version: s.version }, headers: { "Idempotency-Key": key } })),
  );
  const undo = useWriteAction((key, d: DeletedItem) =>
    unwrap(restoreSupplier({ path: { id: d.id }, body: { version: d.version }, headers: { "Idempotency-Key": key } })),
  );
  /** Câu báo sau một lần ghi; xóa xong kèm bản đã xóa để Hoàn tác (khôi phục với version máy chủ trả). */
  const [done, setDone] = useState<{ text: string; undo?: DeletedItem } | null>(null);
  const busy = setStatus.pending || remove.pending || undo.pending;
  const failed = setStatus.error ?? remove.error;

  const runStatus = async (s: Supplier, status: SupplierStatus) => {
    setDone(null);
    remove.reset();
    const r = await setStatus.run({ s, status });
    setAsk(null);
    if (r.ok) {
      setDone({ text: status === "archived" ? `Đã lưu trữ "${s.name}"` : `Đã dùng lại "${s.name}"` });
      await refresh();
    }
  };
  const runDelete = async (s: Supplier) => {
    setDone(null);
    setStatus.reset();
    const r = await remove.run(s);
    setAsk(null);
    if (r.ok) {
      setDone({ text: `Đã xóa "${s.name}"`, undo: r.data });
      await refresh();
    }
  };
  const runUndo = async (d: DeletedItem) => {
    const r = await undo.run(d);
    if (r.ok) {
      setDone({ text: `Đã khôi phục "${d.name}"` });
      await refresh();
    } else setDone({ text: errorMessage(r.error) });
  };

  const activeRows = (list.data ?? []).filter((s) => s.status === "active");
  const archivedRows = (list.data ?? []).filter((s) => s.status === "archived");
  const rows = tab === "archived" ? archivedRows : activeRows;
  const count = { active: activeRows.length, archived: archivedRows.length, deleted: deleted.data?.length };
  const searching = term !== "";
  const err = list.error;

  const menu = (s: Supplier) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Thao tác với ${s.name}`} disabled={busy}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() => {
            setEditing({ mode: "edit", s });
          }}
        >
          Sửa
        </DropdownMenuItem>
        {s.status === "archived" ? (
          <DropdownMenuItem onSelect={() => void runStatus(s, "active")}>Dùng lại</DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onSelect={() => {
              setAsk({ kind: "archive", s });
            }}
          >
            Lưu trữ…
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            setAsk({ kind: "delete", s });
          }}
        >
          Xóa…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const columns: Column<Supplier>[] = [
    { key: "name", header: "Tên", cell: (s) => <OneLine text={s.name} className="font-medium" /> },
    {
      key: "phone",
      header: "Điện thoại",
      width: "w-40",
      className: "tabular-nums",
      cell: (s) => (s.phone === "" ? <span className="text-muted-foreground">—</span> : formatPhone(s.phone)),
    },
    {
      key: "note",
      header: "Ghi chú",
      cell: (s) => (s.note === "" ? <span className="text-muted-foreground">—</span> : <OneLine text={s.note} />),
    },
    ...(canManage
      ? [
          {
            key: "act",
            header: <span className="sr-only">Thao tác</span>,
            width: "w-14",
            align: "right" as const,
            cell: menu,
          },
        ]
      : []),
  ];

  const addButton = (
    <Button
      onClick={() => {
        setEditing({ mode: "new" });
      }}
    >
      <Plus />
      {TEXT_ADD}
    </Button>
  );

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-6">
      <PageHeader title="Nhà cung cấp" actions={canManage && tab !== "deleted" ? addButton : undefined} />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          if (isTab(v)) setTab(v);
        }}
      >
        <TabsList aria-label="Nhóm nhà cung cấp" className="max-w-full justify-start">
          {(
            [
              ["active", "Đang dùng"],
              ["archived", "Đã lưu trữ"],
              ["deleted", "Đã xóa"],
            ] as const
          ).map(([k, label]) => (
            <TabsTrigger key={k} value={k} className="flex-none gap-1.5 px-2.5">
              {label}
              {count[k] !== undefined && (list.isSuccess || k === "deleted") && " "}
              {count[k] !== undefined && (list.isSuccess || k === "deleted") && (
                <Num value={count[k]} className="text-xs text-muted-foreground" />
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {done !== null && (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {done.text}
          {done.undo !== undefined && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (done.undo !== undefined) void runUndo(done.undo);
              }}
            >
              Hoàn tác
            </Button>
          )}
        </p>
      )}
      {tab === "deleted" ? (
        <DeletedItems
          query={deleted}
          restore={(key, d) =>
            unwrap(
              restoreSupplier({
                path: { id: d.id },
                body: { version: d.version },
                headers: { "Idempotency-Key": key },
              }),
            )
          }
          onRestored={refresh}
          canRestore={canManage}
          nameHeader="Tên"
          noun="nhà cung cấp đã xóa"
          emptyTitle={TEXT_DELETED_EMPTY}
          emptyText="Nhà cung cấp xóa trong 30 ngày gần nhất hiện ở đây."
        />
      ) : (
        <>
          <FilterBar>
            <Input
              type="search"
              className="w-72 max-w-full"
              aria-label="Tìm nhà cung cấp"
              // API chỉ tìm theo tên (bỏ dấu), không tìm theo số điện thoại.
              placeholder="Tìm theo tên"
              maxLength={NAME_MAX}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
          </FilterBar>
          {failed !== null && (
            <Refusal
              error={failed}
              onReload={() => {
                setStatus.reset();
                remove.reset();
                void refresh();
              }}
            />
          )}
          <DataTable
            columns={columns}
            rows={rows}
            rowId={(s) => s.id}
            noun="nhà cung cấp"
            state={listState(list)}
            onRetry={() => void list.refetch()}
            requestId={err instanceof ApiError ? err.requestId : undefined}
            empty={
              searching
                ? { title: TEXT_NO_MATCH }
                : tab === "archived"
                  ? {
                      title: "Chưa có nhà cung cấp nào lưu trữ",
                      text: "Nhà cung cấp lưu trữ không hiện trong ô chọn của phiếu nhập mới; dùng lại được bất cứ lúc nào.",
                    }
                  : {
                      title: TEXT_EMPTY,
                      text: 'Thêm ở đây, hoặc gõ tên ngay trong ô "Nhà cung cấp" khi soạn phiếu nhập.',
                      ...(canManage ? { action: addButton } : {}),
                    }
            }
            card={(s) => (
              <div className="flex min-w-0 items-start gap-2 rounded-lg border bg-card p-3 text-sm">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <OneLine text={s.name} className="font-medium" />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {s.phone === "" ? "Chưa có điện thoại" : formatPhone(s.phone)}
                  </span>
                  {s.note !== "" && <OneLine text={s.note} className="text-xs text-muted-foreground" />}
                </div>
                {canManage && menu(s)}
              </div>
            )}
            pager={{
              page: 0,
              pageSize: 100,
              total: rows.length,
              hasNext: false,
              onPage: () => undefined,
              onPageSize: () => undefined,
            }}
          />
        </>
      )}
      <ConfirmDialog
        open={ask?.kind === "archive"}
        onOpenChange={(o) => {
          if (!o) setAsk(null);
        }}
        title={`Lưu trữ "${ask?.s.name ?? ""}"?`}
        text="Nhà cung cấp này không còn hiện trong ô chọn của phiếu nhập mới. Phiếu cũ vẫn giữ tên. Dùng lại được bất cứ lúc nào."
        confirmLabel="Lưu trữ"
        cancelLabel="Quay lại"
        danger={false}
        busy={setStatus.pending}
        onConfirm={() => {
          if (ask !== null) void runStatus(ask.s, "archived");
        }}
      />
      <ConfirmDialog
        open={ask?.kind === "delete"}
        onOpenChange={(o) => {
          if (!o) setAsk(null);
        }}
        title={`Xóa "${ask?.s.name ?? ""}"?`}
        text="Chuyển vào Đã xóa, khôi phục được trong 30 ngày. Phiếu cũ vẫn giữ tên. Còn phiếu nhập nháp thì chưa xóa được."
        confirmLabel="Xóa"
        busy={remove.pending}
        onConfirm={() => {
          if (ask !== null) void runDelete(ask.s);
        }}
      />
      {editing !== null && (
        <SupplierDialog
          key={editing.mode === "edit" ? `${editing.s.id}@${String(editing.s.version)}` : "new"}
          editing={editing}
          onReload={async () => {
            if (editing.mode !== "edit") return;
            const r = await list.refetch();
            const s = r.data?.find((x) => x.id === editing.s.id);
            setEditing(s === undefined ? null : { mode: "edit", s });
          }}
          onDone={() => {
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

interface Form {
  id: string;
  version: number;
  name: string;
  phone: string;
  note: string;
}

function SupplierDialog(p: { editing: Editing; onReload: () => Promise<void>; onDone: () => void }) {
  const qc = useQueryClient();
  const old = p.editing.mode === "edit" ? p.editing.s : null;
  const [name, setName] = useState(old?.name ?? "");
  const [phone, setPhone] = useState(old?.phone ?? "");
  const [note, setNote] = useState(old?.note ?? "");
  const [tried, setTried] = useState(false);
  const save = useWriteAction((key, b: Form) => {
    const body = { name: b.name, phone: b.phone, note: b.note };
    const headers = { "Idempotency-Key": key };
    return b.id === ""
      ? unwrap(createSupplier({ body, headers }))
      : unwrap(updateSupplier({ path: { id: b.id }, body: { ...body, version: b.version }, headers }));
  });
  const nameTaken = save.error instanceof ApiError && save.error.code === "supplier_name_taken";
  const nameMissing = tried && name.trim() === "";
  const phoneBad = tried && !phoneValid(phone);
  const dirty = name !== (old?.name ?? "") || phone !== (old?.phone ?? "") || note !== (old?.note ?? "");
  const submit = async () => {
    setTried(true);
    if (name.trim() === "" || !phoneValid(phone)) return;
    const r = await save.run({
      id: old?.id ?? "",
      version: old?.version ?? 0,
      name: name.trim(),
      phone: phone.trim(),
      note: note.trim(),
    });
    if (!r.ok) return;
    await qc.invalidateQueries({ queryKey: SUPPLIERS_KEY });
    p.onDone();
  };
  return (
    <FormDialog
      open
      onOpenChange={(o) => {
        if (!o) p.onDone();
      }}
      title={old === null ? TEXT_ADD : "Sửa nhà cung cấp"}
      submitLabel="Lưu"
      busy={save.pending}
      dirty={dirty}
      onSubmit={() => void submit()}
    >
      <Field data-invalid={nameMissing || nameTaken || undefined}>
        <FieldLabel htmlFor="sup-name">Tên *</FieldLabel>
        <Input
          id="sup-name"
          placeholder="VD: Xưởng lụa Vạn Phúc"
          maxLength={NAME_MAX}
          aria-invalid={nameMissing || nameTaken || undefined}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (nameTaken) save.reset();
          }}
        />
        {nameMissing && <FieldError>Nhập tên nhà cung cấp</FieldError>}
        {nameTaken && <FieldError>{TEXT_NAME_TAKEN}</FieldError>}
      </Field>
      <Field data-invalid={phoneBad || undefined}>
        <FieldLabel htmlFor="sup-phone">Điện thoại</FieldLabel>
        <Input
          id="sup-phone"
          inputMode="tel"
          placeholder="VD: 0912 345 678"
          maxLength={PHONE_MAX}
          aria-invalid={phoneBad || undefined}
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
          }}
        />
        {phoneBad && <FieldError>{TEXT_BAD_PHONE}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor="sup-note">Ghi chú</FieldLabel>
        <Textarea
          id="sup-note"
          rows={3}
          placeholder="VD: giao thứ 3, đổi lỗi 7 ngày"
          maxLength={NOTE_MAX}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </Field>
      {save.error !== null && !nameTaken && <Refusal error={save.error} onReload={() => void p.onReload()} />}
    </FormDialog>
  );
}
