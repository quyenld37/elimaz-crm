// Tab Phân quyền: quyền riêng một người, thay hẳn quyền nhóm, có nút Lưu. Bản đang sửa nhớ version lúc bắt đầu sửa, nên
// người khác lưu chen giữa thì máy chủ trả 409 chứ không bị ghi đè.
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, RotateCcw, Save, ShieldOff, UserSearch } from "lucide-react";
import { toast } from "sonner";
import {
  clearStaffPermissions,
  getPermissionMatrix,
  getStaffPermissions,
  listStaffBasic,
  setStaffPermissions,
  type PermissionMatrix,
  type PermissionMatrixRow,
  type StaffBasic,
  type StaffPermissions,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Popup,
  PopupFooter,
  TickBox,
  isConflict,
  patchParams,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { ColumnTitle, FunctionRow, FunctionTable } from "./FunctionTable";
import { canTick, clustersOf } from "./matrixRules";
import { copyFromRole, groupLeaves, needsEmptyConfirm, sameTicks, setMany, stateOf, type Tri } from "./ownRules";
import { PermissionFilter, type Picked } from "./PermissionFilter";
import { STAFF_KEY } from "./staffData";
import { MATRIX_KEY } from "./useMatrixWrites";

/** Không giữ bản cũ: mở lại người nào là đọc mới người đó. */
const usePermissionsOf = (id: string) =>
  useQuery({
    queryKey: queryKey("identity.staff", "permissions", id),
    queryFn: () => unwrap(getStaffPermissions({ path: { id } })),
    enabled: id !== "",
    gcTime: 0,
  });

export function StaffPermissionsTab() {
  const [sp, setSp] = useSearchParams();
  const staff = useQuery({
    queryKey: queryKey("identity.staff", "basic"),
    queryFn: () => unwrap(listStaffBasic()),
  });
  const matrix = useQuery({ queryKey: MATRIX_KEY, queryFn: () => unwrap(getPermissionMatrix()) });
  const picked: Picked = { nv: sp.get("nv") ?? "", group: sp.get("ssn") ?? "", person: sp.get("ssv") ?? "" };

  const failed = [staff, matrix].find((q) => q.data === undefined && q.isError);
  if (failed !== undefined) {
    return <ErrorBlock error={failed.error} what="phân quyền" onRetry={() => void failed.refetch()} />;
  }
  if (staff.data === undefined || matrix.data === undefined) {
    return (
      <div className="p-4">
        <LoadingLines n={6} />
      </div>
    );
  }
  const person = staff.data.find((s) => s.id === picked.nv);
  return (
    <>
      <PermissionFilter
        key={`${picked.nv}|${picked.group}|${picked.person}`}
        value={picked}
        people={staff.data}
        groups={matrix.data.roles.filter((r) => r.hasColumn)}
        onFilter={(v) => {
          setSp((prev) => patchParams(prev, { nv: v.nv, ssn: v.group, ssv: v.person }), { replace: true });
        }}
      />
      {person === undefined ? (
        <div className="border-t">
          <EmptyBlock
            icon={UserSearch}
            title={picked.nv === "" ? "Bạn chưa chọn nhân viên" : "Không tìm thấy nhân viên này"}
          />
        </div>
      ) : (
        <Editor
          key={person.id}
          person={person}
          matrix={matrix.data}
          group={picked.group}
          other={staff.data.find((s) => s.id === picked.person)}
        />
      )}
    </>
  );
}

interface Draft {
  ticked: ReadonlySet<string>;
  version: number;
}

function Editor({
  person,
  matrix,
  group,
  other,
}: {
  person: StaffBasic;
  matrix: PermissionMatrix;
  group: string;
  other: StaffBasic | undefined;
}) {
  const own = usePermissionsOf(person.id);
  const compared = usePermissionsOf(other?.id ?? "");
  const failed = [own, ...(other === undefined ? [] : [compared])].find((q) => q.data === undefined && q.isError);
  if (failed !== undefined) {
    return <ErrorBlock error={failed.error} what="quyền của người này" onRetry={() => void failed.refetch()} />;
  }
  if (own.data === undefined || (other !== undefined && compared.data === undefined)) {
    return (
      <div className="border-t p-4">
        <LoadingLines n={10} />
      </div>
    );
  }

  const roleName = (key: string | null) => matrix.roles.find((r) => r.key === key)?.name;
  const against =
    compared.data !== undefined && other !== undefined
      ? { name: other.displayName, ticked: compared.data.own ?? compared.data.role, copy: false }
      : group !== ""
        ? {
            name: roleName(group) ?? group,
            ticked: matrix.roles.find((r) => r.key === group)?.ticked ?? [],
            copy: true,
          }
        : {
            name: person.isOwner ? "Chủ shop" : (roleName(person.roleKey) ?? "Chưa xếp nhóm"),
            ticked: own.data.role,
            copy: person.roleKey !== null,
          };
  return (
    <Sheet
      person={person}
      rows={matrix.rows}
      data={own.data}
      against={against}
      groupName={roleName(person.roleKey)}
      reload={async () => {
        await own.refetch();
      }}
    />
  );
}

function Sheet({
  person,
  rows,
  data,
  against,
  groupName,
  reload,
}: {
  person: StaffBasic;
  rows: readonly PermissionMatrixRow[];
  data: StaffPermissions;
  /** Cột giữa: nhóm hay người đang so; `copy`: là nhóm, có mũi tên chép. */
  against: { name: string; ticked: readonly string[]; copy: boolean };
  groupName: string | undefined;
  reload: () => Promise<void>;
}) {
  const qc = useQueryClient();
  const phone = useIsMobile();
  const [sp] = useSearchParams();
  const { userId } = usePerms();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [asking, setAsking] = useState<"empty" | "reset" | null>(null);

  const why = person.isOwner
    ? "Tài khoản chủ luôn đủ quyền, không đặt quyền riêng."
    : person.id === userId
      ? "Bạn không sửa được quyền riêng của chính mình."
      : null;
  const saved = useMemo(
    () => (person.isOwner ? copyFromRole(data.role, rows) : new Set(data.own ?? [])),
    [person.isOwner, data, rows],
  );
  const ticked = draft?.ticked ?? saved;
  const dirty = draft !== null && !sameTicks(draft.ticked, saved);

  const leave = useLeaveGuard("Quyền riêng");
  const tab = sp.get("tab");
  // Chỉ đổi ô so sánh thì bản đang sửa còn nguyên, không hỏi.
  useLeaveBlock(leave, {
    keeps: (search) => {
      const to = new URLSearchParams(search);
      return to.get("nv") === person.id && to.get("tab") === tab;
    },
  });
  useEffect(() => {
    leave.setDirty(dirty);
  });

  const save = useWriteAction((key, b: { id: string; ticked: string[]; version: number }) =>
    unwrap(
      setStaffPermissions({
        path: { id: b.id },
        body: { ticked: b.ticked, version: b.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const clear = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(
      clearStaffPermissions({
        path: { id: b.id },
        query: { version: b.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const busy = save.pending || clear.pending;
  const locked = busy || why !== null;

  const version = data.version;
  const { reset: resetSave } = save;
  const change = useCallback(
    (ids: readonly string[], on: boolean) => {
      resetSave();
      setDraft((d) => ({ ticked: setMany(d?.ticked ?? saved, ids, on), version: d?.version ?? version }));
    },
    [saved, version, resetSave],
  );

  const done = async (result: Awaited<ReturnType<typeof save.run>>, text: string) => {
    setAsking(null);
    if (result.ok) {
      await qc.cancelQueries({ queryKey: queryKey("identity.staff", "permissions", person.id) });
      qc.setQueryData(queryKey("identity.staff", "permissions", person.id), result.data);
      setDraft(null);
      void qc.invalidateQueries({ queryKey: STAFF_KEY });
      toast.success(text);
    } else if (isConflict(result.error)) {
      save.reset();
      clear.reset();
      await reload();
      setDraft(null);
      toast.warning("Người khác vừa sửa người này", {
        description: "Đã tải bản mới, các ô bạn đang sửa chưa được lưu. Xem lại rồi tích tiếp.",
        duration: 10_000,
      });
    }
    // Lỗi khác ghi ngay trên nút, giữ nguyên bản đang sửa.
  };
  const send = () => {
    const ids = rows.filter((r) => ticked.has(r.id)).map((r) => r.id);
    void save
      .run({ id: person.id, ticked: ids, version: draft?.version ?? version })
      .then((r) => done(r, "Lưu cài đặt thành công"));
  };

  const leaves = useMemo(() => groupLeaves(rows), [rows]);
  const clusters = useMemo(() => clustersOf(rows), [rows]);
  const all = useMemo(() => rows.filter(canTick).map((r) => r.id), [rows]);
  const theirs = useMemo(() => new Set(against.ticked), [against.ticked]);
  // Máy tính bảng: hai cột sau co lại, kẻo cột tích nằm khuất bên phải.
  const template = phone ? "minmax(0,1fr) 4.5rem 4rem" : "minmax(11rem,1fr) minmax(4.5rem,14rem) minmax(5rem,9rem)";
  const total = stateOf(ticked, all);
  const error = save.message ?? clear.message;

  return (
    <>
      {why !== null ? (
        <p className="flex shrink-0 items-center gap-2 border-t bg-muted px-3 py-2 text-foreground-mid">
          <ShieldOff className="size-4 shrink-0" aria-hidden /> {why}
        </p>
      ) : (
        data.own === null && (
          <p className="shrink-0 border-t px-3 py-2 text-destructive">
            Nhân viên này hiện chưa được phân quyền và đang sử dụng các quyền mặc định của nhóm nhân viên
          </p>
        )
      )}
      <FunctionTable
        label="Quyền riêng"
        template={template}
        phone={phone}
        clusters={clusters}
        columns={
          <>
            <ColumnTitle stack="phone">
              <span className="line-clamp-3 min-w-0">{against.name}</span>
              {against.copy && why === null && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-destructive hover:text-destructive max-md:size-11"
                  aria-label={`Chép quyền của ${against.name} sang cột Phân quyền`}
                  disabled={busy}
                  onClick={() => {
                    save.reset();
                    setDraft((d) => ({ ticked: copyFromRole(against.ticked, rows), version: d?.version ?? version }));
                  }}
                >
                  <ArrowRight />
                </Button>
              )}
            </ColumnTitle>
            <ColumnTitle stack="always">
              <div className="h-9 w-full max-md:h-11">
                <TickBox
                  label="Tích hết"
                  checked={total === "on"}
                  mixed={total === "mixed"}
                  disabled={locked}
                  onChange={(on) => {
                    change(all, on);
                  }}
                />
              </div>
              Phân quyền
            </ColumnTitle>
          </>
        }
        renderRow={(row) => {
          const ids = canTick(row) ? row.id : (leaves.get(row.id)?.join("|") ?? "");
          return (
            <Row
              key={row.id}
              row={row}
              template={template}
              ids={ids}
              has={canTick(row) && theirs.has(row.id)}
              state={ids === "" ? "none" : stateOf(ticked, ids.split("|"))}
              disabled={locked}
              onChange={change}
            />
          );
        }}
      />
      {why === null && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t bg-card p-3 max-md:sticky max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] max-md:z-20">
          {error !== null && (
            <p role="alert" className="mr-auto rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg max-md:w-full">
              {error}
            </p>
          )}
          {data.own !== null && (
            <Button
              variant="outline"
              size="lg"
              className="max-md:h-11 max-md:flex-1"
              disabled={busy}
              onClick={() => {
                setAsking("reset");
              }}
            >
              <RotateCcw />
              <span>
                Khởi tạo <span className="max-md:hidden">phân quyền </span>mặc định
              </span>
            </Button>
          )}
          <Button
            size="lg"
            className="min-w-28 max-md:h-11 max-md:flex-1"
            disabled={busy}
            onClick={() => {
              if (needsEmptyConfirm(ticked)) setAsking("empty");
              else send();
            }}
          >
            {save.pending ? <Spinner /> : <Save />} Lưu
          </Button>
        </div>
      )}
      {asking === "empty" && (
        <Popup
          icon={ShieldOff}
          tone="danger"
          title="Người này sẽ không còn quyền nào"
          text={`Bạn chưa tích ô nào. Lưu thì ${person.displayName} không dùng được chức năng nào, kể cả quyền của nhóm.`}
          busy={busy}
          onClose={() => {
            setAsking(null);
          }}
        >
          <PopupFooter
            confirm="Vẫn lưu"
            icon={Save}
            danger
            busy={busy}
            onCancel={() => {
              setAsking(null);
            }}
            onConfirm={send}
          />
        </Popup>
      )}
      {asking === "reset" && (
        <Popup
          icon={RotateCcw}
          tone="warning"
          title="Khởi tạo phân quyền mặc định?"
          text={`${person.displayName} về lại quyền của nhóm ${groupName ?? "(chưa xếp nhóm)"}. Các ô đã tích riêng sẽ mất.`}
          busy={busy}
          onClose={() => {
            setAsking(null);
          }}
        >
          <PopupFooter
            confirm="Đồng ý"
            icon={RotateCcw}
            busy={busy}
            onCancel={() => {
              setAsking(null);
            }}
            onConfirm={() => {
              void clear
                .run({ id: person.id, version: draft?.version ?? version })
                .then((r) => done(r, "Đã đưa về quyền của nhóm"));
            }}
          />
        </Popup>
      )}
      {leave.ask}
    </>
  );
}

const Row = memo(function Row({
  row,
  template,
  ids,
  has,
  state,
  disabled,
  onChange,
}: {
  row: PermissionMatrixRow;
  template: string;
  /** Các dòng ô này tích, nối bằng "|" để so được; "": dòng không có ô. */
  ids: string;
  has: boolean;
  state: Tri | "none";
  disabled: boolean;
  onChange: (ids: readonly string[], on: boolean) => void;
}) {
  const shade = row.level === 1 ? "bg-muted" : "group-hover:bg-muted";
  return (
    <FunctionRow row={row} template={template}>
      <div role="cell" className={cn("grid place-items-center", shade)}>
        {has && <Check aria-label="Có" className="size-4 text-st-green-fg" />}
      </div>
      <div role="cell" className={cn("border-l", shade)}>
        {state !== "none" && (
          <TickBox
            label={`Phân quyền: ${row.name}`}
            checked={state === "on"}
            mixed={state === "mixed"}
            disabled={disabled}
            className="scroll-mt-28 max-md:scroll-mb-40"
            onChange={(on) => {
              onChange(ids.split("|"), on);
            }}
          />
        )}
      </div>
    </FunctionRow>
  );
});
