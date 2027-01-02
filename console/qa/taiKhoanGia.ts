// Năm tài khoản giả để xem màn theo quyền: thêm ?as=chu|giamdoc|thukho|rieng|banhang vào địa chỉ trang (nhớ bằng cookie; mặc
// định chủ shop). Quyền lấy từ bảng tích giả (qa/quyenGia.ts): Giám đốc, Thủ kho theo đúng cột của nhóm đang lưu,
// "rieng" là người chỉ được tích "Danh sách đơn đặt hàng", "banhang" là người nhóm bán hàng. Người thiếu quyền xem SĐT nhận số đã che, như máy chủ sẽ làm.
import { ACCOUNT_STAFF, ALL_KEYS, groupOf, ownTicks, permissionsOf } from "./quyenGia.ts";

export const ACCOUNTS = ["chu", "giamdoc", "thukho", "rieng", "banhang"] as const;
export type Account = (typeof ACCOUNTS)[number];
export const ACCOUNT_COOKIE = "crm_gia_as";

export const asAccount = (v: string | null | undefined): Account => ACCOUNTS.find((a) => a === v) ?? "chu";

export const accountFromCookie = (cookie: string | undefined): Account =>
  asAccount(new RegExp(`(?:^|;\\s*)${ACCOUNT_COOKIE}=([a-z]+)`, "u").exec(cookie ?? "")?.[1]);

const groupPerms = (key: string) => permissionsOf(groupOf(key)?.ticked ?? new Set());

/** Nhóm của từng tài khoản giả; chủ shop không thuộc nhóm nào. */
const ACCOUNT_ROLE: Readonly<Partial<Record<Account, string>>> = {
  giamdoc: "director",
  thukho: "stock_keeper",
  rieng: "sales",
  banhang: "sales",
};

export function accountPerms(account: Account, owner: readonly string[]): string[] {
  // Quyền riêng thay hẳn quyền nhóm (luật L3).
  const own = account === "chu" ? undefined : ownTicks.get(ACCOUNT_STAFF[account]);
  if (own !== undefined) return permissionsOf(own);
  switch (account) {
    case "chu":
      return [...new Set([...owner, ...ALL_KEYS])];
    case "giamdoc":
      return groupPerms("director");
    case "thukho":
      return groupPerms("stock_keeper");
    case "rieng":
    case "banhang":
      return groupPerms("sales");
  }
}

const mask = (phone: string) => `******${phone.replace(/\D/gu, "").slice(-4)}`;
const PHONE_KEYS = new Set(["phone", "shipPhone", "customerPhone"]);
const WITH_CUSTOMER = /^\/api\/v1\/(orders|order-duplicates|returns|customers|deleted-orders|pos)/u;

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
    const grants = accountPerms(account, owner).map(grant);
    return {
      ...body,
      userId: ACCOUNT_STAFF[account],
      grants,
      isOwner: account === "chu",
      roleKey: ACCOUNT_ROLE[account] ?? null,
    };
  }
  const sees = accountPerms(account, []).includes("customer.phone.read");
  return sees || !WITH_CUSTOMER.test(pathname) ? body : masked(body);
}
