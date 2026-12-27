// Đề nghị cần người thứ hai duyệt và các đơn cùng người nhận, bản giả (plan docs/plan/ctv.md việc 11), theo hợp đồng của
// CTV-8. ?thu= trên màn: la-thu-ha (nhân viên, không phải Chủ shop), nguoi-khac (người khác duyệt trước), mua-them (người mua mua thêm lúc đang xem), rong, loi-dn
// (lỗi đọc đề nghị), loi-mua (lỗi đọc đơn cùng người nhận), cham (đang tải), bo-<quyền>.
import type { AffiliateChangeRequest, Attribution, AttributionBuyer } from "../src/api/index.ts";
import type { Answer, FakeCtvRow } from "./fakeCtv.ts";
import { ME, OTHER } from "./fakeKyChi.ts";

const uid = (n: number) => `0195f3b2-0033-7000-8000-${n.toString(16).padStart(12, "0")}`;
const fail = (status: number, error: string): Answer => ({ status, body: { error, request_id: "gia-1" } });
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const chars = (s: string) => Array.from(s).length;

type Stored = Omit<AffiliateChangeRequest, "canDecide" | "overThreshold" | "buyerTotal"> & {
  attributionVersion?: number;
};
type Attr = Omit<Attribution, "commission">;

interface Deps {
  rows: readonly FakeCtvRow[];
  attributionOf: (orderId: string) => Attr | undefined;
  orderOf: (orderId: string) => { code: string; channel: string } | undefined;
  /** Người mua của đơn là CTV. */
  buyerIsCtv: (orderId: string) => boolean;
  buyerOf: (orderId: string, affiliateId: string) => AttributionBuyer;
  attach: (r: FakeCtvRow, orderId: string, reason: string, by: string) => void;
  adjust: (r: FakeCtvRow, amount: number, reason: string, by: string) => void;
}

