// Khung phải (tab Thông tin) của Hộp chat giả: thẻ khách, SĐT, cuộc gọi, nhắc việc, cờ không liên hệ. Đơn trên thẻ lấy từ
// đơn giả (fakeDon.ts) nên bấm "Mở đơn" ra đúng đơn. Tên, SĐT đều bịa.
import type {
  AddressInput,
  CallLog,
  ChatOrderRef,
  ConversationCustomerCard,
  ConversationSummary,
  CreateCallLogRequest,
  CustomerAddress,
  OrderListItem,
  Reminder,
} from "../src/api/index.ts";
import { PEOPLE_ROWS, SOURCE_ROWS, donGia } from "./fakeDon.ts";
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
/** Lưu đơn: chậm 4 giây; máy chủ đã làm rồi mới đứt mạng; đứt mạng trước khi tới máy chủ; máy chủ từ chối. */
export type OrderMode = "tot" | "cham" | "dut" | "mat" | "loi";
/** Ca có sẵn của tab Tạo đơn: hội thoại chưa có hồ sơ khách, khách đã có địa chỉ. */
export const NO_CUSTOMER = 20;
export const HAS_ADDRESS = 21;
/** Khách quen đã có địa chỉ, không nhắn địa chỉ mới. */
const OLD_CUSTOMER = 7;
const mask = (phone: string) => `******${phone.slice(-4)}`;

