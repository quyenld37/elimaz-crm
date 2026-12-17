// Màn Nhân viên và quyền — danh sách (kế hoạch M1 Task 54, PQ07; mockup docs/mockups/m1/nhan-vien.html, trạng thái A,
// B, D, E). Dòng của chính mình không có nút sửa quyền, khóa (API vẫn chặn: cannot_modify_self). Cảnh báo
// admin_needs_shop_scope của Task 315 hiện dưới vai trò bị ảnh hưởng.
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { createStaff, lockStaff, unlockStaff, type Role, type StaffMember } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  ActionMenu,
  Button,
  type DataColumn,
  DataTable,
  Dialog,
  FormDialog,
  Input,
  PageHeader,
  Segmented,
  Stack,
  StatusChip,
  toast,
  Label,
  Tip,
} from "../../ui";
import { RefusalBox, STAFF_KEY, useStaffData } from "./staffData";
import {
  STAFF_TABS,
  grantLabel,
  grantScope,
  roleName,
  shortScopeLabel,
  inStaffTab,
  isStaffTab,
  staffTabCounts,
  warningText,
  type StaffTab,
} from "./staffRules";
import "./staff.css";

export const TEXT_SELF_ROW = "Không tự sửa quyền hay khóa chính mình";
export const TEXT_NO_GRANTS = "Chưa có quyền nào";
export const TEXT_GRANT_WARN = "Có quyền chưa dùng được";

export function StaffList() {
  const { staff, roles, me } = useStaffData();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [locking, setLocking] = useState<StaffMember | null>(null);
  const setLock = useWriteAction((key, b: { id: string; lock: boolean }) => {
    const opts = { path: { id: b.id }, headers: { "Idempotency-Key": key } };
    return b.lock ? unwrap(lockStaff(opts)) : unwrap(unlockStaff(opts));
  });

  // H11: ba thẻ lọc, mở sẵn "Đang hoạt động".
  const [tab, setTab] = useState<StaffTab>("active");

  const runLock = async (m: StaffMember, lock: boolean) => {
    const r = await setLock.run({ id: m.id, lock });
    // H20: lỗi khi khóa (người Chủ cuối cùng, tự khóa mình, mất mạng) ở lại trong hộp Khóa; hộp chỉ đóng khi xong.
    if (r.ok) {
      setLocking(null);
      await qc.invalidateQueries({ queryKey: STAFF_KEY });
      // H13: mở khóa có toast Hoàn tác 10 giây (Hoàn tác = khóa lại).
      if (!lock)
        toast(`Đã mở khóa ${m.displayName}`, {
          action: {
            label: "Hoàn tác",
            onClick: () => {
              void runLock(m, true);
            },
          },
        });
    }
  };

  const all = staff.data ?? [];
  const counts = staffTabCounts(all);
  const shown = all.filter((m) => inStaffTab(m, tab));

  const roleList = roles.data ?? [];
  const columns = staffColumns({
    roles: roleList,
    selfId: me.data?.userId,
    busy: setLock.pending,
    onLock: (m) => {
      setLock.reset();
      setLocking(m);
    },
    onUnlock: (m) => void runLock(m, false),
  });
  return (
    <Stack gap="lg">
      <PageHeader
        title="Nhân viên và quyền"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Nhân viên" }]}
        meta="Mỗi vai trò gắn một phạm vi: toàn shop hoặc một kho. Không ai tự sửa quyền của mình."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setAdding(true);
            }}
          >
            Thêm nhân viên
          </Button>
        }
      />

      {setLock.error !== null && locking === null && <RefusalBox error={setLock.error} message={setLock.message} />}

      {staff.isError && <RefusalBox error={staff.error} message={null} />}
      {!staff.isError && (
        <Stack gap="md">
          {staff.data !== undefined && (
            <div>
              <Segmented
                label="Lọc nhân viên theo trạng thái"
                value={tab}
                onChange={(v) => {
                  if (isStaffTab(v)) setTab(v);
                }}
                options={STAFF_TABS.map((t) => ({ value: t.value, label: `${t.label} (${String(counts[t.value])})` }))}
              />
            </div>
          )}
          <DataTable
            caption="Nhân viên"
            columns={columns}
            rows={staff.data === undefined ? undefined : shown}
            empty={{ title: tab === "locked" ? "Chưa có ai bị khóa" : "Không có nhân viên nào" }}
            loading={staff.isPending}
            rowKey={(m) => m.id}
          />
        </Stack>
      )}

      {adding && (
        <AddStaffDialog
          onDone={() => {
            setAdding(false);
          }}
        />
      )}
      <Dialog
        busy={setLock.pending}
        open={locking !== null}
        title={`Khóa ${locking?.displayName ?? ""}?`}
        onClose={() => {
          setLocking(null);
        }}
        footer={
          <>
            <Button
              onClick={() => {
                setLocking(null);
              }}
            >
              Quay lại
            </Button>
            <Button
              variant="danger"
              disabled={setLock.pending}
              onClick={() => {
                if (locking !== null) void runLock(locking, true);
              }}
            >
              Khóa
            </Button>
          </>
        }
      >
        <p>
          {locking?.displayName} không dùng được CRM từ thao tác kế tiếp. Vai trò giữ nguyên; mở khóa là dùng lại được.
        </p>
        {setLock.error !== null && <RefusalBox error={setLock.error} message={setLock.message} />}
      </Dialog>
    </Stack>
  );
}