export function duyetGia(deps: Deps) {
  const items: Stored[] = [];
  /** mua-them: tiền người mua vừa mua thêm, theo đề nghị. */
  const more = new Map<string, number>();
  let seq = 0;
  const rowOf = (id: string) => deps.rows.find((r) => r.affiliate.id === id);

  function add(
    r: FakeCtvRow,
    what: { orderId: string } | { amount: number },
    reason: string,
    by: { id: string; name: string },
    at: string,
  ): Stored {
    const a = r.affiliate;
    const now = "orderId" in what ? deps.attributionOf(what.orderId) : undefined;
    const made: Stored = {
      id: uid(++seq),
      kind: "orderId" in what ? "attribution" : "adjustment",
      status: "open",
      affiliateId: a.id,
      ...(a.code === undefined ? {} : { affiliateCode: a.code }),
      affiliateName: a.fullName,
      ...("orderId" in what ? { orderId: what.orderId, orderCode: deps.orderOf(what.orderId)?.code ?? "" } : what),
      ...(now === undefined
        ? {}
        : {
            currentAffiliateId: now.affiliateId,
            currentAffiliateCode: now.affiliateCode,
            currentAffiliateName: now.affiliateName,
            attributionVersion: now.version,
          }),
      reason,
      requestedBy: by.id,
      requestedByName: by.name,
      requestedAt: at,
      version: 1,
    };
    items.push(made);
    return made;
  }

  /** Tổng người mua đã mua qua CTV của đề nghị, cộng đơn đang đề nghị. */
  const buyerNow = (r: Stored) => {
    const b = deps.buyerOf(r.orderId ?? "", r.affiliateId);
    return { total: b.total + (more.get(r.id) ?? 0), hold: b.holdAmount };
  };

  function view(r: Stored, me: string, can: (p: string) => boolean): AffiliateChangeRequest {
    const out: AffiliateChangeRequest & { attributionVersion?: number } = {
      ...r,
      canDecide:
        r.status === "open" &&
        r.requestedBy !== me &&
        can(r.kind === "attribution" ? "affiliate.attribution.release" : "affiliate.payout.approve"),
    };
    delete out.attributionVersion;
    if (r.kind === "attribution" && r.status === "open" && r.orderId !== undefined) {
      const b = buyerNow(r);
      out.buyerTotal = b.total;
      out.overThreshold = b.total >= b.hold;
    }
    return out;
  }

  const close = (r: Stored, status: AffiliateChangeRequest["status"], by: { id: string; name: string }, note = "") =>
    Object.assign(r, {
      status,
      decidedBy: by.id,
      decidedByName: by.name,
      decidedAt: new Date().toISOString(),
      ...(note === "" ? {} : { decisionNote: note }),
      version: r.version + 1,
    });

  /** Làm việc được đề nghị; chưa làm được thì trả lỗi. */
  function carryOut(r: Stored, by: string): Answer | undefined {
    const row = rowOf(r.affiliateId);
    if (row === undefined) return fail(404, "not_found");
    if (r.kind === "adjustment") {
      if (row.affiliate.status !== "active") return fail(422, "invalid_transition");
      deps.adjust(row, r.amount ?? 0, r.reason, by);
      return undefined;
    }
    const orderId = r.orderId ?? "";
    if (row.affiliate.status !== "active") return fail(422, "invalid_transition");
    if (deps.buyerIsCtv(orderId)) return fail(422, "affiliate_buyer");
    if (deps.attributionOf(orderId)?.version !== r.attributionVersion) return fail(409, "version_conflict");
    deps.attach(row, orderId, r.reason, by);
    return undefined;
  }

  function create(body: Record<string, unknown>, by: { id: string; name: string }, owner: boolean): Answer | Stored {
    const reason = text(body.reason);
    if (chars(reason) < 10 || chars(reason) > 500) return fail(422, "invalid_input");
    const row = rowOf(text(body.affiliateId));
    if (row === undefined) return fail(404, "not_found");
    let what: { orderId: string } | { amount: number };
    if (body.kind === "adjustment") {
      const amount = Number(body.amount);
      if (!Number.isInteger(amount) || amount <= 0 || amount > 50_000_000) return fail(422, "invalid_input");
      if (row.affiliate.status !== "active") return fail(422, "invalid_transition");
      what = { amount };
    } else {
      const orderId = text(body.orderId);
      const order = deps.orderOf(orderId);
      if (order === undefined) return fail(404, "not_found");
      if (order.channel !== "web" || row.affiliate.status !== "active") return fail(422, "invalid_transition");
      if (deps.buyerIsCtv(orderId)) return fail(422, "affiliate_buyer");
      if (items.some((x) => x.status === "open" && x.orderId === orderId)) return fail(409, "request_open");
      if (deps.attributionOf(orderId)?.version !== body.attributionVersion) return fail(409, "version_conflict");
      what = { orderId };
    }
    const made = add(row, what, reason, by, new Date().toISOString());
    if (owner) {
      const bad = carryOut(made, by.name);
      if (bad !== undefined) {
        items.pop();
        return bad;
      }
      close(made, "approved", by);
    }
    return made;
  }

  function handle(
    method: string,
    path: string,
    q: URLSearchParams,
    body: Record<string, unknown>,
    thu: readonly string[],
    once: (work: () => Answer) => Answer,
  ): Answer | undefined {
    const can = (p: string) => !thu.includes(`bo-${p}`);
    const staff = thu.includes("la-thu-ha");
    const me = staff ? { id: OTHER, name: "Thu Hà" } : { id: ME, name: "Quyên" };
    const owner = !staff;
    const buyer = /^\/affiliate-attributions\/buyer\/([^/]+)$/u.exec(path)?.[1];
    if (buyer !== undefined && method === "GET") {
      if (thu.includes("cham")) return { status: 200, body: null, hang: true };
      if (thu.includes("loi-mua")) return fail(500, "internal");
      const a = deps.attributionOf(buyer);
      return a === undefined ? fail(404, "not_found") : { status: 200, body: deps.buyerOf(a.orderId, a.affiliateId) };
    }
    const m = /^\/affiliate-change-requests(?:\/([^/]+)\/(decide|cancel))?$/u.exec(path);
    if (m === null) return undefined;
    const [, id, act] = m;
    const shown = (r: Stored) => view(r, me.id, can);
    if (method === "GET") {
      if (thu.includes("cham")) return { status: 200, body: null, hang: true };
      if (thu.includes("cam")) return fail(403, "forbidden");
      if (thu.includes("loi-dn")) return fail(500, "internal");
      const is = (key: "status" | "kind" | "affiliateId" | "orderId", v: string | undefined) =>
        q.get(key) === null || q.get(key) === v;
      const found = thu.includes("rong")
        ? []
        : items
            .filter(
              (r) =>
                is("status", r.status) &&
                is("kind", r.kind) &&
                is("affiliateId", r.affiliateId) &&
                is("orderId", r.orderId),
            )
            .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      return {
        status: 200,
        body: { items: found.slice(0, Number(q.get("limit") ?? 50)).map(shown), total: found.length },
      };
    }
    if (method !== "POST") return undefined;
    if (id === undefined) {
      if (!can(body.kind === "adjustment" ? "affiliate.adjust" : "affiliate.attribution.manage"))
        return fail(403, "forbidden");
      return once(() => {
        const made = create(body, me, owner);
        return "kind" in made ? { status: 201, body: shown(made) } : made;
      });
    }
    const r = items.find((x) => x.id === id);
    if (r === undefined) return fail(404, "not_found");
    return once(() => {
      if (act === "cancel") {
        if (!owner && r.requestedBy !== me.id) return fail(403, "forbidden");
        if (r.status !== "open") return fail(422, "invalid_transition");
        if (body.version !== r.version) return fail(409, "version_conflict");
        close(r, "cancelled", me);
        return { status: 200, body: shown(r) };
      }
      if (thu.includes("nguoi-khac") && r.status === "open")
        close(r, "rejected", { id: uid(900), name: "Minh Anh" }, "Khách nói không quen CTV này");
      const note = text(body.note);
      if (body.decision === "reject" && chars(note) < 10) return fail(422, "invalid_input");
      if (!can(r.kind === "attribution" ? "affiliate.attribution.release" : "affiliate.payout.approve"))
        return fail(403, "forbidden");
      if (r.status !== "open") return fail(422, "invalid_transition");
      if (r.requestedBy === me.id) return fail(403, "self_approval");
      if (body.version !== r.version) return fail(409, "version_conflict");
      if (body.decision === "approve") {
        if (thu.includes("mua-them") && !more.has(r.id)) more.set(r.id, 879_000);
        if (r.kind === "attribution" && buyerNow(r).total > Number(body.buyerTotal ?? 0))
          return fail(409, "version_conflict");
        const bad = carryOut(r, me.name);
        if (bad !== undefined) return bad;
      }
      close(r, body.decision === "approve" ? "approved" : "rejected", me, note);
      return { status: 200, body: shown(r) };
    });
  }

  return { add, handle };
}
