// Hộp "Giao việc cho người khác" (mockup docs/mockups/m3/van-hanh.html trạng thái B). Danh sách nhân viên đọc bằng
// listStaff và listRoles (đòi identity.users.manage nên nút chỉ hiện cho người có quyền đó, QĐ-135-a); chỉ hiện nhân
// viên đang hoạt động có vai trò mang quyền gọi lại khách. Gửi `version` của việc đang xem. Dựng bằng FormDialog (Task 571).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { assignCallbackTask, type CallbackTask } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../shared";
import { FormDialog, Notice, Select } from "../../ui";
import { useStaffData } from "../staff/staffData";
import { headers, reloadOps } from "./opsData";

export const CALLBACK_PERMISSION = "fulfillment.callbacks.work";

export function AssignDialog({ task, onClose }: { task: CallbackTask; onClose: () => void }) {
  const qc = useQueryClient();
  const { staff, roles } = useStaffData();
  const [to, setTo] = useState("");
  const write = useWriteAction((key, assigneeId: string) =>
    unwrap(
      assignCallbackTask({ path: { id: task.id }, body: { assigneeId, version: task.version }, headers: headers(key) }),
    ),
  );
  const allowed = new Set(
    (roles.data ?? [])
      .filter((r) => r.status === "active" && r.permissions.includes(CALLBACK_PERMISSION))
      .map((r) => r.key),
  );
  const people = (staff.data ?? []).filter(
    (s) => s.status === "active" && s.grants.some((g) => allowed.has(g.roleKey)),
  );
  const loading = staff.isPending || roles.isPending;
  const failed = staff.isError || roles.isError;
  const submit = async () => {
    const r = await write.run(to);
    reloadOps(qc);
    if (r.ok) onClose();
  };
  return (
    <FormDialog
      open
      onClose={onClose}
      title="Giao việc cho người khác"
      submitLabel="Giao"
      submitDisabledReason={
        loading
          ? "Đang tải nhân viên"
          : failed
            ? "Chưa tải được nhân viên"
            : to === ""
              ? "Chọn người nhận việc"
              : undefined
      }
      busy={write.pending}
      onSubmit={() => void submit()}
    >
      {loading && <p className="small muted">Đang tải nhân viên…</p>}
      {!loading && failed && <Notice tone="err">Chưa tải được danh sách nhân viên.</Notice>}
      {!loading && !failed && (
        <Select
          label="Người nhận việc"
          required
          placeholder="Chọn nhân viên"
          value={to}
          onChange={setTo}
          options={people.map((s) => ({ value: s.id, label: s.displayName }))}
        />
      )}
      <p className="small muted">Chỉ hiện nhân viên có quyền gọi lại khách.</p>
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
    </FormDialog>
  );
}
