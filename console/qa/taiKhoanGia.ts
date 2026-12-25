// Bốn tài khoản giả để xem màn theo quyền: thêm ?as=chu|giamdoc|thukho|rieng vào địa chỉ trang (nhớ bằng cookie; mặc
// định chủ shop). Ô tích theo cột GĐ, TK của docs/luong-nhanh/phan-quyen.md mục 7; khóa theo
// docs/plan/phan-quyen-nut-don-hang.md. Người thiếu quyền xem SĐT nhận số đã che, như máy chủ sẽ làm.

export const ACCOUNTS = ["chu", "giamdoc", "thukho", "rieng"] as const;
export type Account = (typeof ACCOUNTS)[number];
export const ACCOUNT_COOKIE = "crm_gia_as";

export const asAccount = (v: string | null | undefined): Account => ACCOUNTS.find((a) => a === v) ?? "chu";

export const accountFromCookie = (cookie: string | undefined): Account =>
  asAccount(new RegExp(`(?:^|;\\s*)${ACCOUNT_COOKIE}=([a-z]+)`, "u").exec(cookie ?? "")?.[1]);

/** Khóa mới máy chủ chưa có trong hợp đồng. */
const NEW_KEYS = [
  "order.copy",
  "order.note",
  "order.discount",
  "order.price",
  "order.delete",
  "order.deleted.read",
  "order.return.read",
  "customer.detail",
  "customer.create",
  "customer.delete",
  "customer.phone.read",
  "identity.view_limits.manage",
];

/** Giám đốc trên Nhanh không được tích các ô này (cột GĐ). */
const DIRECTOR_LACKS = new Set([
  "order.confirm",
  "order.copy",
  "order.note",
  "order.discount",
  "order.price",
  "order.return",
  "order.return.read",
  "order.return.receive",
  "customer.phone.read",
  "customer.delete",
  // Nhân viên và phân quyền: trên Nhanh không nhóm nào được tích, kể cả Giám đốc.
  "identity.users.manage",
  "identity.roles.manage",
  "identity.view_limits.manage",
]);

const WAREHOUSE = [
  "order.read",
  "order.create",
  "order.update",
  "fulfillment.read",
  "catalog.read",
  "catalog.manage",
  "inventory.read",
  "customer.read",
];

export function accountPerms(account: Account, owner: readonly string[]): string[] {
  const all = [...new Set([...owner, ...NEW_KEYS])];
  switch (account) {
    case "chu":
      return all;
    case "giamdoc":
      return all.filter((p) => !DIRECTOR_LACKS.has(p));
    case "thukho":
      return WAREHOUSE;
    case "rieng":
      return ["order.read", "fulfillment.read"];
  }
}

const mask = (phone: string) => `******${phone.replace(/\D/gu, "").slice(-4)}`;
const PHONE_KEYS = new Set(["phone", "shipPhone", "customerPhone"]);
const WITH_CUSTOMER = /^\/api\/v1\/(orders|returns|customers|deleted-orders)/u;

function masked(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(masked);
  if (typeof v !== "object" || v === null) return v;
  const phoneIdentity = "kind" in v && v.kind === "phone";
  return Object.fromEntries(
    Object.entries(v).map(([k, x]: [string, unknown]) => {
      if (typeof x === "string" && x !== "" && (PHONE_KEYS.has(k) || (phoneIdentity && k === "value"))) {
        return [k, mask(x)];
      }
      if (k === "phones" && Array.isArray(x)) return [k, x.map((p) => mask(String(p)))];
      return [k, masked(x)];
    }),
  );
}

const grant = (permission: string) => ({ permission, scope: { type: "all", id: "" } });

/** Thân trả lời theo tài khoản: /me đổi quyền; đơn, phiếu, khách che SĐT khi thiếu quyền xem. */
export function forAccount(account: Account, pathname: string, body: unknown): unknown {
  if (pathname === "/api/v1/me") {
    if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
    const owner = body.grants.map((g: unknown) =>
      typeof g === "object" && g !== null && "permission" in g ? String(g.permission) : "",
    );
    return { ...body, grants: accountPerms(account, owner).map(grant), isOwner: account === "chu" };
  }
  const sees = accountPerms(account, []).includes("customer.phone.read");
  return sees || !WITH_CUSTOMER.test(pathname) ? body : masked(body);
}
