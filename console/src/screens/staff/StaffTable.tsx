// Tab Nhân viên: bộ lọc, bảng (điện thoại: thẻ), menu dòng, Khóa và Mở khóa. Máy chủ trả cả danh sách nên lọc và chia
// trang ngay ở đây. Bộ lọc nằm trên đường link, chữ tìm thì không.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { ChevronDown, Ellipsis, KeyRound, Lock, LockOpen, Pencil, Search, UserSearch, Users } from "lucide-react";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import { lockStaff, unlockStaff } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  ColumnHead,
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  ErrorBlock,
  LockedItem,
  LockedItems,
  Pager,
  Popup,
  PopupBody,
  PopupFooter,
  SIZES,
  StatusBadge,
  TEXT_LATER,
  failToast,
  formatCount,
  patchParams,
  useColumns,
  usePerms,
  type ColumnSpec,
  type Columns,
} from "../../shared/khung";
import type { StaffRow } from "./pendingApi";
import { ResetPassword, StaffForm } from "./StaffForm";
import { STAFF_KEY, roleOptions, useStaffData, type StaffData } from "./staffData";
import { NO_ROLE, canManage, filterStaff } from "./staffFormRules";

type ColumnId = "pick" | "name" | "username" | "role" | "warehouse" | "status" | "menu";

const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "pick", label: "Chọn", width: 48, locked: true, fixed: true, pin: "start" },
  { id: "name", label: "Nhân viên", width: 220, flex: true, locked: true },
  { id: "username", label: "Tên đăng nhập", width: 200 },
  { id: "role", label: "Nhóm quyền", width: 196 },
  { id: "warehouse", label: "Kho hàng", width: 200 },
  { id: "status", label: "Trạng thái", width: 120 },
  { id: "menu", label: "Menu dòng", width: 56, locked: true, pin: "end" },
];

const LATER_COLUMNS = [
  { after: "name", label: "ID" },
  { after: "role", label: "Phòng ban" },
  { after: "status", label: "Đăng nhập 2 yếu tố" },
] as const;
const LATER_ACTIONS = ["Xóa", "Xuất dữ liệu", "Gắn thêm kho", "Gỡ toàn bộ cửa hàng", "Log phân quyền"];

const ALL = "all";

interface Actions {
  meId: string;
  busy: boolean;
  data: StaffData;
  onEdit: (id: string) => void;
  onPassword: (r: StaffRow) => void;
  onLock: (r: StaffRow) => void;
  onUnlock: (r: StaffRow) => void;
}

