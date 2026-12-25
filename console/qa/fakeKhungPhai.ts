// Khung phải (tab Thông tin) của Hộp chat giả: thẻ khách, SĐT, cuộc gọi, nhắc việc, cờ không liên hệ. Đơn trên thẻ lấy từ
// đơn giả (fakeDon.ts) nên bấm "Mở đơn" ra đúng đơn. Tên, SĐT đều bịa.
import type { CallLog, ConversationSummary, CreateCallLogRequest, OrderListItem, Reminder } from "../src/api/index.ts";
import type { CustomerCard, UnconfirmedOrder } from "../src/screens/inbox/pendingApi.ts";
import { donGia } from "./fakeDon.ts";
import type { Reply } from "./fakeTinNhan.ts";

const DAY = 86_400_000;
/** Ca có sẵn (vị trí trong danh sách). */
export const NEW_CUSTOMER = 11;
export const BIG_CUSTOMER = 12;
/** SĐT đã thuộc hồ sơ khác; thêm số này vào khách chưa có SĐT thì báo trùng. */
export const TAKEN_PHONE = "0900000111";
const OWNER = "0195f3b2-0011-7000-8000-000000000000";

interface World {
  me: string;
  myName: string;
  row: (conversationId: string) => { c: ConversationSummary; phone: string } | undefined;
  rowOfCustomer: (customerId: string) => { c: ConversationSummary; phone: string } | undefined;
  caseOf: (conversationId: string) => number;
  signal: (topic: string, conversationId: string) => void;
  /** Quyền đang bị tắt ở trang điều khiển. */
  lacks: (permission: string) => boolean;
}

export type CardMode = "tot" | "cham" | "loi";

