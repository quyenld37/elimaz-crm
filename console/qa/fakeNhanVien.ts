// Nhân viên giả của tab Nhân viên (hồ sơ "thuong" của dev:gia): 26 người, tên bịa. Luật ghi theo máy chủ sẽ làm
// (docs/plan/ky-thuat/phan-quyen-may-chu.md, PQ-3, PQ-7, PQ-8): trùng tên đăng nhập 409, lệch version 409, không sửa
// chính mình và tài khoản chủ, đổi nhóm thì mất quyền riêng.
import type { NewStaff, StaffAccess, StaffRow } from "../src/screens/staff/pendingApi.ts";
import { donGia } from "./fakeDon.ts";
import type { Account } from "./taiKhoanGia.ts";

/** userId của /me giả. */
const ME = "0195f3b2-0000-7000-8000-000000000001";
const idOf = (n: number) => `0195f3b2-0040-7000-8000-${n.toString(16).padStart(12, "0")}`;

const ROLES = [
  ["data_entry", "Nhập liệu"],
  ["controller", "Kiểm soát viên"],
  ["reconciler", "Đối soát viên"],
  ["accounting", "Kế toán"],
  ["store_manager", "Cửa hàng trưởng"],
  ["cashier", "Nhân viên thu ngân"],
  ["cs_lead", "Trưởng nhóm CSKH"],
  ["cs", "Chăm sóc khách hàng"],
  ["purchaser", "Nhân viên thu mua"],
  ["sales", "Nhân viên bán hàng"],
  ["stock_keeper", "Thủ kho"],
  ["stock_staff", "Nhân viên kho"],
  ["director", "Giám đốc"],
  ["vendor", "Nhà cung cấp"],
  ["shipper", "Nhân viên vận chuyển"],
] as const;

const warehouseIds = (): string[] => {
  const body = donGia("GET", new URL("http://gia/api/v1/inventory/warehouses"), {})?.body;
  return (body as { id: string }[]).map((w) => w.id);
};

/** [tên, tên đăng nhập, nhóm, kho (số thứ tự; null: mọi kho), ghi chú] */
type Seed = [string, string, string | null, number[] | null, ("own" | "locked" | "both")?];
const SEEDS: readonly Seed[] = [
  ["Chủ Shop Mẫu", "chushop", "owner", null],
  ["Trần Thị Thử Kho", "kho.thu", "stock_keeper", [0]],
  ["Lê Ngọc Mẫu", "ban.mau", "sales", [0], "own"],
  ["Công Tằng Tôn Nữ Huyền Trân Thử Tên Rất Dài Ngọc Anh", "nhan.vien.ten.dang.nhap.rat.dai.de.thu", "sales", [0, 1]],
  ["Phạm Văn Giả", "cu.pham", null, null],
  ["Hoàng Thị Bịa", "cskh.bia", "cs", null],
  ["Vũ Minh Nháp", "truong.cskh", "cs_lead", null, "own"],
  ["Đặng Thu Ví Dụ", "ke.toan", "accounting", null],
  ["Bùi Phương Thử", "cht.thu", "store_manager", [0]],
  ["Đỗ Ngọc Giả Lập", "kho.gia", "stock_staff", [1]],
  ["Ngô Thị Mô Phỏng", "ban.phong", "sales", [0]],
  ["Dương Minh Mẫu", "giam.doc", "director", null],
  ["Lý Thu Nháp", "doi.soat", "reconciler", null],
  ["Nguyễn Văn Ảo", "thu.ngan", "cashier", [0], "locked"],
  ["Trần Ngọc Thử", "thu.mua", "purchaser", null],
  ["Lê Thị Đặt Tên", "kiem.soat", "controller", null],
  ["Phạm Thu Giả", "nhap.lieu", "data_entry", null],
  ["Hoàng Văn Ship", "giao.hang", "shipper", [0]],
  ["Vũ Thị Cung Cấp", "ncc.mau", "vendor", null],
  ["Đặng Minh Bịa", "ban.bia", "sales", [1], "locked"],
  ["Bùi Thị Chưa Xếp", "cu.bui", null, [0]],
  ["Đỗ Văn Ví Dụ", "kho.vidu", "stock_staff", [0]],
  ["Ngô Phương Mẫu", "cskh.mau", "cs", null],
  ["Dương Thị Thử", "ban.duong", "sales", [0, 1], "both"],
  ["Lý Ngọc Giả", "cu.ly", null, null],
  ["Nguyễn Thu Phỏng", "ban.thu2", "sales", [0]],
];