interface ColumnsArgs {
  roles: readonly Role[];
  selfId: string | undefined;
  busy: boolean;
  onLock: (m: StaffMember) => void;
  onUnlock: (m: StaffMember) => void;
}

function staffColumns({ roles, selfId, busy, onLock, onUnlock }: ColumnsArgs): readonly DataColumn<StaffMember>[] {
  return [
    {
      key: "who",
      header: "Nhân viên",
      phone: "title",
      cell: (m) => (
        <span className="who">
          <span className="who-name">
            <b className="wrap-any">{m.displayName}</b>
            {m.id === selfId && <StatusChip tone="current">Bạn</StatusChip>}
          </span>
          <span className="small muted wrap-any">{m.email}</span>
        </span>
      ),
    },
    {
      key: "grants",
      header: "Vai trò · phạm vi",
      phone: "meta",
      cell: (m) => <GrantChips m={m} roles={roles} />,
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (m) =>
        m.status === "locked" ? (
          <StatusChip tone="off">Đã khóa</StatusChip>
        ) : (
          <StatusChip tone="current">Đang hoạt động</StatusChip>
        ),
    },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      phone: "value",
      cell: (m) => {
        // Câu "không tự sửa" đã ở dòng mô tả đầu trang; dòng của chính mình chỉ giữ cho trình đọc màn hình.
        if (m.id === selfId) return <span className="sr-only">{TEXT_SELF_ROW}</span>;
        const noGrants = m.grants.length === 0;
        return (
          <div className="row">
            <Button variant={noGrants ? "secondary" : "text"} size="sm" to={`/nhan-vien/${m.id}/quyen`}>
              {noGrants ? "Gán vai trò" : "Sửa quyền"}
            </Button>
            {m.status === "locked" ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  onUnlock(m);
                }}
              >
                Mở khóa
              </Button>
            ) : (
              <ActionMenu
                label={`Thêm thao tác cho ${m.displayName}`}
                disabled={busy}
                items={[
                  {
                    label: "Khóa…",
                    danger: true,
                    onSelect: () => {
                      onLock(m);
                    },
                  },
                ]}
              />
            )}
          </div>
        );
      },
    },
  ];
}

/** Số vai trò hiện trên dòng; còn lại gộp "+n" (đủ ở màn Sửa quyền). */
export const GRANTS_SHOWN = 2;