export function createSidePanel(w: World) {
  let seq = 0;
  let mode: CardMode = "tot";
  let orderMode: OrderMode = "tot";
  let contextMode: CardMode = "tot";
  let addressMode: "tot" | "loi" = "tot";
  const addresses = new Map<string, CustomerAddress[]>();
  /** Đơn đã tạo theo khóa chống trùng, kèm thân đã gửi. */
  const made = new Map<string, { body: string; reply: Reply }>();
  const phones = new Map<string, string[]>();
  const noContact = new Map<string, boolean>();
  const calls = new Map<string, CallLog[]>();
  const reminders = new Map<string, Reminder[]>();
  const answers = new Map<string, Reply>();
  const uuid = () => `0195f3b2-0091-7000-8000-${(++seq).toString(16).padStart(12, "0")}`;
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

  /** Số đơn cũ của khách giả. */
  const countOf = (n: number) => (n === NEW_CUSTOMER ? 0 : n === BIG_CUSTOMER ? 40 : n % 4);
  const phonesOf = (n: number, row: { c: ConversationSummary; phone: string }) => {
    const list = phones.get(row.c.customer.id) ?? (n === NEW_CUSTOMER ? [] : [row.phone]);
    return w.lacks("customer.phone.read") ? list.map(mask) : list;
  };
  const addressesOf = (n: number, row: { c: ConversationSummary; phone: string }): CustomerAddress[] => {
    const id = row.c.customer.id;
    let list = addresses.get(id);
    if (list === undefined) {
      list =
        n === HAS_ADDRESS || n === OLD_CUSTOMER
          ? [addressRow(id, true, row.c.customer.name, row.phone, "15 Hàng Bông", "T1", "T1X2")]
          : [];
      addresses.set(id, list);
    }
    return list;
  };
  function addressRow(
    customerId: string,
    isDefault: boolean,
    name: string,
    phone: string,
    line: string,
    provinceCode: string,
    wardCode: string,
  ): CustomerAddress {
    const units = (q: string) =>
      (
        donGia("GET", new URL(`http://gia/api/v1/admin-units${q}`), {})?.body as {
          items: { code: string; name: string }[];
        }
      ).items;
    const provinceName = units("").find((u) => u.code === provinceCode)?.name ?? "";
    const wardName = units(`?parent=${provinceCode}`).find((u) => u.code === wardCode)?.name ?? "";
    return {
      id: uuid(),
      customerId,
      isDefault,
      version: 1,
      address: { name, phone, line, provinceCode, provinceName, wardCode, wardName },
    };
  }

  const orders = (): OrderListItem[] => {
    const r = donGia("GET", new URL("http://gia/api/v1/orders?limit=100"), {});
    return (r?.body as { items: OrderListItem[] }).items;
  };

  function card(conversationId: string): ConversationCustomerCard | undefined {
    const row = w.row(conversationId);
    if (row === undefined) return undefined;
    const n = w.caseOf(conversationId);
    const id = row.c.customer.id;
    const count = countOf(n);
    const all = orders();
    // Đơn vừa lên từ hội thoại này đứng đầu.
    const mine = all.filter((o) => o.customerId === id);
    const open: ChatOrderRef[] = [];
    if (n === BIG_CUSTOMER || n === 1) {
      for (const label of ["new", "awaiting_customer", "out_of_stock"] as const) {
        const o = all.find((x) => x.label === label);
        if (o !== undefined && (n === BIG_CUSTOMER || label === "new"))
          open.push({
            id: o.id,
            code: o.code,
            status: "new",
            label,
            grandTotal: n === 1 ? 128_450_000 : o.grandTotal,
            createdAt: o.createdAt,
            version: 1,
          });
      }
    }
    const done = all.filter(
      (o) => o.customerId !== id && ["delivered", "cancelled", "returned", "shipping", "confirmed"].includes(o.label),
    );
    const recent = [...mine, ...done.slice(n % 5, (n % 5) + Math.min(count, 5))].slice(0, 5).map((o) => ({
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
        phones: phonesOf(n, row),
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
  function trim(c: ConversationCustomerCard): ConversationCustomerCard {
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

  function profile(row: { c: ConversationSummary; phone: string }) {
    const { id, name } = row.c.customer;
    const n = w.caseOf(row.c.id);
    const past = countOf(n);
    const back = n === BIG_CUSTOMER ? 14 : 0;
    const hide = w.lacks("customer.phone.read");
    return {
      id,
      rootId: id,
      code: `KH${String(9_000 + n)}`,
      fullName: name,
      lifecycle: "customer",
      stats: {
        orderCount: past,
        deliveredCount: past - back,
        returnedCount: back,
        totalSpent: (past - back) * 409_000,
        returnRateBp: past === 0 ? 0 : Math.round((back * 10_000) / past),
      },
      memberIds: [id],
      identities: phonesOf(n, row).map((value) => ({
        id: uuid(),
        customerId: id,
        kind: "phone",
        value,
        verified: false,
        createdAt: ago(10),
      })),
      addresses: addressesOf(n, row).map((a) =>
        hide ? { ...a, address: { ...a.address, phone: mask(a.address.phone) } } : a,
      ),
      tags: [],
      version: 1,
      createdAt: ago(10),
    };
  }

  /**
   * Lưu đơn, thứ tự kiểm như máy chủ: quyền, khóa chống trùng (cùng thân trả lại đơn cũ, khác thân 422), rồi đơn có
   * conversationId phải đúng khách của hội thoại đó. `create`: tạo đơn thật ở fakeDon.ts.
   */
  function order(body: Record<string, unknown>, key: string, create: () => Reply): Reply {
    if (orderMode === "mat") return { status: 0, drop: true };
    if (w.lacks("order.create")) return err(403, "forbidden");
    const text = JSON.stringify(body);
    const old = made.get(key);
    if (old !== undefined && old.body !== text) return err(422, "idempotency_key_reused");
    if (old === undefined) {
      if (orderMode === "loi") return err(422, "variant_not_for_sale");
      const { conversationId } = body;
      if (typeof conversationId === "string") {
        const row = w.row(conversationId);
        if (row === undefined) return err(404, "not_found");
        if (body.customerId !== row.c.customer.id) return err(422, "conversation_customer_mismatch");
        if (!PEOPLE_ROWS.some((p) => p.id === row.c.customer.id)) {
          const phone = phones.get(row.c.customer.id)?.[0] ?? row.phone;
          PEOPLE_ROWS.push({
            id: row.c.customer.id,
            code: `KH${String(9_000 + w.caseOf(conversationId))}`,
            name: row.c.customer.name,
            phone,
            address: { name: row.c.customer.name, phone, line: "" },
            delivered: 0,
            returned: 0,
          });
        }
      }
      const r = create();
      if (r.status >= 300) return r;
      if (key !== "") made.set(key, { body: text, reply: r });
      if (typeof conversationId === "string") w.signal("conversation.changed", conversationId);
      return shaped(r);
    }
    return shaped(old.reply);
  }
  const shaped = (r: Reply): Reply =>
    orderMode === "dut" ? { ...r, drop: true } : orderMode === "cham" ? { ...r, wait: 4_000 } : r;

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
    const contextOf = /^\/conversations\/([^/]+)\/order-context$/u.exec(path)?.[1];
    if (contextOf !== undefined) {
      if (contextMode === "loi") return err(500, "internal");
      const at = w.row(contextOf);
      if (at === undefined) return err(404, "not_found");
      const n = w.caseOf(contextOf);
      const body = {
        channelAccountId: at.c.pageId,
        conversationId: contextOf,
        ...(n === NO_CUSTOMER ? {} : { customerId: at.c.customer.id }),
        sellerId: "0195f3b2-0092-7000-8000-000000000001",
        trafficSourceId: at.c.pageId.endsWith("3") ? null : (SOURCE_ROWS[0]?.id ?? null),
      };
      return contextMode === "cham" ? { ...ok(body), wait: 3_000 } : ok(body);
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
    const customer =
      /^\/customers\/(0195f3b2-0085-[0-9a-f-]+)(?:\/(calls|identities|do-not-contact|addresses))?$/u.exec(path);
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
      case "addresses": {
        if (w.lacks("customer.write")) return err(403, "forbidden");
        if (addressMode === "loi") return err(500, "internal");
        const a = body.address as AddressInput | undefined;
        if (a === undefined || [a.name, a.line, a.provinceCode, a.wardCode].some((x) => x === ""))
          return err(422, "invalid_input");
        if (!/^\+?\d{8,15}$/u.test(a.phone)) return err(422, "invalid_phone");
        const list = addressesOf(w.caseOf(row.c.id), row);
        list.push(addressRow(id, list.length === 0, a.name, a.phone, a.line, a.provinceCode, a.wardCode));
        return ok(profile(row), 201);
      }
      case "do-not-contact":
        noContact.set(id, body.on === true);
        w.signal("conversation.changed", row.c.id);
        return { status: 204 };
      default:
        return w.lacks("customer.detail") ? err(403, "forbidden") : ok(profile(row));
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
    order,
    /** don, nen, dchi: cách trả lời lúc lưu đơn, đọc nền đơn, thêm địa chỉ. */
    control(key: string, value: string) {
      if (key === "don") orderMode = (["cham", "dut", "mat", "loi"] as const).find((m) => m === value) ?? "tot";
      if (key === "nen") contextMode = (["cham", "loi"] as const).find((m) => m === value) ?? "tot";
      if (key === "dchi") addressMode = value === "loi" ? "loi" : "tot";
    },
    /** Đã tạo mấy đơn, mấy địa chỉ: để bấm thử đếm. */
    counts: () => ({ orders: made.size, addresses: Object.fromEntries([...addresses].map(([k, v]) => [k, v.length])) }),
    reset() {
      phones.clear();
      noContact.clear();
      calls.clear();
      reminders.clear();
      addresses.clear();
      made.clear();
    },
  };
}
