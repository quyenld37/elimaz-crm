// Màn Kho — danh bạ nhà cung cấp (kế hoạch M1 Task 327; chuyển sang src/ui ở Task 572, mockup ux-2911; ba thẻ có số S14 ở
// Task 641). Lưu trữ (ẩn khỏi ô chọn, dùng lại được) khác Xóa (Task 570, HV23: vào "Đã xóa", khôi phục trong 30 ngày, còn
// phiếu nhập nháp thì chặn). Máy chủ trả cả mục lưu trữ (tối đa 200) nên chia thẻ Đang dùng / Đã lưu trữ và đếm ở máy.
// Sửa, lưu trữ, xóa, khôi phục gửi version đang xem; người khác vừa sửa → version_conflict → "Nhà cung cấp đã thay đổi,
// tải lại.". Nút ghi chỉ hiện khi có inventory.suppliers.manage; API vẫn kiểm từng yêu cầu.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  createSupplier,
  deleteSupplier,
  getMe,
  listDeletedSuppliers,
  listSuppliers,
  restoreSupplier,
  updateSupplier,
  type Supplier,
  type SupplierStatus,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { DeletedItemsTable, useSoftDelete } from "../../app/softDelete";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import {
  Button,
  DataTable,
  FormDialog,
  Notice,
  PageHeader,
  SearchField,
  Stack,
  Tabs,
  TextField,
  confirm,
  type ActionMenuItem,
  type DataColumn,
} from "../../ui";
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
import "./m7.css";

const PERM_MANAGE = "inventory.suppliers.manage";
const TEXT_ADD = "Thêm nhà cung cấp";
export const TEXT_DELETED_EMPTY = "Chưa có nhà cung cấp nào bị xóa";

type Editing = { mode: "new" } | { mode: "edit"; s: Supplier };
type TabKey = "active" | "archived" | "deleted";

const isConflict = (e: unknown) => e instanceof ApiError && e.code === "version_conflict";

/** Hộp báo khi máy chủ chặn: người khác vừa sửa → câu riêng và nút Tải lại. */
function Refusal({ error, message, onReload }: { error: unknown; message: string | null; onReload: () => void }) {
  if (isConflict(error)) {
    return (
      <Notice tone="err" title={TEXT_CONFLICT_TITLE} action={{ label: "Tải lại", onClick: onReload }}>
        {TEXT_CONFLICT_DETAIL}
      </Notice>
    );
  }
  return <Notice tone="err" title={message ?? errorMessage(error)} />;
}