export function createSidePanel(w: World) {
  let seq = 0;
  let mode: CardMode = "tot";
  const phones = new Map<string, string[]>();
  const noContact = new Map<string, boolean>();
  const calls = new Map<string, CallLog[]>();
  const reminders = new Map<string, Reminder[]>();
  const answers = new Map<string, Reply>();
  const uuid = () => `0195f3b2-0091-7000-8000-${(++seq).toString(16).padStart(12, "0")}`;
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

  const orders = (): OrderListItem[] => {
    const r = donGia("GET", new URL("http://gia/api/v1/orders?limit=100"), {});
    return (r?.body as { items: OrderListItem[] }).items;
  };

  function card(conversationId: string): CustomerCard | undefined {
    const row = w.row(conversationId);
    if (row === undefined) return undefined;
    const n = w.caseOf(conversationId);
    const id = row.c.customer.id;
    const count = n === NEW_CUSTOMER ? 0 : n === BIG_CUSTOMER ? 40 : n % 4;
    const all = orders();
    const open: UnconfirmedOrder[] = [];
    if (n === BIG_CUSTOMER || n === 1) {
      for (const label of ["new", "awaiting_customer", "out_of_stock"] as const) {
        const o = all.find((x) => x.label === label);
        if (o !== undefined && (n === BIG_CUSTOMER || label === "new"))
          open.push({
            id: o.id,
            code: o.code,
            label,
            grandTotal: n === 1 ? 128_450_000 : o.grandTotal,
            createdAt: o.createdAt,
          });
      }
    }
    const done = all.filter((o) => ["delivered", "cancelled", "returned", "shipping", "confirmed"].includes(o.label));
    const recent = done.slice(n % 5, (n % 5) + Math.min(count, 5)).map((o) => ({
      id: o.id,
      code: o.code,
      status: ["shipping", "confirmed"].includes(o.label) ? "confirmed" : o.label,
      grandTotal: o.grandTotal,
      createdAt: o.createdAt,
      version: 1,
    }));
    const returned = n === BIG_CUSTOMER ? 14 : 0;
    const delivered = n === BIG_CUSTOMER ? 24 : Math.max(count - 1, 0);
    return {
      customer: {
        id,
        rootId: id,
        name: row.c.customer.name,
        nameSource: "channel",
        doNotContact: noContact.get(id) ?? n === BIG_CUSTOMER,
        phones: phones.get(id) ?? (n === NEW_CUSTOMER ? [] : [row.phone]),
        orderCount: count,
        deliveredCount: delivered,
        returnedCount: returned,
        returnRateBp: returned === 0 ? 0 : Math.round((returned / (returned + delivered)) * 10_000),
        totalSpent: n === BIG_CUSTOMER ? 128_450_000 : delivered * 412_000,
        ...(count === 0 ? {} : { lastOrderAt: ago(n % 30) }),
      },
      unconfirmedOrders: open,
      recentOrders: recent,
      openDrafts: [],
    };
  }

  /** Như máy chủ (HC-2): thiếu customer.read thì không SĐT, chỉ số bằng 0; thiếu order.read thì các khối đơn rỗng. */
  function trim(c: CustomerCard): CustomerCard {
    const { id, rootId, name, nameSource, doNotContact } = c.customer;
    const zero = { orderCount: 0, deliveredCount: 0, returnedCount: 0, returnRateBp: 0, totalSpent: 0 };
    return {
      ...c,
      ...(w.lacks("customer.read") ? { customer: { id, rootId, name, nameSource, doNotContact, ...zero } } : {}),
      ...(w.lacks("order.read") ? { unconfirmedOrders: [], recentOrders: [], openDrafts: [] } : {}),
    };
  }

  const callsOf = (customerId: string): CallLog[] => {
    let list = calls.get(customerId);
    if (list === undefined) {
      const row = w.rowOfCustomer(customerId);
      list =
        row !== undefined && w.caseOf(row.c.id) === BIG_CUSTOMER
          ? [{ id: uuid(), customerId, outcome: "no_answer", createdBy: { id: w.me, name: "An" }, createdAt: ago(2) }]
          : [];
      calls.set(customerId, list);
    }
    return list;
  };
  const remindersOf = (conversationId: string): Reminder[] => {
    let list = reminders.get(conversationId);
    if (list === undefined) {
      const make = (days: number, status: Reminder["status"], note: string): Reminder => ({
        id: uuid(),
        conversationId,
        userId: w.me,
        remindAt: ago(days),
        note,
        status,
        source: "manual",
        version: 1,
        createdAt: ago(3),
      });
      list =
        w.caseOf(conversationId) === BIG_CUSTOMER
          ? [
              make(0.1, "fired", "Gọi lại báo hàng về, khách dặn gọi sau giờ làm và hỏi thêm mẫu đầm linen màu be"),
              make(-1, "pending", "Nhắn khách chốt size"),
            ]
          : [];
      reminders.set(conversationId, list);
    }
    return list;
  };

  const ok = (body: unknown, status = 200): Reply => ({ status, body });
  const err = (status: number, code: string, more: object = {}): Reply => ({
    status,
    body: { error: code, request_id: "gia-khung-phai", ...more },
  });

  function answer(method: string, url: URL, body: Record<string, unknown>): Reply | undefined {
    const path = url.pathname.replace("/api/v1", "");
    const cardOf = /^\/conversations\/([^/]+)\/customer-card$/u.exec(path)?.[1];
    if (cardOf !== undefined) {
      if (mode === "loi") return err(500, "internal");
      const full = card(cardOf);
      if (full === undefined) return err(404, "not_found");
      const c = trim(full);
      return mode === "cham" ? { ...ok(c), wait: 8_000 } : ok(c);
    }
    const remind = /^\/conversations\/([^/]+)\/reminders$/u.exec(path)?.[1];
    if (remind !== undefined && method === "POST") {
      const at = typeof body.remindAt === "string" ? body.remindAt : "";
      if (!(Date.parse(at) > Date.now())) return err(422, "invalid_input");
      const r: Reminder = {
        id: uuid(),
        conversationId: remind,
        userId: w.me,
        remindAt: at,
        ...(typeof body.note === "string" ? { note: body.note } : {}),
        status: "pending",
        source: "manual",
        version: 1,
        createdAt: ago(0),
      };
      remindersOf(remind).push(r);
      return ok(r, 201);
    }
    if (path === "/me/reminders") {
      const status = url.searchParams.get("status") ?? "pending";
      return ok({ items: [...reminders.values()].flat().filter((r) => r.status === status) });
    }
    const done = /^\/reminders\/([^/]+)\/done$/u.exec(path)?.[1];
    if (done !== undefined) {
      const r = [...reminders.values()].flat().find((x) => x.id === done);
      if (r === undefined) return err(404, "not_found");
      r.status = "done";
      return ok(r);
    }
    const customer = /^\/customers\/(0195f3b2-0085-[0-9a-f-]+)(?:\/(calls|identities|do-not-contact))?$/u.exec(path);
    const row = customer === null ? undefined : w.rowOfCustomer(customer[1] ?? "");
    if (customer === null || row === undefined) return undefined;
    const id = row.c.customer.id;
    switch (customer[2]) {
      case "calls": {
        if (method === "GET") return ok({ items: callsOf(id).slice(0, Number(url.searchParams.get("limit") ?? "50")) });
        const b = body as unknown as CreateCallLogRequest;
        if ((b.outcome === "callback") !== (b.callbackAt !== undefined)) return err(422, "invalid_input");
        const log: CallLog = {
          ...b,
          id: uuid(),
          customerId: id,
          createdBy: { id: w.me, name: w.myName },
          createdAt: ago(0),
        };
        callsOf(id).unshift(log);
        if (b.callbackAt !== undefined && b.conversationId !== undefined)
          remindersOf(b.conversationId).push({
            id: uuid(),
            conversationId: b.conversationId,
            userId: w.me,
            remindAt: b.callbackAt,
            note: "Gọi lại khách",
            status: "pending",
            source: "call_callback",
            version: 1,
            createdAt: ago(0),
          });
        return ok(log, 201);
      }
      case "identities": {
        const value = typeof body.value === "string" ? body.value : "";
        if (!/^\+?\d{9,15}$/u.test(value)) return err(422, "invalid_phone");
        if (value === TAKEN_PHONE) return err(409, "identity_taken", { ownerId: OWNER });
        phones.set(id, [value]);
        return ok({}, 201);
      }
      case "do-not-contact":
        noContact.set(id, body.on === true);
        w.signal("conversation.changed", row.c.id);
        return { status: 204 };
      default:
        return ok({
          id,
          rootId: id,
          code: "KH9001",
          fullName: row.c.customer.name,
          lifecycle: "customer",
          stats: { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 },
          memberIds: [id],
          identities: [],
          addresses: [],
          tags: [],
          version: 1,
          createdAt: ago(10),
        });
    }
  }

  return {
    /** Cùng khóa thì trả đúng câu trả lời cũ, không làm lần hai. */
    answer(method: string, url: URL, body: Record<string, unknown>, key: string): Reply | undefined {
      if (method === "GET") return answer(method, url, body);
      const slot = `${url.pathname} ${key}`;
      const old = key === "" ? undefined : answers.get(slot);
      if (old !== undefined) return old;
      const r = answer(method, url, body);
      if (r !== undefined && r.status < 300) answers.set(slot, r);
      return r;
    },
    /** Dựng sẵn nhắc việc của ca 40 đơn, để GET /me/reminders thấy. */
    seed(conversationId: string) {
      remindersOf(conversationId);
    },
    setMode(m: CardMode) {
      mode = m;
    },
    reset() {
      phones.clear();
      noContact.clear();
      calls.clear();
      reminders.clear();
    },
  };
}