let rows: StaffRow[] | undefined;
function staff(): StaffRow[] {
  const kho = warehouseIds();
  rows ??= SEEDS.map(([displayName, username, roleKey, places, note], i) => ({
    id: i === 0 ? ME : idOf(i),
    displayName,
    username,
    roleKey,
    warehouseIds: places === null ? null : places.flatMap((n) => kho[n] ?? []),
    hasOwnPermissions: note === "own" || note === "both",
    isOwner: i === 0,
    status: note === "locked" || note === "both" ? "locked" : "active",
    version: 1,
  }));
  return rows;
}

interface Answer {
  status: number;
  body: unknown;
}
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-nv-1" } });

const assignable = (key: unknown) => ROLES.some(([k]) => k === key);
const badWarehouses = (ids: string[] | null) =>
  ids !== null && (ids.length === 0 || ids.some((w) => !warehouseIds().includes(w)));
const weak = (password: string, username: string) => {
  const p = password.toLowerCase();
  return Array.from(password).length < 12 || Array.from(password).length > 128 || p.includes(username.toLowerCase())
    ? true
    : ["123456789012", "password1234", "matkhau12345"].includes(p);
};

function create(b: NewStaff): Answer {
  const username = b.username.toLowerCase();
  if (!/^[a-z0-9._-]{3,50}$/u.test(username) || b.displayName.trim() === "") return fail(422, "invalid_input");
  if (!assignable(b.roleKey) || badWarehouses(b.warehouseIds)) return fail(422, "invalid_input");
  if (staff().some((s) => s.username === username)) return fail(409, "username_taken");
  if (weak(b.password, username)) return fail(422, "password_policy");
  const row: StaffRow = {
    id: idOf(staff().length + 100),
    displayName: b.displayName,
    username,
    roleKey: b.roleKey,
    warehouseIds: b.warehouseIds,
    hasOwnPermissions: false,
    isOwner: false,
    status: "active",
    version: 1,
  };
  staff().push(row);
  return ok(row, 201);
}

function change(id: string, action: string, body: Record<string, unknown>): Answer {
  const row = staff().find((s) => s.id === id);
  if (row === undefined) return fail(404, "not_found");
  if (row.id === ME) return fail(403, "cannot_modify_self");
  if (row.isOwner) return action === "lock" ? fail(409, "last_owner") : fail(403, "owner_role_locked");
  if (action === "lock" || action === "unlock") {
    row.status = action === "lock" ? "locked" : "active";
    row.version += 1;
    return ok(row);
  }
  if (action === "password") {
    if (weak(String(body.password), row.username)) return fail(422, "password_policy");
    return ok(row);
  }
  const next = body as unknown as StaffAccess;
  if (next.version !== row.version) return fail(409, "version_conflict");
  if (!assignable(next.roleKey) || badWarehouses(next.warehouseIds)) return fail(422, "invalid_input");
  if (next.roleKey !== row.roleKey) row.hasOwnPermissions = false;
  row.roleKey = next.roleKey;
  row.warehouseIds = next.warehouseIds;
  row.version += 1;
  return ok(row);
}

const SEEN = new Map<string, Answer>();

/** Trả lời giả cho tab Nhân viên; undefined: đường khác. */
export function nhanVienGia(
  method: string,
  url: URL,
  body: Record<string, unknown>,
  idem: string | undefined,
  account: Account,
): Answer | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (method === "GET" && path === "/identity/roles") {
    return ok(
      [["owner", "Chủ shop"] as const, ...ROLES].map(([key, name], i) => ({
        id: idOf(1000 + i),
        key,
        name,
        status: "active",
        customized: false,
        version: 1,
        holderCount: staff().filter((s) => s.roleKey === key && s.status === "active").length,
        permissions: [],
      })),
    );
  }
  const list = method === "GET" && path === "/identity/staff";
  const add = method === "POST" && path === "/identity/users";
  const one =
    method === "GET"
      ? null
      : (/^\/identity\/users\/([^/]+)\/(lock|unlock)$/u.exec(path) ??
        /^\/identity\/staff\/([^/]+)\/(access|password)$/u.exec(path));
  if (!list && !add && one === null) return undefined;
  // Trong bốn tài khoản giả chỉ chủ shop quản lý nhân viên.
  if (account !== "chu") return fail(403, "forbidden");
  if (list) return ok(structuredClone(staff()));
  const key = `${method} ${path} ${idem ?? ""}`;
  const seen = SEEN.get(key);
  if (seen !== undefined) return seen;
  const answer = one === null ? create(body as unknown as NewStaff) : change(one[1] ?? "", one[2] ?? "", body);
  if (idem !== undefined) SEEN.set(key, structuredClone(answer));
  return answer;
}
