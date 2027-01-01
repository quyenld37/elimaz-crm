// Nhật ký thao tác giả cho `npm run dev:gia`: 130 dòng lặp lại được, lọc và sang trang như máy chủ (50 dòng mỗi trang).
import type { AuditActor, AuditLog } from "../src/api/index.ts";

const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, "0")}`;
const ACTORS: readonly AuditActor[] = [
  { actorType: "staff", id: id(1), name: "Lan Anh", active: true },
  { actorType: "staff", id: id(2), name: "Nguyễn Thị Phương Thảo Nguyên Bán hàng ca tối", active: true },
  { actorType: "staff", id: id(3), name: "Minh Kho", active: false },
  { actorType: "service", id: id(4), name: "Website", active: true },
];
const KINDS: readonly Pick<AuditLog, "action" | "entityType" | "entityName" | "changedFields">[] = [
  { action: "order.update", entityType: "order", changedFields: ["version", "items", "shippingFee", "grandTotal"] },
  { action: "identity.role.function", entityType: "identity.role", changedFields: ["rowsOn", "version"] },
  { action: "customer.address.add", entityType: "customer", changedFields: ["street", "ward_code", "is_default"] },
  { action: "identity.login", entityType: "identity.session", changedFields: [] },
  {
    action: "inventory.document.post",
    entityType: "inventory.stock_document",
    entityName: "NK-000054",
    changedFields: ["status"],
  },
  {
    action: "promotion.web_campaign.save",
    entityType: "promotion.web_campaign",
    changedFields: ["startsAt", "endsAt", "maxUses", "perCustomerLimit", "minSubtotal", "maxDiscount", "truong_la"],
  },
  { action: "thao.tac.moi", entityType: "loai_moi", changedFields: ["version"] },
  { action: "catalog.product.update", entityType: "catalog.product", changedFields: ["name", "price", "costPrice"] },
];

function logs(): AuditLog[] {
  const now = Date.now();
  return Array.from({ length: 130 }, (_, i) => i).flatMap((i) => {
    const kind = KINDS[i % KINDS.length];
    if (kind === undefined) return [];
    const who = i % 9 === 8 ? undefined : ACTORS[i % ACTORS.length];
    return [
      {
        ...kind,
        id: id(1000 + i),
        entityId: id(5000 + i),
        actorType: who?.actorType ?? ("system" as const),
        ...(who === undefined ? {} : { actorId: who.id, actorName: who.name }),
        createdAt: new Date(now - i * 420_000).toISOString(),
      },
    ];
  });
}

/** Trả lời giả cho /identity/audit-*; undefined: đường khác. */
export function nhatKyGia(method: string, url: URL): { status: number; body: unknown } | undefined {
  const path = url.pathname.replace("/api/v1/identity/", "");
  if (method !== "GET") return undefined;
  if (path === "audit-actors") return { status: 200, body: { items: ACTORS } };
  if (path !== "audit-logs" && path !== "audit-logs/count") return undefined;
  const q = (k: string) => url.searchParams.get(k);
  const [from, to] = [q("from"), q("to")];
  const rows = logs().filter(
    (r) =>
      (q("action") ?? r.action) === r.action &&
      (q("entityType") ?? r.entityType) === r.entityType &&
      (q("actorId") ?? r.actorId) === r.actorId &&
      (from === null || r.createdAt >= from) &&
      (to === null || r.createdAt < to),
  );
  if (path === "audit-logs/count") return { status: 200, body: { total: rows.length } };
  const at = Number(q("cursor") ?? "0");
  const next = at + 50;
  return {
    status: 200,
    body: { items: rows.slice(at, next), ...(next < rows.length ? { nextCursor: String(next) } : {}) },
  };
}