export function Suppliers() {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const canManage = hasPermission(me.data?.grants ?? [], PERM_MANAGE);
  const [tab, setTab] = useState<TabKey>("active");
  const [term, setTerm] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);

  const list = useQuery({
    queryKey: [...SUPPLIERS_KEY, "list", { q: term }],
    queryFn: () => unwrap(listSuppliers({ query: { ...(term !== "" && { q: term }), includeArchived: true } })),
    placeholderData: keepPreviousData,
  });
  const deleted = useQuery({
    queryKey: [...SUPPLIERS_KEY, "deleted"],
    queryFn: () => unwrap(listDeletedSuppliers()),
  });

  const setStatus = useWriteAction((key, b: { id: string; version: number; status: SupplierStatus }) =>
    unwrap(
      updateSupplier({
        path: { id: b.id },
        body: { version: b.version, status: b.status },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const soft = useSoftDelete<Supplier, Supplier>({
    prepare: (s) => Promise.resolve(s),
    remove: (key, s) =>
      unwrap(deleteSupplier({ path: { id: s.id }, body: { version: s.version }, headers: { "Idempotency-Key": key } })),
    restore: (key, d) =>
      unwrap(
        restoreSupplier({ path: { id: d.id }, body: { version: d.version }, headers: { "Idempotency-Key": key } }),
      ),
    refresh: () => qc.invalidateQueries({ queryKey: SUPPLIERS_KEY }),
    ask: (s) => ({
      title: `Xóa "${s.name}"?`,
      body: "Chuyển vào Đã xóa, khôi phục được trong 30 ngày. Phiếu cũ vẫn giữ tên. Còn phiếu nhập nháp thì chưa xóa được.",
      confirmLabel: "Xóa",
    }),
    removedText: (s) => `Đã xóa "${s.name}"`,
    restoredText: (d) => `Đã khôi phục "${d.name}"`,
  });
  const busy = setStatus.pending || soft.pending;
  const refresh = () => qc.invalidateQueries({ queryKey: SUPPLIERS_KEY });

  const runStatus = async (s: Supplier, status: SupplierStatus) => {
    const r = await setStatus.run({ id: s.id, version: s.version, status });
    if (r.ok) await refresh();
  };
  const archive = async (s: Supplier) => {
    setStatus.reset();
    const ok = await confirm({
      title: `Lưu trữ "${s.name}"?`,
      body: "Nhà cung cấp này không còn hiện trong ô chọn của phiếu nhập mới. Phiếu cũ vẫn giữ tên. Dùng lại được bất cứ lúc nào.",
      confirmLabel: "Lưu trữ",
      cancelLabel: "Quay lại",
    });
    if (ok) await runStatus(s, "archived");
  };
  const activeRows = list.data?.filter((s) => s.status === "active");
  const archivedRows = list.data?.filter((s) => s.status === "archived");
  const rows = tab === "archived" ? archivedRows : activeRows;
  const searching = term !== "";
  const err = setStatus.error !== null ? setStatus : null;

  const columns: DataColumn<Supplier>[] = [
    { key: "name", header: "Tên", truncate: true, phone: "title", cell: (s) => <b>{s.name}</b> },
    {
      key: "phone",
      header: "Điện thoại",
      phone: "meta",
      cell: (s) =>
        s.phone === "" ? <span className="muted">—</span> : <span className="num">{formatPhone(s.phone)}</span>,
    },
    {
      key: "note",
      header: "Ghi chú",
      truncate: true,
      phone: "meta",
      cell: (s) => (s.note === "" ? <span className="muted">—</span> : s.note),
    },
  ];
  const actions = (s: Supplier): ActionMenuItem[] => [
    {
      label: "Sửa",
      icon: "edit",
      onSelect: () => {
        setEditing({ mode: "edit", s });
      },
    },
    s.status === "archived"
      ? { label: "Dùng lại", onSelect: () => void runStatus(s, "active") }
      : { label: "Lưu trữ…", onSelect: () => void archive(s) },
    { label: "Xóa…", icon: "delete", danger: true, onSelect: () => void soft.remove(s) },
  ];
  return (
    <>
      <Stack gap="lg">
        <PageHeader
          title="Nhà cung cấp"
          actions={
            canManage && tab !== "deleted" ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditing({ mode: "new" });
                }}
              >
                {TEXT_ADD}
              </Button>
            ) : undefined
          }
        />
        <Stack gap="md">
          <Tabs
            label="Nhóm nhà cung cấp"
            value={tab}
            onChange={(k) => {
              setTab(k === "deleted" ? "deleted" : k === "archived" ? "archived" : "active");
            }}
            tabs={[
              { key: "active", label: "Đang dùng", count: activeRows?.length },
              { key: "archived", label: "Đã lưu trữ", count: archivedRows?.length },
              { key: "deleted", label: "Đã xóa", count: deleted.data?.length },
            ]}
          />

          {tab !== "deleted" && (
            <>
              <div className="sup-bar">
                <SearchField
                  label="Tìm nhà cung cấp"
                  // API chỉ tìm theo tên (bỏ dấu), không tìm theo số điện thoại.
                  placeholder="Tìm theo tên"
                  onSearch={(q) => {
                    setTerm(q.trim());
                  }}
                />
              </div>
              {err !== null && (
                <Refusal
                  error={err.error}
                  message={err.message}
                  onReload={() => {
                    err.reset();
                    void refresh();
                  }}
                />
              )}
              <Stack gap="sm">
                <div className="sup-tbl">
                  <DataTable
                    caption={tab === "archived" ? "Nhà cung cấp đã lưu trữ" : "Nhà cung cấp"}
                    columns={columns}
                    rows={rows}
                    rowKey={(s) => s.id}
                    rowActions={canManage ? actions : undefined}
                    actionsLabel={(s) => `Thao tác với ${s.name}`}
                    loading={list.isPending}
                    refreshing={(list.isFetching && rows !== undefined) || busy}
                    error={list.isError ? list.error : undefined}
                    onRetry={() => void list.refetch()}
                    more={
                      rows === undefined || rows.length === 0
                        ? undefined
                        : { shown: rows.length, hasMore: false, noun: "nhà cung cấp", onMore: () => undefined }
                    }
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
                              action: canManage
                                ? {
                                    label: TEXT_ADD,
                                    onClick: () => {
                                      setEditing({ mode: "new" });
                                    },
                                  }
                                : undefined,
                            }
                    }
                  />
                </div>
              </Stack>
            </>
          )}

          {tab === "deleted" && (
            <DeletedItemsTable
              caption="Nhà cung cấp đã xóa"
              nameColumn={{ key: "name", header: "Tên", cell: (d) => <b>{d.name}</b> }}
              query={deleted}
              busy={busy}
              emptyTitle={TEXT_DELETED_EMPTY}
              emptyText="Nhà cung cấp xóa trong 30 ngày gần nhất hiện ở đây."
              label={(d) => `Thao tác với ${d.name}`}
              onRestore={canManage ? (d) => void soft.undo(d) : undefined}
            />
          )}
        </Stack>
      </Stack>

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
    </>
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
  const [phoneBad, setPhoneBad] = useState(false);
  const save = useWriteAction((key, b: Form) => {
    const body = { name: b.name, phone: b.phone, note: b.note };
    const headers = { "Idempotency-Key": key };
    return b.id === ""
      ? unwrap(createSupplier({ body, headers }))
      : unwrap(updateSupplier({ path: { id: b.id }, body: { ...body, version: b.version }, headers }));
  });
  const nameTaken = save.error instanceof ApiError && save.error.code === "supplier_name_taken";
  const dirty = name !== (old?.name ?? "") || phone !== (old?.phone ?? "") || note !== (old?.note ?? "");

  const submit = async () => {
    if (!phoneValid(phone)) {
      setPhoneBad(true);
      return;
    }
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
      title={old === null ? TEXT_ADD : "Sửa nhà cung cấp"}
      onClose={p.onDone}
      onSubmit={() => void submit()}
      submitLabel="Lưu"
      submitDisabledReason={name.trim() === "" ? "Nhập tên nhà cung cấp" : undefined}
      busy={save.pending}
      dirty={dirty}
    >
      <TextField
        label="Tên"
        required
        placeholder="VD: Xưởng lụa Vạn Phúc"
        maxLength={NAME_MAX}
        value={name}
        error={nameTaken ? TEXT_NAME_TAKEN : undefined}
        onChange={(v) => {
          setName(v);
          if (nameTaken) save.reset();
        }}
      />
      <TextField
        label="Điện thoại"
        placeholder="VD: 0912 345 678"
        maxLength={PHONE_MAX}
        value={phone}
        error={phoneBad ? TEXT_BAD_PHONE : undefined}
        onChange={(v) => {
          setPhone(v);
          setPhoneBad(false);
        }}
      />
      <TextField
        label="Ghi chú"
        placeholder="VD: giao thứ 3, đổi lỗi 7 ngày"
        multiline
        maxLength={NOTE_MAX}
        value={note}
        onChange={setNote}
      />
      {save.error !== null && !nameTaken && (
        <Refusal error={save.error} message={save.message} onReload={() => void p.onReload()} />
      )}
    </FormDialog>
  );
}
