// Màn Vai trò — xem, tạo, sửa, lưu trữ một vai trò (kế hoạch M1 Task M1-56, Q35; mockup docs/mockups/m1/vai-tro.html
// trạng thái B, C, D). Quyền người sửa không có hiện mờ kèm lý do (thêm hay gỡ một quyền cần có quyền đó trên toàn shop);
// máy chủ vẫn là nơi quyết (grant_exceeds_actor, owner_role_locked, role_in_use…).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { archiveRole, createRole, listStaff, updateRole, type Grant, type PermissionInfo, type Role } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import {
  ActionBar,
  Button,
  Dialog,
  Input,
  NotFoundState,
  Notice,
  PageHeader,
  Stack,
  StatusChip,
  Card,
  Label,
} from "../../ui";
import { RefusalBox, STAFF_KEY } from "../staff/staffData";
import { PermPicker } from "./PermPicker";
import { ROLES_KEY, useRoleData } from "./roleData";
import { OWNER_KEY, blockedChanges, isReadOnly, roleKind, toSubmit } from "./roleRules";
import "../staff/staff.css";
import "./roles.css";

export { TEXT_CANNOT_CHANGE } from "./PermPicker";
export const NEW_ROLE_ID = "moi";
export const TEXT_ROLE_CONFLICT = "Vai trò vừa được người khác sửa, tải lại";
export const TEXT_OWNER_INFO =
  "Vai trò Chủ luôn có mọi quyền, kể cả quyền mới thêm sau này. Không sửa, không lưu trữ được.";
export const TEXT_ARCHIVED_INFO = "Vai trò đã lưu trữ: không gán được cho ai, không sửa được.";

const crumbs = (label: string) => [
  { label: "Cài đặt", to: "/settings" },
  { label: "Vai trò", to: "/vai-tro" },
  { label },
];

export function RoleEdit() {
  const { id = "" } = useParams();
  const { roles, permissions, me } = useRoleData();
  if (roles.isPending || permissions.isPending || me.isPending) return <p className="muted">Đang tải…</p>;
  if (roles.isError || permissions.isError || me.isError) {
    return <RefusalBox error={roles.error ?? permissions.error ?? me.error} message={null} />;
  }
  if (id === NEW_ROLE_ID) {
    return <RoleEditor key="new" role={null} catalog={permissions.data} actor={me.data.grants} />;
  }
  const role = roles.data.find((r) => r.id === id);
  if (role === undefined) {
    return (
      <Stack gap="lg">
        <PageHeader title="Vai trò" crumbs={crumbs("Không tìm thấy")} />
        <NotFoundState title="Không tìm thấy vai trò này." back={{ label: "Về Vai trò", to: "/vai-tro" }} />
      </Stack>
    );
  }
  if (isReadOnly(role)) return <RoleView role={role} catalog={permissions.data} />;
  return (
    <RoleEditor
      key={role.id}
      role={role}
      catalog={permissions.data}
      actor={me.data.grants}
      reload={async () => (await roles.refetch()).data?.find((r) => r.id === role.id)}
    />
  );
}

/** Trạng thái B: chỉ xem (vai trò Chủ, vai trò đã lưu trữ). */
function RoleView({ role, catalog }: { role: Role; catalog: readonly PermissionInfo[] }) {
  const owner = role.key === OWNER_KEY;
  const has = new Set(role.permissions);
  return (
    <Stack gap="lg">
      <PageHeader title={role.name} crumbs={crumbs(role.name)} status={<StatusChip tone="off">Chỉ xem</StatusChip>} />
      <Notice tone="info">{owner ? TEXT_OWNER_INFO : TEXT_ARCHIVED_INFO}</Notice>
      <Card as="section" aria-label="Quyền của vai trò">
        <PermPicker catalog={catalog} selected={has} actor={[]} editable={false} />
      </Card>
    </Stack>
  );
}

interface EditorProps {
  role: Role | null;
  catalog: readonly PermissionInfo[];
  actor: readonly Grant[];
  reload?: () => Promise<Role | undefined>;
}

