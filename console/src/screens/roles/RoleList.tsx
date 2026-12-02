// Màn Vai trò — danh sách (kế hoạch M1 Task M1-56, Q35; mockup docs/mockups/m1/vai-tro.html trạng thái A). Vai trò Chủ
// và vai trò đã lưu trữ chỉ "Xem"; còn lại "Sửa".
import type { Role } from "../../api";
import { Link } from "react-router";
import { Button, DataTable, StatusChip, type DataColumn } from "../../ui";
import { RefusalBox } from "../staff/staffData";
import { roleKind, isReadOnly } from "./roleRules";
import { useRoleData } from "./roleData";
import "../staff/staff.css";
import "./roles.css";

// Cột của bảng (mockup trạng thái A).
const COLUMNS: readonly DataColumn<Role>[] = [
  {
    key: "name",
    header: "Vai trò",
    // H14: liên kết căng ra cả dòng (CSS .row-link::after) nên bấm chỗ nào trên dòng cũng mở vai trò.
    cell: (r) => (
      <Link to={`/vai-tro/${r.id}`} className="row-link wrap-any">
        <b>{r.name}</b>
      </Link>
    ),
  },
  { key: "kind", header: "Loại", cell: (r) => roleKind(r) },
  { key: "perms", header: "Số quyền", align: "right", cell: (r) => r.permissions.length },
  { key: "holders", header: "Người đang giữ", align: "right", cell: (r) => r.holderCount },
  {
    key: "status",
    header: "Trạng thái",
    cell: (r) => (
      <StatusChip tone={r.status === "archived" ? "off" : "success"}>
        {r.status === "archived" ? "Đã lưu trữ" : "Đang dùng"}
      </StatusChip>
    ),
  },
  {
    key: "act",
    header: <span className="sr-only">Thao tác</span>,
    cell: (r) => (
      <span className="row-above">
        <Button
          variant="text"
          size="sm"
          to={`/vai-tro/${r.id}`}
          aria-label={`${isReadOnly(r) ? "Xem" : "Sửa"} ${r.name}`}
        >
          {isReadOnly(r) ? "Xem" : "Sửa"}
        </Button>
      </span>
    ),
  },
];

export function RoleList() {
  const { roles } = useRoleData();
  return (
    <>
      <div className="page-h">
        <div>
          <h1>Vai trò</h1>
          <p className="sub">
            Vai trò là một bộ quyền. Năm vai trò mẫu có sẵn; tự tạo thêm từ danh sách quyền. Phạm vi (toàn shop hay một
            kho) chọn khi gán vai trò cho người ở màn Nhân viên.
          </p>
        </div>
        <Button variant="primary" to="/vai-tro/moi">
          Tạo vai trò
        </Button>
      </div>
      {roles.isError && <RefusalBox error={roles.error} message={null} />}
      {!roles.isError && (
        <DataTable
          caption="Vai trò"
          columns={COLUMNS}
          rows={roles.data}
          loading={roles.isPending}
          rowKey={(r) => r.id}
        />
      )}
    </>
  );
}