export function StaffTable() {
  const [sp, setSp] = useSearchParams();
  const { userId } = usePerms();
  const qc = useQueryClient();
  const phone = useIsMobile();
  const columns = useColumns("crm.nhan-vien.cot", COLUMNS);
  const source = useStaffData();
  const [text, setText] = useState("");
  const [size, setSize] = useState<string>("50");
  const [at, setAt] = useState({ key: "", page: 0 });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [password, setPassword] = useState<StaffRow>();
  const [locking, setLocking] = useState<readonly StaffRow[]>([]);
  const [running, setRunning] = useState(false);
  const status = useWriteAction((key, b: { id: string; lock: boolean }) =>
    unwrap((b.lock ? lockStaff : unlockStaff)({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const busy = running || status.pending;

  const filter = {
    warehouse: sp.get("kho") ?? "",
    role: sp.get("quyen") ?? "",
    status: sp.get("khoa") ?? "",
    text,
  };
  const data = source.data;
  const rows = data === undefined ? [] : filterStaff(data.staff, filter);
  const filterKey = JSON.stringify([filter, size]);
  const pages = Math.max(Math.ceil(rows.length / Number(size)), 1);
  const page = at.key === filterKey ? Math.min(at.page, pages - 1) : 0;
  const from = page * Number(size);
  const shown = rows.slice(from, from + Number(size));
  // Chỉ người đang thấy trên trang và sửa được mới tích được, mới bị Khóa, Mở khóa hàng loạt.
  const manageable = shown.filter((r) => canManage(r, userId));
  const selected = manageable.filter((r) => picked.has(r.id));
  const toLock = selected.filter((r) => r.status === "active");
  const toUnlock = selected.filter((r) => r.status === "locked");

  const param = (patch: Readonly<Record<string, string>>) => {
    setSp((prev) => patchParams(prev, patch), { replace: true });
  };
  const filtered = filter.warehouse !== "" || filter.role !== "" || filter.status !== "" || text !== "";
  const clear = () => {
    setText("");
    param({ kho: "", quyen: "", khoa: "" });
  };

  const asked = sp.get("sua") ?? "";
  const editing = data?.staff.find((r) => r.id === asked && canManage(r, userId));
  const formOpen = asked === "moi" || editing !== undefined;

  const setLocked = async (targets: readonly StaffRow[], lock: boolean) => {
    const verb = lock ? "khóa" : "mở khóa";
    setRunning(true);
    let failed: unknown;
    let done = 0;
    for (const r of targets) {
      const result = await status.run({ id: r.id, lock });
      if (result.ok) done += 1;
      else failed = result.error;
    }
    setRunning(false);
    setLocking([]);
    setPicked(new Set());
    void qc.invalidateQueries({ queryKey: STAFF_KEY });
    if (done === targets.length) toast.success(`Đã ${verb} ${formatCount(done)} nhân viên`);
    else if (done === 0) failToast(`Chưa ${verb} được`, failed);
    else
      toast.warning(`Mới ${verb} ${formatCount(done)}/${formatCount(targets.length)} nhân viên`, {
        description: "Xem cột Trạng thái rồi làm lại người còn thiếu.",
        duration: 10_000,
      });
  };

  const actions: Actions | undefined =
    data === undefined
      ? undefined
      : {
          meId: userId,
          busy,
          data,
          onEdit: (id) => {
            param({ sua: id });
          },
          onPassword: setPassword,
          onLock: (r) => {
            setLocking([r]);
          },
          onUnlock: (r) => void setLocked([r], false),
        };
  const toggle = (id: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const toggleAll = (on: boolean) => {
    setPicked(new Set(on ? manageable.map((r) => r.id) : []));
  };
  const allState = selected.length === 0 ? false : selected.length === manageable.length ? true : "indeterminate";

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
        <FilterSelect
          label="Kho hàng"
          wide
          value={filter.warehouse}
          options={(data?.warehouses ?? []).map((w) => ({ id: w.id, name: w.name }))}
          onChange={(v) => {
            param({ kho: v });
          }}
        />
        <InputGroup className="h-9 w-full md:w-52">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Thông tin nhân viên"
            placeholder="Thông tin nhân viên"
            autoComplete="off"
            maxLength={100}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
        </InputGroup>
        <FilterSelect
          label="Quyền"
          value={filter.role}
          options={
            data === undefined
              ? []
              : [
                  ...roleOptions(data.roles).map((r) => ({ id: r.key, name: r.name })),
                  { id: NO_ROLE, name: "Chưa xếp nhóm" },
                ]
          }
          onChange={(v) => {
            param({ quyen: v });
          }}
        />
        <FilterSelect
          label="Khóa"
          value={filter.status}
          options={[
            { id: "active", name: "Đang hoạt động" },
            { id: "locked", name: "Đã khóa" },
          ]}
          onChange={(v) => {
            param({ khoa: v });
          }}
        />
        <LockedItems items={["ID", "Đặc điểm", "Phòng ban"]} />
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="lg" className="max-md:h-9" disabled={busy || data === undefined}>
                {busy && <Spinner />} Thao tác
                {selected.length > 0 && ` (${formatCount(selected.length)})`} <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {selected.length === 0 && (
                <DropdownMenuLabel className="font-normal">Tích chọn nhân viên trước</DropdownMenuLabel>
              )}
              <DropdownMenuItem
                className="py-1.5"
                disabled={toLock.length === 0}
                onSelect={() => {
                  setLocking(toLock);
                }}
              >
                <Lock /> Khóa
              </DropdownMenuItem>
              <DropdownMenuItem
                className="py-1.5"
                disabled={toUnlock.length === 0}
                onSelect={() => void setLocked(toUnlock, false)}
              >
                <LockOpen /> Mở khóa
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {LATER_ACTIONS.map((t) => (
                <LockedItem key={t} text={t} />
              ))}
              <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
            </DropdownMenuContent>
          </DropdownMenu>
          {!phone && <ColumnMenu c={columns} later={LATER_COLUMNS} />}
        </div>
      </div>
      <div className="min-h-0 flex-1 border-t md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
        {actions === undefined ? (
          source.error !== undefined ? (
            <ErrorBlock error={source.error} what="danh sách nhân viên" onRetry={source.retry} />
          ) : (
            <Loading />
          )
        ) : shown.length === 0 ? (
          filtered ? (
            <EmptyBlock
              icon={UserSearch}
              title="Không tìm thấy nhân viên nào"
              text="Thử tên không dấu, hoặc bỏ bớt bộ lọc."
              action={
                <Button variant="outline" onClick={clear}>
                  Xóa lọc
                </Button>
              }
            />
          ) : (
            <EmptyBlock
              icon={Users}
              title="Chưa có nhân viên nào"
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    param({ sua: "moi" });
                  }}
                >
                  Thêm nhân viên
                </Button>
              }
            />
          )
        ) : phone ? (
          <ul className="divide-y divide-input">
            {shown.map((r) => (
              <PhoneRow key={r.id} r={r} a={actions} picked={picked.has(r.id)} onPick={toggle} />
            ))}
          </ul>
        ) : (
          <DesktopTable
            rows={shown}
            columns={columns}
            measure={columns.measure}
            a={actions}
            picked={picked}
            allState={allState}
            onPick={toggle}
            onPickAll={toggleAll}
          />
        )}
      </div>
      {shown.length > 0 && (
        <Pager
          from={from + 1}
          to={from + shown.length}
          total={rows.length}
          size={size}
          onSize={(v) => {
            setSize(SIZES.find((s) => s === v) ?? "50");
          }}
          onPrev={
            page === 0
              ? undefined
              : () => {
                  setAt({ key: filterKey, page: page - 1 });
                }
          }
          onNext={
            page >= pages - 1
              ? undefined
              : () => {
                  setAt({ key: filterKey, page: page + 1 });
                }
          }
        />
      )}
      {formOpen && (
        <StaffForm
          key={asked}
          row={editing}
          onClose={() => {
            param({ sua: "" });
          }}
        />
      )}
      {password !== undefined && (
        <ResetPassword
          row={password}
          onClose={() => {
            setPassword(undefined);
          }}
        />
      )}
      {locking.length > 0 && (
        <Popup
          icon={Lock}
          tone="danger"
          title={locking.length === 1 ? "Khóa nhân viên này?" : `Khóa ${formatCount(locking.length)} nhân viên?`}
          text="Người bị khóa không đăng nhập được cho tới khi mở khóa"
          busy={busy}
          onClose={() => {
            setLocking([]);
          }}
        >
          <PopupBody>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {locking.map((r) => (
                <li key={r.id} className="break-words">
                  {r.displayName} ({r.username})
                </li>
              ))}
            </ul>
          </PopupBody>
          <PopupFooter
            confirm="Khóa"
            icon={Lock}
            danger
            busy={busy}
            onCancel={() => {
              setLocking([]);
            }}
            onConfirm={() => void setLocked(locking, true)}
          />
        </Popup>
      )}
    </>
  );
}

function FilterSelect({
  label,
  wide = false,
  value,
  options,
  onChange,
}: {
  label: string;
  /** Nhãn dài hơn các ô lọc khác. */
  wide?: boolean;
  value: string;
  options: readonly { id: string; name: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <Select
      value={value === "" ? ALL : value}
      onValueChange={(v) => {
        onChange(v === ALL ? "" : v);
      }}
    >
      <SelectTrigger
        aria-label={label}
        className={cn("data-[size=default]:h-9 max-md:flex-1", wide ? "md:w-40" : "md:w-36")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{label}: tất cả</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RoleText({ r, data }: { r: StaffRow; data: StaffData }) {
  if (r.isOwner) return <span>Tài khoản chủ</span>;
  if (r.roleKey === null) return <span className="font-semibold text-st-amber-fg">Chưa xếp nhóm</span>;
  return <span>{data.roles.find((x) => x.key === r.roleKey)?.name ?? r.roleKey}</span>;
}

const warehouseText = (r: StaffRow, data: StaffData) =>
  r.warehouseIds === null
    ? "Tất cả kho"
    : r.warehouseIds.map((id) => data.warehouses.find((w) => w.id === id)?.name ?? "Kho đã xóa").join(", ");

const State = ({ r }: { r: StaffRow }) =>
  r.status === "locked" ? <StatusBadge hue="gray">Khóa</StatusBadge> : <StatusBadge hue="green">Hoạt động</StatusBadge>;

function RowMenu({ r, a }: { r: StaffRow; a: Actions }) {
  if (!canManage(r, a.meId)) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="max-md:size-9"
          disabled={a.busy}
          aria-label={`Thao tác với ${r.displayName}`}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          className="py-1.5"
          onSelect={() => {
            a.onEdit(r.id);
          }}
        >
          <Pencil /> Sửa
        </DropdownMenuItem>
        <DropdownMenuItem
          className="py-1.5"
          onSelect={() => {
            a.onPassword(r);
          }}
        >
          <KeyRound /> Đặt lại mật khẩu
        </DropdownMenuItem>
        {r.status === "locked" ? (
          <DropdownMenuItem
            className="py-1.5"
            onSelect={() => {
              a.onUnlock(r);
            }}
          >
            <LockOpen /> Mở khóa
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            variant="destructive"
            className="py-1.5"
            onSelect={() => {
              a.onLock(r);
            }}
          >
            <Lock /> Khóa
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Pick({
  r,
  a,
  on,
  onPick,
}: {
  r: StaffRow;
  a: Actions;
  on: boolean;
  onPick: (id: string, v: boolean) => void;
}) {
  if (!canManage(r, a.meId)) return null;
  return (
    <Checkbox
      aria-label={`Chọn ${r.displayName}`}
      checked={on}
      disabled={a.busy}
      onCheckedChange={(v) => {
        onPick(r.id, v === true);
      }}
    />
  );
}

function DesktopTable({
  rows,
  columns,
  measure,
  a,
  picked,
  allState,
  onPick,
  onPickAll,
}: {
  rows: readonly StaffRow[];
  columns: Columns<ColumnId>;
  measure: Columns<ColumnId>["measure"];
  a: Actions;
  picked: ReadonlySet<string>;
  allState: boolean | "indeterminate";
  onPick: (id: string, v: boolean) => void;
  onPickAll: (v: boolean) => void;
}) {
  const cell = (id: ColumnId, r: StaffRow) => {
    switch (id) {
      case "pick":
        return <Pick r={r} a={a} on={picked.has(r.id)} onPick={onPick} />;
      case "name":
        return (
          <div className="truncate font-semibold" title={r.displayName}>
            {r.displayName}
          </div>
        );
      case "username":
        return (
          <div className="truncate" title={r.username}>
            {r.username}
          </div>
        );
      case "role":
        return <RoleText r={r} data={a.data} />;
      case "warehouse":
        return <div className="line-clamp-2">{warehouseText(r, a.data)}</div>;
      case "status":
        return <State r={r} />;
      case "menu":
        return <RowMenu r={r} a={a} />;
    }
  };
  return (
    <ColumnTable
      measure={measure}
      width={columns.total}
      head={columns.shown.map((col) => (
        <ColumnHead key={col.id} col={col} align={col.id === "pick" ? "pl-4" : undefined}>
          {col.id === "pick" ? (
            <Checkbox
              aria-label="Chọn tất cả"
              checked={allState}
              disabled={a.busy}
              onCheckedChange={(v) => {
                onPickAll(v === true);
              }}
            />
          ) : col.id === "menu" ? (
            <span className="sr-only">{col.label}</span>
          ) : (
            col.label
          )}
        </ColumnHead>
      ))}
    >
      <TableBody>
        {rows.map((r) => (
          // Nền phải đặc: cột ghim lấy nền này để che phần cuộn bên dưới.
          <TableRow
            key={r.id}
            className={cn("border-0 transition-none", picked.has(r.id) ? "bg-primary-soft" : "bg-card hover:bg-muted")}
          >
            {columns.shown.map((col) => (
              <TableCell
                key={col.id}
                style={col.style}
                className={cn(
                  "h-13 border-b py-2 align-middle whitespace-normal",
                  col.id === "pick" && "pl-4",
                  col.className,
                )}
              >
                {cell(col.id, r)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ColumnTable>
  );
}

function PhoneRow({
  r,
  a,
  picked,
  onPick,
}: {
  r: StaffRow;
  a: Actions;
  picked: boolean;
  onPick: (id: string, v: boolean) => void;
}) {
  return (
    <li className={cn("flex gap-3 p-3", picked && "bg-primary-soft")}>
      {/* Người không chọn được vẫn chừa chỗ ô tích để tên thẳng hàng. */}
      <div className="w-4 shrink-0 pt-0.5">
        <Pick r={r} a={a} on={picked} onPick={onPick} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="truncate font-semibold">{r.displayName}</div>
        <div className="truncate text-xs text-foreground-mid">{r.username}</div>
        <div>
          <RoleText r={r} data={a.data} />
        </div>
        <div className="text-xs text-foreground-mid">{warehouseText(r, a.data)}</div>
        <div>
          <State r={r} />
        </div>
      </div>
      <RowMenu r={r} a={a} />
    </li>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4 p-4" role="status" aria-label="Đang tải">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}
