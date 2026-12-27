// Nhân viên giả của tab Nhân viên (hồ sơ "thuong" của dev:gia): 26 người, tên bịa. Danh sách, nhóm và kho, khóa, quyền
// riêng trả đúng dạng và mã lỗi của máy chủ; tạo tài khoản, đặt lại mật khẩu theo plan PQ-8 (máy chủ chưa có).
import type { SetStaffAccessRequest, StaffBasic, StaffMember, StaffPermissions } from "../src/api/index.ts";
import type { NewStaff } from "../src/screens/staff/staffFormRules.ts";
import { donGia, type Viewer } from "./fakeDon.ts";
import { orderViewOf, viewLimits } from "./fakeXemDuLieu.ts";
import { SEED_ROWS } from "./matrixData.ts";
import { ACCOUNT_STAFF, groups, groupOf, ownTicks, permissionsOf, staffIdOf as idOf } from "./quyenGia.ts";
import { accountPerms, type Account } from "./taiKhoanGia.ts";

const warehouseIds = (): string[] => {
  const body = donGia("GET", new URL("http://gia/api/v1/inventory/warehouses"), {})?.body;
  return (body as { id: string }[]).map((w) => w.id);
};

/** [tên, tên đăng nhập, nhóm, kho (số thứ tự; null: mọi kho), ghi chú]; quyền riêng ở qa/quyenGia.ts (ownTicks). */
type Seed = [string, string, string | null, number[] | null, "locked"?];
const SEEDS: readonly Seed[] = [
  ["Chủ Shop Mẫu", "chushop", "owner", null],
  ["Trần Thị Thử Kho", "kho.thu", "stock_keeper", [0]],
  ["Lê Ngọc Mẫu", "ban.mau", "sales", [0]],
  ["Công Tằng Tôn Nữ Huyền Trân Thử Tên Rất Dài Ngọc Anh", "nhan.vien.ten.dang.nhap.rat.dai.de.thu", "sales", [0, 1]],
  ["Phạm Văn Giả", "cu.pham", null, null],
  ["Hoàng Thị Bịa", "cskh.bia", "cs", null],
  ["Vũ Minh Nháp", "truong.cskh", "cs_lead", null],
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
  ["Dương Thị Thử", "ban.duong", "sales", [0, 1], "locked"],
  ["Lý Ngọc Giả", "cu.ly", null, null],
  ["Nguyễn Thu Phỏng", "ban.thu2", "sales", [0]],
];

/** Người trong sổ giả: như StaffMember, thêm tên đăng nhập cho đăng nhập giả (PQ-8). */
type Row = Omit<StaffMember, "email" | "grants" | "createdAt"> & { username: string };

let rows: Row[] | undefined;
function staff(): Row[] {
  const kho = warehouseIds();
  rows ??= SEEDS.map(([displayName, username, roleKey, places, note], i) => ({
    id: idOf(i),
    displayName,
    username,
    roleKey,
    warehouseIds: places === null ? null : places.flatMap((n) => kho[n] ?? []),
    hasOwnPermissions: false,
    isOwner: i === 0,
    status: note === "locked" ? "locked" : "active",
    version: 1,
  }));
  return rows;
}

/** Một người trong danh sách (đăng nhập giả đọc, Sửa thông tin tài khoản ghi). */
export const staffRow = (id: string): Row | undefined => staff().find((s) => s.id === id);

/** Phạm vi xem đơn của tài khoản giả, theo nhóm và kho người đó đang có ở tab Nhân viên. */
export function viewerOf(account: Account): Viewer {
  const userId = ACCOUNT_STAFF[account];
  const row = staff().find((s) => s.id === userId);
  return { userId, view: row === undefined ? {} : orderViewOf(row, viewLimits(), new Date()) };
}

interface Answer {
  status: number;
  body: unknown;
}
const ok = (body: unknown, status = 200): Answer => ({ status, body });
const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-nv-1" } });

const assignable = (key: unknown) => groups.some((g) => g.key === key);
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
  const row: Row = {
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
  return ok(view(row), 201);
}

const view = ({ username, ...row }: Row): StaffMember => ({
  ...row,
  email: `${username}@example.test`,
  createdAt: "2026-12-24T08:00:00+07:00",
  grants: [],
  hasOwnPermissions: ownTicks.has(row.id),
});

const basicView = (row: Row): StaffBasic => ({
  id: row.id,
  displayName: row.displayName,
  roleKey: row.roleKey,
  hasOwnPermissions: ownTicks.has(row.id),
  isOwner: row.isOwner,
  status: row.status,
});

const ticksOf = (roleKey: string | null) => groupOf(roleKey ?? "")?.ticked ?? new Set<string>();

/** Xếp nhóm: người xếp phải có mọi quyền người kia được thêm hay mất. */
function withinActor(account: Account, before: ReadonlySet<string>, after: ReadonlySet<string>): boolean {
  const changed = [...after].filter((t) => !before.has(t)).concat([...before].filter((t) => !after.has(t)));
  const actor = accountPerms(account, []);
  return permissionsOf(new Set(changed)).every((p) => actor.includes(p));
}

