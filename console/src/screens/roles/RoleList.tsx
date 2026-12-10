// Màn Vai trò — danh sách (kế hoạch M1 Task M1-56, Q35; mockup docs/mockups/m1/vai-tro.html trạng thái A). Vai trò Chủ
// và vai trò đã lưu trữ chỉ "Xem"; còn lại "Sửa".
import type { Role } from "../../api";
import { Link } from "react-router";
import { Button, DataTable, PageHeader, Stack, StatusChip, type DataColumn } from "../../ui";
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
    phone: "title",
    grow: true,
    // H14: liên kết căng ra cả dòng (CSS .row-link::after) nên bấm chỗ nào trên dòng cũng mở vai trò.
    cell: (r) => (
      <Link to={`/vai-tro/${r.id}`} className="row-link wrap-any">
        <b>{r.name}</b>
      </Link>
    ),
  },
  {
    key: "kind",
    header: "Loại",
    phone: "meta",
    kind: "date",
    // Điện thoại: số quyền và người giữ gộp vào dòng phụ (hai cột số ẩn), không thành hai dòng "nhãn · số".
    cell: (r) => (
      <span className="wrap-any">
        {roleKind(r)}
        <span className="ro-ph">{` · ${String(r.permissions.length)} quyền · ${String(r.holderCount)} người giữ`}</span>
      </span>
    ),
  },
  { key: "perms", header: "Số quyền", kind: "number", phone: "hide", cell: (r) => r.permissions.length },
  { key: "holders", header: "Người đang giữ", kind: "number", phone: "hide", cell: (r) => r.holderCount },
  {
    key: "status",
    header: "Trạng thái",
    phone: "badge",
    // Cột vừa chip, không chia phần bề ngang của cột chữ (kind "date": một dòng, không cắt) để cột tên rộng ra.
    kind: "date",
    // "Đang dùng" là bình thường: tông đang chạy, không xanh (xanh là "xong").
    cell: (r) => (
      <StatusChip tone={r.status === "archived" ? "off" : "current"}>
        {r.status === "archived" ? "Đã lưu trữ" : "Đang dùng"}
      </StatusChip>
    ),
  },
  {
    key: "act",
    header: <span className="sr-only">Thao tác</span>,
    phone: "hide",
    kind: "date",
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
    <Stack gap="lg">
      <PageHeader
        title="Vai trò"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Vai trò" }]}
        meta="Mỗi vai trò là một bộ quyền. Phạm vi (toàn shop hay một kho) chọn khi gán cho người ở màn Nhân viên."
        actions={
          <Button variant="primary" to="/vai-tro/moi">
            Tạo vai trò
          </Button>
        }
      />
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
    </Stack>
  );
}