/** Mỗi vai trò một chip chỉ có tên vai trò; phạm vi (toàn shop / kho) ở dòng phụ nhạt ngay dưới. Tối đa GRANTS_SHOWN
 * vai trò rồi "+n"; cảnh báo gộp một chip vàng, câu đủ ở màn Sửa quyền. Chưa có tên kho nên kho hiện "Kho" + mã rút gọn. */
function GrantChips({ m, roles }: { m: StaffMember; roles: readonly Role[] }) {
  if (m.grants.length === 0) return <StatusChip tone="attention">{TEXT_NO_GRANTS}</StatusChip>;
  const seen = new Set<string>();
  const items = m.grants.flatMap((g) => {
    const full = grantLabel(g, roles);
    if (seen.has(full)) return [];
    seen.add(full);
    return [{ full, role: roleName(g.roleKey, roles), scope: shortScopeLabel(grantScope(g)) }];
  });
  const shown = items.slice(0, GRANTS_SHOWN);
  const more = items.length - shown.length;
  const warns = (m.warnings ?? []).map((w) => warningText(w, roles));
  return (
    <span className="grants">
      {shown.map((it) => (
        <Tip text={it.full}>
          <span key={it.full} className="st-grant-item">
            <span className="st-grant">
              <span>{it.role}</span>
            </span>
            <span className="small muted">{it.scope}</span>
          </span>
        </Tip>
      ))}
      {more > 0 && (
        <Tip
          text={items
            .slice(GRANTS_SHOWN)
            .map((i) => i.full)
            .join("\n")}
        >
          <span className="st-grant st-more">+{more}</span>
        </Tip>
      )}
      {warns.length > 0 && (
        <Tip text={[...new Set(warns)].join("\n")}>
          <span>
            <StatusChip tone="attention">{TEXT_GRANT_WARN}</StatusChip>
          </span>
        </Tip>
      )}
    </span>
  );
}

function AddStaffDialog({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const emailId = useId();
  const nameId = useId();
  const emailErrId = useId();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const create = useWriteAction((key, body: { email: string; displayName: string }) =>
    unwrap(createStaff({ body, headers: { "Idempotency-Key": key } })),
  );
  const emailTaken = create.error instanceof ApiError && create.error.code === "email_taken";

  const submit = async () => {
    const r = await create.run({ email: email.trim(), displayName: name.trim() });
    if (!r.ok) return;
    await qc.invalidateQueries({ queryKey: STAFF_KEY });
    onDone();
  };

  return (
    <FormDialog
      open
      title="Thêm nhân viên"
      onClose={onDone}
      onSubmit={() => void submit()}
      submitLabel="Thêm"
      submitDisabledReason={email.trim() === "" || name.trim() === "" ? "Nhập email và tên hiển thị" : undefined}
      busy={create.pending}
      dirty={email !== "" || name !== ""}
    >
      <div className="stack">
        <div className="field">
          <Label htmlFor={emailId}>Email đăng nhập *</Label>
          <Input
            id={emailId}
            className={emailTaken ? "input is-err" : "input"}
            type="email"
            maxLength={254}
            autoComplete="off"
            value={email}
            aria-invalid={emailTaken}
            aria-describedby={emailTaken ? emailErrId : undefined}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
          {emailTaken && (
            <span id={emailErrId} className="field-err">
              {errorMessage(create.error)}.
            </span>
          )}
          <span className="hint">Đúng email người đó dùng để đăng nhập CRM (có bước hai).</span>
        </div>
        <div className="field">
          <Label htmlFor={nameId}>Tên hiển thị *</Label>
          <Input
            id={nameId}
            className="input"
            maxLength={200}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </div>
        {create.error !== null && !emailTaken && <RefusalBox error={create.error} message={create.message} />}
        <p className="small muted">Thêm xong thì gán vai trò; trước đó người này chưa dùng được màn nào.</p>
      </div>
    </FormDialog>
  );
}