function change(id: string, action: string, body: Record<string, unknown>, account: Account): Answer {
  const me = ACCOUNT_STAFF[account];
  const row = staff().find((s) => s.id === id);
  if (row === undefined) return fail(404, "not_found");
  if (row.id === me) return fail(403, "cannot_modify_self");
  if (row.isOwner) return fail(409, "owner_role_locked");
  if (action === "lock" || action === "unlock") {
    row.status = action === "lock" ? "locked" : "active";
    row.version += 1;
    return ok(view(row));
  }
  if (action === "password") {
    if (weak(String(body.password), row.username)) return fail(422, "password_policy");
    return ok(view(row));
  }
  const next = body as unknown as SetStaffAccessRequest;
  if (next.version !== row.version) return fail(409, "version_conflict");
  if (!assignable(next.roleKey) || badWarehouses(next.warehouseIds)) return fail(400, "invalid_input");
  const before = ownTicks.get(row.id) ?? ticksOf(row.roleKey);
  const after = next.roleKey === row.roleKey ? before : ticksOf(next.roleKey);
  if (!withinActor(account, before, after)) return fail(403, "grant_exceeds_actor");
  if (next.roleKey !== row.roleKey) ownTicks.delete(row.id);
  row.roleKey = next.roleKey;
  row.warehouseIds = next.warehouseIds;
  row.version += 1;
  return ok(view(row));
}

/** Quyền riêng một người (PQ-4): own null là đang theo nhóm; role là các dòng của nhóm. */
function permissionsBody(row: Row): Answer {
  const own = ownTicks.get(row.id);
  const role = row.isOwner ? SEED_ROWS.map((r) => r.id) : [...(groupOf(row.roleKey ?? "")?.ticked ?? [])];
  const body: StaffPermissions = {
    own: own === undefined ? null : [...own],
    role,
    version: row.version,
    extraKeys: [],
    missingKeys: [],
  };
  return ok(body);
}

/** ticked null: xóa quyền riêng. */
function setOwn(row: Row, ticked: string[] | null, version: number, account: Account): Answer {
  if (row.id === ACCOUNT_STAFF[account]) return fail(403, "cannot_modify_self");
  if (row.isOwner) return fail(409, "owner_role_locked");
  if (version !== row.version) return fail(409, "version_conflict");
  if (ticked === null) ownTicks.delete(row.id);
  else {
    const ready = new Set(SEED_ROWS.filter((r) => r.level === 3 && r.state === "ready").map((r) => r.id));
    if (ticked.some((t) => !ready.has(t))) return fail(422, "function_locked");
    const now = ownTicks.get(row.id) ?? groupOf(row.roleKey ?? "")?.ticked ?? new Set<string>();
    const actor = accountPerms(account, []);
    const added = ticked.filter((t) => !now.has(t));
    if (!permissionsOf(new Set(added)).every((p) => actor.includes(p))) return fail(403, "grant_exceeds_actor");
    ownTicks.set(row.id, new Set(ticked));
  }
  row.version += 1;
  return permissionsBody(row);
}

function quyenRieng(
  method: string,
  url: URL,
  id: string,
  body: Record<string, unknown>,
  idem: string | undefined,
  account: Account,
): Answer {
  if (!accountPerms(account, []).includes("identity.roles.manage")) return fail(403, "forbidden");
  const row = staff().find((s) => s.id === id);
  if (row === undefined) return fail(404, "not_found");
  if (method === "GET") return permissionsBody(row);
  const key = `${method} ${id} ${idem ?? ""}`;
  const seen = idem === undefined ? undefined : SEEN.get(key);
  if (seen !== undefined) return seen;
  const answer =
    method === "DELETE"
      ? setOwn(row, null, Number(url.searchParams.get("version")), account)
      : setOwn(row, body.ticked as string[], Number(body.version), account);
  if (idem !== undefined) SEEN.set(key, structuredClone(answer));
  return answer;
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
      [{ key: "owner", name: "Chủ shop" }, ...groups].map(({ key, name }, i) => ({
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
  const own = /^\/identity\/staff\/([^/]+)\/permissions$/u.exec(path)?.[1];
  if (own !== undefined) return quyenRieng(method, url, own, body, idem, account);
  if (method === "GET" && path === "/identity/users/basic") {
    if (!accountPerms(account, []).includes("identity.roles.manage")) return fail(403, "forbidden");
    return ok(staff().map(basicView));
  }
  const list = method === "GET" && path === "/identity/users";
  const add = method === "POST" && path === "/identity/users";
  const one =
    method === "GET"
      ? null
      : (/^\/identity\/users\/([^/]+)\/(lock|unlock)$/u.exec(path) ??
        /^\/identity\/staff\/([^/]+)\/(access|password)$/u.exec(path));
  if (!list && !add && one === null) return undefined;
  if (!accountPerms(account, []).includes("identity.users.manage")) return fail(403, "forbidden");
  // Chỉ listStaff kèm tên đăng nhập, như máy chủ.
  if (list) return ok(staff().map((row) => ({ ...view(row), username: row.username })));
  const key = `${method} ${path} ${idem ?? ""}`;
  const seen = SEEN.get(key);
  if (seen !== undefined) return seen;
  const answer = one === null ? create(body as unknown as NewStaff) : change(one[1] ?? "", one[2] ?? "", body, account);
  if (idem !== undefined) SEEN.set(key, structuredClone(answer));
  return answer;
}