/** Trạng thái C (sửa, tạo) và D (lưu trữ, câu báo). */
function RoleEditor({ role, catalog, actor, reload }: EditorProps) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const nameId = useId();
  const [base, setBase] = useState<Role | null>(role);
  const [name, setName] = useState(role?.name ?? "");
  const [selected, setSelected] = useState<Set<string>>(() => new Set(role?.permissions ?? []));
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [blockedArchive, setBlockedArchive] = useState(false);
  const canSeeStaff = hasPermission(actor, "identity.users.manage");
  const staff = useQuery({
    queryKey: STAFF_KEY,
    queryFn: () => unwrap(listStaff()),
    enabled: blockedArchive && canSeeStaff,
  });

  const save = useWriteAction((key, b: { id: string | null; version: number; name: string; permissions: string[] }) =>
    b.id === null
      ? unwrap(createRole({ body: { name: b.name, permissions: b.permissions }, headers: { "Idempotency-Key": key } }))
      : unwrap(
          updateRole({
            path: { id: b.id },
            body: { version: b.version, name: b.name, permissions: b.permissions },
            headers: { "Idempotency-Key": key },
          }),
        ),
  );
  const archive = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(archiveRole({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );

  const blocked = blockedChanges(base?.permissions ?? [], selected, catalog, actor);
  const done = async () => {
    await qc.invalidateQueries({ queryKey: ROLES_KEY });
    void navigate("/vai-tro");
  };
  const doSave = async () => {
    archive.reset();
    const r = await save.run({
      id: base?.id ?? null,
      version: base?.version ?? 0,
      name: name.trim(),
      permissions: toSubmit(selected, catalog),
    });
    if (r.ok) await done();
  };
  const doReload = async () => {
    const fresh = await reload?.();
    save.reset();
    archive.reset();
    if (fresh === undefined) return;
    setBase(fresh);
    setName(fresh.name);
    setSelected(new Set(fresh.permissions));
  };
  const startArchive = async () => {
    save.reset();
    archive.reset();
    const fresh = await reload?.();
    if (fresh !== undefined && fresh.version !== base?.version) {
      setBase(fresh);
      setName(fresh.name);
      setSelected(new Set(fresh.permissions));
    }
    if ((fresh ?? base)?.holderCount !== 0) {
      setBlockedArchive(true);
      return;
    }
    setBlockedArchive(false);
    setConfirmArchive(true);
  };
  const doArchive = async () => {
    if (base === null) return;
    const r = await archive.run({ id: base.id, version: base.version });
    setConfirmArchive(false);
    if (r.ok) {
      await done();
      return;
    }
    if (r.error instanceof ApiError && r.error.code === "role_in_use") {
      archive.reset();
      setBlockedArchive(true);
      await reload?.();
    }
  };

  const title = base === null ? "Tạo vai trò" : "Sửa vai trò";
  const holders =
    base === null || staff.data === undefined
      ? []
      : staff.data.filter((m) => m.status === "active" && m.grants.some((g) => g.roleKey === base.key));
  const writeError = save.error ?? archive.error;
  return (
    <Stack gap="lg">
      <PageHeader
        title={title}
        crumbs={crumbs(base === null ? "Tạo vai trò" : base.name)}
        meta={base === null ? undefined : `${roleKind(base)} · ${String(base.holderCount)} người đang giữ`}
      />
      <Card as="section" aria-label={title}>
        <Stack gap="md">
          <div className="field">
            <Label htmlFor={nameId}>Tên vai trò *</Label>
            <Input
              id={nameId}
              className="input"
              required
              maxLength={100}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </div>
          <Stack gap="sm">
            <div className="row-between">
              <b>Quyền ({toSubmit(selected, catalog).length} đã chọn)</b>
              <span className="small muted">Thêm hay gỡ một quyền thì bạn phải có quyền đó trên toàn shop.</span>
            </div>
            <PermPicker catalog={catalog} selected={selected} actor={actor} editable onChange={setSelected} />
          </Stack>

          {writeError !== null && (
            <RefusalBox
              error={writeError}
              message={save.error !== null ? save.message : archive.message}
              conflictTitle={TEXT_ROLE_CONFLICT}
              onReload={reload === undefined ? undefined : () => void doReload()}
            />
          )}
          {writeError === null && blocked.length > 0 && (
            <p className="small err-text">
              Bạn không thể cấp quyền mà chính bạn không có: {blocked.map((p) => p.label).join(", ")}.
            </p>
          )}
          <ActionBar>
            {base !== null && (
              <Button
                variant="danger-line"
                disabled={archive.pending || save.pending}
                onClick={() => void startArchive()}
              >
                Lưu trữ vai trò
              </Button>
            )}
            <Button to="/vai-tro">Hủy</Button>
            <Button variant="primary" disabled={save.pending || name.trim() === ""} onClick={() => void doSave()}>
              Lưu
            </Button>
          </ActionBar>
        </Stack>
      </Card>
      <Dialog
        open={blockedArchive && base !== null}
        title="Không lưu trữ được vai trò này"
        tone="warn"
        onClose={() => {
          setBlockedArchive(false);
        }}
        footer={
          <>
            <Button
              onClick={() => {
                setBlockedArchive(false);
              }}
            >
              Đóng
            </Button>
            {canSeeStaff && (
              <Button variant="primary" to="/nhan-vien">
                Mở Nhân viên
              </Button>
            )}
          </>
        }
      >
        <p>
          {`Còn ${String(base?.holderCount ?? 0)} người đang giữ vai trò "${base?.name ?? ""}".`}
          {holders.length > 0 && ` ${holders.map((m) => m.displayName).join(", ")}.`} Gỡ vai trò này khỏi họ ở màn Nhân
          viên trước.
        </p>
      </Dialog>
      <Dialog
        busy={archive.pending}
        open={confirmArchive && base !== null}
        title={`Lưu trữ vai trò "${base?.name ?? ""}"?`}
        onClose={() => {
          setConfirmArchive(false);
        }}
        footer={
          <>
            <Button
              onClick={() => {
                setConfirmArchive(false);
              }}
            >
              Quay lại
            </Button>
            <Button variant="primary" disabled={archive.pending} onClick={() => void doArchive()}>
              Lưu trữ
            </Button>
          </>
        }
      >
        <p>Vai trò không còn trong danh sách gán ở màn Nhân viên. Không ai đang giữ vai trò này.</p>
      </Dialog>
    </Stack>
  );
}
