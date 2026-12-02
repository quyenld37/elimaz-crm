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
  DataTable,
  Dialog,
  FormDialog,
  Segmented,
  StatusChip,
  toast,
  type DataColumn,
} from "../../ui";
import { RefusalBox, STAFF_KEY, useStaffData } from "./staffData";
import {
  STAFF_TABS,
  grantLabel,
  inStaffTab,
  isStaffTab,
  staffTabCounts,
  warningText,
  type StaffTab,
} from "./staffRules";
import "./staff.css";

export const TEXT_SELF_ROW = "Không tự sửa quyền hay khóa chính mình";
export const TEXT_NO_GRANTS = "Chưa có quyền nào";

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
    <>
      <div className="page-h">
        <div>
          <h1>Nhân viên và quyền</h1>
          <p className="sub">
            Mỗi người có một hay nhiều vai trò, mỗi vai trò gắn một phạm vi (toàn shop hoặc một kho). Không ai sửa được
            quyền của chính mình.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setAdding(true);
          }}
        >
          Thêm nhân viên
        </Button>
      </div>

      {setLock.error !== null && locking === null && (
        <div className="stack" style={{ marginBottom: 16 }}>
          <RefusalBox error={setLock.error} message={setLock.message} />
        </div>
      )}

      {staff.isError && <RefusalBox error={staff.error} message={null} />}
      {!staff.isError && staff.data !== undefined && (
        <div style={{ marginBottom: 12 }}>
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
      {!staff.isError && (
        <DataTable
          caption="Nhân viên"
          columns={columns}
          rows={staff.data === undefined ? undefined : shown}
          empty={{ title: tab === "locked" ? "Chưa có ai bị khóa" : "Không có nhân viên nào" }}
          loading={staff.isPending}
          rowKey={(m) => m.id}
        />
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
    </>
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
      cell: (m) => (
        <span className="who">
          <b>{m.displayName}</b>
          {m.id === selfId && (
            <>
              {" "}
              <StatusChip tone="current">Bạn</StatusChip>
            </>
          )}
          <br />
          <span className="small muted wrap-any">{m.email}</span>
        </span>
      ),
    },
    {
      key: "grants",
      header: "Vai trò · phạm vi",
      cell: (m) => (
        <span className="grant-cell">
          {m.grants.length === 0 ? (
            <StatusChip tone="danger">{TEXT_NO_GRANTS}</StatusChip>
          ) : (
            <span className="grants">
              {m.grants.map((g) => (
                <span key={`${g.roleKey}|${g.scopeType}|${g.scopeId}`} className="tag wrap-any">
                  {grantLabel(g, roles)}
                </span>
              ))}
            </span>
          )}
          {(m.warnings ?? []).map((w) => (
            <span key={`${w.code}|${w.roleKey ?? ""}|${w.scopeType}|${w.scopeId}`} className="small err-text wrap-any">
              {warningText(w, roles)}
            </span>
          ))}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (m) =>
        m.status === "locked" ? (
          <StatusChip tone="off">Đã khóa</StatusChip>
        ) : (
          <StatusChip tone="success">Đang hoạt động</StatusChip>
        ),
    },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      cell: (m) => {
        if (m.id === selfId) return <span className="small muted">{TEXT_SELF_ROW}</span>;
        const noGrants = m.grants.length === 0;
        return (
          <div className="row">
            <Button variant={noGrants ? "primary" : "text"} size="sm" to={`/nhan-vien/${m.id}/quyen`}>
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
          <label htmlFor={emailId}>Email đăng nhập *</label>
          <input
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
          <label htmlFor={nameId}>Tên hiển thị *</label>
          <input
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
