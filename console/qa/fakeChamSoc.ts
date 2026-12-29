// Máy chủ giả của Chăm sóc khách (/api/v1/care/…, /customers/{id}/care), luật theo docs/plan/cham-soc-khach.md đợt 1. Khách, đơn lấy từ
// fakeKhach.ts, fakeDon.ts nên bấm mở là có thật trong bản giả. Thêm ?thu= trên đường link để xem ca khó:
// trong (0 việc), mot (1 việc), loi (không tải được), xung-dot (người khác vừa làm xong lúc bấm Lưu).
import type {
  CareCounts,
  CareCustomer,
  CareKind,
  CareProfile,
  CareReason,
  CareResult,
  CareResultRequest,
  CareRule,
  CareTask,
  CareTaskDetail,
  CustomerListItem,
  CustomerPurchase,
} from "../src/api/index.ts";
import {
  MAX_RETRY,
  daysError,
  groupOf,
  reasonError,
  sortTasks,
  vnDay,
  vnDayEnd,
} from "../src/screens/khach/cham-soc/careRules.ts";
import { fold } from "./fakeDon.ts";
import { khachGia } from "./fakeKhach.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
type Row = CareTask & { status: "open" | "done" };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ME = { id: "0195f3b2-0000-7000-8000-000000000001", name: "Quyên" };
const OTHERS = [
  { id: "0195f3b2-0000-7000-8000-000000000002", name: "Linh" },
  { id: "0195f3b2-0000-7000-8000-000000000003", name: "Hà" },
];
const iso = (ms: number) => new Date(ms).toISOString();
let seq = 0;
const newId = (kind: string) => `0195f3b2-00c${kind}-7000-8000-${(++seq).toString(16).padStart(12, "0")}`;

const HINT: Readonly<Record<CareKind, string>> = {
  ask: "Cảm ơn chị đã mua. Hỏi áo mặc có vừa không, chất vải có ưng không. Nếu chật hay rộng, báo shop đổi size.",
  returned: "Xin lỗi vì đơn chưa tới tay. Hỏi lý do không nhận, có cần gửi lại hay đổi mẫu khác không.",
  unhappy: "Xin lỗi trước, hỏi rõ chỗ chưa ưng. Đưa cách xử lý: đổi size, đổi mẫu hoặc trả hàng.",
  second: "Hỏi áo đã mua mặc thế nào, rồi giới thiệu một, hai mẫu cùng kiểu, cùng size.",
  winback: "Hỏi thăm, báo shop vừa có mẫu mới hợp với món khách từng mua.",
  vip: "Cảm ơn khách đã mua nhiều. Mời xem mẫu mới trước, hỏi khách có cần tặng mã không.",
  sell: "Giới thiệu mẫu hợp với món khách từng mua.",
  other: "",
};

const reasons: CareReason[] = [
  { id: "hai-long", name: "Hài lòng", happy: true, active: true },
  { id: "chat-rong", name: "Chật, rộng", happy: false, active: true },
  { id: "chat-vai", name: "Chất không ưng", happy: false, active: true },
  { id: "hang-loi", name: "Hàng lỗi", happy: false, active: true },
  { id: "doi-tra", name: "Muốn đổi, trả", happy: false, active: true },
  { id: "khac", name: "Khác", happy: true, active: true },
];
const ASK_RETURN = ["chat-rong", "hang-loi", "doi-tra"];

let weeklyMax = 2;
const rules: Omit<CareRule, "openCount">[] = [
  { key: "ask", enabled: true, days: 3, hint: HINT.ask },
  { key: "returned", enabled: true, days: 1, hint: HINT.returned },
  { key: "unhappy", enabled: true, days: 1, hint: HINT.unhappy },
  { key: "second", enabled: false, days: 30, hint: HINT.second },
  { key: "winback", enabled: false, days: 45, hint: HINT.winback },
  { key: "vip", enabled: false, days: 45, hint: HINT.vip },
];

let tasks: Row[] = [];
let history: CareResult[] = [];
export const flags = new Map<string, { doNotContact: boolean; noAds: boolean }>();
const wrong = new Set<string>();
/** Trả mọi thứ về như trước khi lưu một kết quả, để sửa kết quả trong ngày. */
const undo = new Map<string, () => void>();

export function customers(): CustomerListItem[] {
  const all: CustomerListItem[] = [];
  let cursor: string | undefined;
  do {
    const url = new URL("http://gia/api/v1/customers?limit=100");
    if (cursor !== undefined) url.searchParams.set("cursor", cursor);
    const page = khachGia("GET", url, {})?.body as { items: CustomerListItem[]; nextCursor?: string };
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== undefined && all.length < 200);
  return all;
}

const personOf = (id: string) => customers().find((c) => c.id === id);

export function card(c: CustomerListItem): CareCustomer {
  const phone = c.phones[0];
  return {
    id: c.id,
    code: c.code,
    name: c.fullName,
    ...(phone === undefined ? {} : { phone }),
    ...(wrong.has(c.id) ? { wrongPhone: true } : {}),
  };
}

function orderOf(c: CustomerListItem, returned: boolean, at: number): CareTask["order"] {
  const url = new URL(`http://gia/api/v1/customers/${c.id}/purchases?limit=10&type=sale`);
  const list = (khachGia("GET", url, {})?.body as { items?: CustomerPurchase[] } | undefined)?.items ?? [];
  const first = list[0];
  if (first === undefined) return undefined;
  return {
    id: first.orderId,
    code: first.orderCode,
    item: first.productName,
    moreItems: list.filter((x) => x.orderCode === first.orderCode).length - 1,
    at: iso(at),
    returned,
  };
}

function past(
  c: CareCustomer,
  at: number,
  more: Pick<CareResult, "contact" | "method"> & Partial<CareResult>,
  by = OTHERS[0] ?? ME,
): CareResult {
  return { id: newId("2"), customer: c, byId: by.id, byName: by.name, at: iso(at), editable: false, ...more };
}

function seed() {
  const now = Date.now();
  const list = customers().filter((c) => c.stats.deliveredCount > 0);
  const kindAt = (i: number): CareKind =>
    i % 13 === 4 ? "unhappy" : i % 9 === 2 ? "returned" : i % 17 === 8 ? "other" : "ask";
  // 60 việc: 9 quá hạn, 26 hôm nay, 25 trong 7 ngày tới.
  tasks = list.slice(0, 60).map((c, i): Row => {
    const kind = kindAt(i);
    const day = i < 9 ? -1 - (i % 3) : i < 35 ? 0 : 1 + (i % 6);
    const missed = i % 7 === 3 ? 1 + (i % 2) : 0;
    const who = card(c);
    // Một khách không SĐT, một khách SĐT sai.
    if (i === 11) delete who.phone;
    if (i === 14) {
      wrong.add(c.id);
      who.wrongPhone = true;
    }
    const order = kind === "other" ? undefined : orderOf(c, kind === "returned", now - (i < 35 ? 3 : 1) * DAY);
    const last =
      missed > 0
        ? past(who, now - DAY, { contact: "no_answer", method: "call", kind }, OTHERS[i % 2])
        : kind === "unhappy"
          ? past(
              who,
              now - 5 * HOUR,
              {
                contact: "reached",
                method: "call",
                kind: "ask",
                reasonId: "chat-rong",
                reasonName: "Chật, rộng",
                happy: false,
                note: "Vai hơi chật, khách muốn lên một size",
              },
              OTHERS[1],
            )
          : undefined;
    if (last !== undefined) history.push(last);
    return {
      id: newId("1"),
      kind,
      customer: who,
      ...(order === undefined ? {} : { order }),
      ...(kind === "other" ? { note: "Khách dặn báo khi có màu be size M" } : {}),
      ...(kind === "unhappy" && last?.note !== undefined ? { note: last.note } : {}),
      dueAt: iso(vnDayEnd(now, day)),
      allDay: true,
      missed,
      ...(i % 4 === 1
        ? { chat: { id: "demo", openUntil: iso(now + (i === 9 ? 0.02 : 1 + (i % 5) * 3) * HOUR) } }
        : i % 4 === 2
          ? { chat: { id: "demo" } }
          : {}),
      ...(last === undefined ? {} : { last }),
      status: "open",
    };
  });
  const NOTES = ["Khách khen vải mát", "Gọi lại sau 18h", "", "Khách hỏi mẫu quần cùng màu", ""];
  const CONTACT_MIX = ["reached", "reached", "no_answer", "reached", "callback", "wrong_number"] as const;
  history.push(
    ...Array.from({ length: 170 }, (_, i): CareResult => {
      const c = list[(i * 7) % list.length] ?? list[0];
      if (c === undefined) throw new Error("dữ liệu giả không có khách");
      const contact = CONTACT_MIX[i % CONTACT_MIX.length] ?? "reached";
      const r = contact === "reached" ? reasons[[0, 0, 1, 0, 2, 4][i % 6] ?? 0] : undefined;
      const note = NOTES[i % NOTES.length] ?? "";
      return past(
        card(c),
        now - (1 + i * 0.4) * DAY,
        {
          contact,
          method: i % 5 === 1 ? "message" : i % 23 === 7 ? "visit" : "call",
          kind: i % 6 === 5 ? "returned" : "ask",
          ...(r === undefined ? {} : { reasonId: r.id, reasonName: r.name, happy: r.happy }),
          ...(note === "" ? {} : { note }),
          ...(contact === "callback" ? { callbackAt: iso(now - i * 0.4 * DAY) } : {}),
        },
        OTHERS[i % 2],
      );
    }),
  );
}

const ok = (body: unknown): Reply => ({ status: 200, body });
const fail = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia-cs-0" } });
const open = () => tasks.filter((t) => t.status === "open");
function publicTask(t: Row): CareTask {
  const rest: CareTask & { status?: string } = { ...t };
  delete rest.status;
  return rest;
}
const str = (v: unknown) => (typeof v === "string" ? v : "");

function countsOf(rows: readonly Row[], now: number): CareCounts {
  const n: CareCounts = { overdue: 0, today: 0, week: 0 };
  for (const t of rows) {
    const g = groupOf(t, now);
    if (g !== undefined) n[g]++;
  }
  return n;
}

export function page<T>(rows: readonly T[], q: URLSearchParams) {
  const limit = Number(q.get("limit") ?? "50");
  const from = Number(q.get("cursor") ?? "0");
  return {
    items: rows.slice(from, from + limit),
    ...(from + limit < rows.length ? { nextCursor: String(from + limit) } : {}),
  };
}

function detail(t: Row): CareTaskDetail {
  const c = personOf(t.customer.id);
  const rule = rules.find((r) => r.key === t.kind);
  return {
    ...t,
    hint: rule?.hint ?? HINT[t.kind],
    stats: { deliveredCount: c?.stats.deliveredCount ?? 0, returnedCount: c?.stats.returnedCount ?? 0 },
    recent: historyOf(t.customer.id).slice(0, 3),
    viewers: open().indexOf(t) === 1 ? ["Linh"] : [],
    otherOpen: open().filter((x) => x.id !== t.id && x.customer.id === t.customer.id).length,
  };
}

const historyOf = (customerId?: string) =>
  history
    .filter((h) => customerId === undefined || h.customer.id === customerId)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

function save(b: CareResultRequest, at = Date.now()): Reply {
  const now = Date.now();
  const t = b.taskId === undefined ? undefined : tasks.find((x) => x.id === b.taskId);
  if (b.taskId !== undefined && t === undefined) return fail(404, "not_found");
  if (t?.status === "done") return fail(409, "already_processed");
  const c = personOf(b.customerId);
  if (c === undefined) return fail(404, "not_found");
  const reason = b.contact === "reached" ? reasons.find((r) => r.id === b.reasonId) : undefined;
  if (b.contact === "reached" && reason === undefined) return fail(422, "invalid_input");
  if (b.contact === "callback" && !(Date.parse(b.callbackAt ?? "") > now)) return fail(422, "invalid_input");

  const before = {
    tasks: structuredClone(tasks.filter((x) => x.customer.id === c.id)),
    wrong: wrong.has(c.id),
    flags: flags.get(c.id),
  };
  if (b.contact === "wrong_number") wrong.add(c.id);
  else if (b.contact === "reached" && b.method === "call") wrong.delete(c.id);
  const who = card(c);
  for (const x of tasks) if (x.customer.id === c.id) x.customer = who;
  const result: CareResult = {
    id: newId("2"),
    customer: who,
    ...(t === undefined ? {} : { taskId: t.id, missed: t.missed, kind: t.kind }),
    ...(t?.order === undefined ? {} : { orderCode: t.order.code }),
    contact: b.contact,
    method: b.method,
    ...(reason === undefined ? {} : { reasonId: reason.id, reasonName: reason.name, happy: reason.happy }),
    ...(b.callbackAt === undefined ? {} : { callbackAt: b.callbackAt }),
    ...(b.note === undefined ? {} : { note: b.note }),
    byId: ME.id,
    byName: ME.name,
    at: iso(at),
    editable: true,
  };
  history.push(result);

  const again = (due: number, allDay: boolean) => {
    if (t !== undefined) Object.assign(t, { dueAt: iso(due), allDay });
  };
  const add = (k: CareKind, due: number, allDay: boolean, note = b.note) => {
    if (flags.get(c.id)?.doNotContact === true) return;
    tasks.push({
      id: newId("1"),
      kind: k,
      customer: who,
      ...(t?.order === undefined ? {} : { order: t.order }),
      ...(note === undefined ? {} : { note }),
      dueAt: iso(due),
      allDay,
      missed: 0,
      ...(t?.chat === undefined ? {} : { chat: t.chat }),
      last: result,
      status: "open",
    });
  };
  if (t !== undefined) Object.assign(t, { status: "done", last: result });
  if (b.contact === "callback") {
    if (t === undefined) add("other", Date.parse(b.callbackAt ?? ""), false);
    else {
      again(Date.parse(b.callbackAt ?? ""), false);
      t.status = "open";
    }
  } else if (b.contact === "no_answer" && t !== undefined && t.missed < MAX_RETRY) {
    t.missed++;
    t.status = "open";
    again(vnDayEnd(now, 1), true);
  } else if (reason?.happy === false) {
    if (t?.kind === "unhappy") {
      t.status = "open";
      again(vnDayEnd(now, 1), true);
    } else if (!open().some((x) => x.kind === "unhappy" && x.customer.id === c.id)) add("unhappy", vnDayEnd(now), true);
  } else if (b.contact === "declined") {
    flags.set(c.id, { doNotContact: true, noAds: true });
    for (const x of open()) if (x.customer.id === c.id) x.status = "done";
  }
  undo.set(result.id, () => {
    // Chỉ việc của khách này: kết quả đã lưu của khách khác giữ nguyên.
    tasks = [...tasks.filter((x) => x.customer.id !== c.id), ...before.tasks];
    if (before.wrong) wrong.add(c.id);
    else wrong.delete(c.id);
    if (before.flags === undefined) flags.delete(c.id);
    else flags.set(c.id, before.flags);
    history = history.filter((h) => h.id !== result.id);
  });
  return ok({
    result,
    askReturn: reason !== undefined && ASK_RETURN.includes(reason.id) && t?.order?.returned === false,
  });
}

const profile = (id: string): CareProfile => ({
  ...(flags.get(id) ?? { doNotContact: false, noAds: false }),
  wrongPhone: wrong.has(id),
  openTasks: sortTasks(
    open().filter((t) => t.customer.id === id),
    Date.now(),
  ).map(publicTask),
});

const ruleRow = (r: (typeof rules)[number]): CareRule => ({
  ...r,
  openCount: open().filter((t) => t.kind === r.key).length,
});

/** Kịch bản VIP đang bật thì chưa xóa được nhóm VIP. */
export const vipRuleOn = () => rules.some((r) => r.key === "vip" && r.enabled);

/** Việc mời mua do đợt 2 sinh ra (báo mã, báo hàng về); khách đang có thì thêm vẫn được, như nhân viên tự thêm. */
export function addSell(c: CustomerListItem, note: string) {
  if (tasks.length === 0 && history.length === 0) seed();
  tasks.push({
    id: newId("1"),
    kind: "sell",
    customer: card(c),
    note,
    dueAt: iso(vnDayEnd(Date.now())),
    allDay: true,
    missed: 0,
    status: "open",
  });
}

const SEEN = new Map<string, Reply>();

/** undefined: đường khác. */
export function chamSocGia(
  method: string,
  url: URL,
  body: Obj,
  idem: string | undefined,
  referer: string | undefined,
): Reply | undefined {
  const path = url.pathname.replace(/^\/api\/v1/u, "");
  if (!/^\/(care\/|customers\/[^/]+\/care(-flags)?$)/u.test(path)) return undefined;
  if (tasks.length === 0 && history.length === 0) seed();
  const trial = new URL(referer ?? "/", "http://gia").searchParams.get("thu") ?? "";
  if (method === "GET") return get(path, url.searchParams, trial);
  const key = idem === undefined ? undefined : `${path} ${idem}`;
  const seen = key === undefined ? undefined : SEEN.get(key);
  if (seen !== undefined) return seen;
  const r = write(path, body, trial);
  if (key !== undefined) SEEN.set(key, structuredClone(r));
  return r;
}

function get(path: string, q: URLSearchParams, trial: string): Reply {
  const now = Date.now();
  const rows = trial === "trong" ? [] : trial === "mot" ? open().slice(0, 1) : open();
  if (path === "/care/tasks/count") return ok(countsOf(rows, now));
  if (path === "/care/tasks") {
    if (trial === "loi") return fail(500, "internal");
    const text = fold(str(q.get("q")));
    const digits = text.replace(/\D/gu, "");
    const found = rows.filter(
      (t) =>
        (q.get("kind") === null || t.kind === q.get("kind")) &&
        (q.get("by") === null || t.last?.byId === q.get("by")) &&
        (text === "" ||
          fold(t.customer.name).includes(text) ||
          (digits.length >= 3 && (t.customer.phone ?? "").includes(digits))),
    );
    return ok({ ...page(sortTasks(found, now).map(publicTask), q), counts: countsOf(found, now) });
  }
  if (path === "/care/staff") return ok({ items: [ME, ...OTHERS] });
  const one = /^\/care\/tasks\/([^/]+)$/u.exec(path)?.[1];
  if (one !== undefined) {
    const t = tasks.find((x) => x.id === one);
    return t === undefined ? fail(404, "not_found") : ok(detail(t));
  }
  if (path === "/care/history") {
    const has = (k: string, v: string | undefined) => q.get(k) === null || q.get(k) === v;
    const at = (k: string) => Date.parse(q.get(k) ?? "");
    const phone = str(q.get("q")).replace(/\D/gu, "");
    const found = historyOf(q.get("customerId") ?? undefined).filter(
      (h) =>
        has("contact", h.contact) &&
        has("method", h.method) &&
        has("reasonId", h.reasonId) &&
        (q.get("code") === null || h.customer.code.toLowerCase() === str(q.get("code")).toLowerCase()) &&
        (phone === "" || (h.customer.phone ?? "").includes(phone)) &&
        !(Date.parse(h.at) < at("createdFrom")) &&
        !(Date.parse(h.at) >= at("createdTo")),
    );
    return ok(page(found, q));
  }
  if (path === "/care/rules") return ok({ weeklyMax, items: rules.map(ruleRow) });
  const previewed = /^\/care\/rules\/([^/]+)\/preview$/u.exec(path)?.[1];
  if (previewed !== undefined) {
    const days = Number(q.get("days") ?? "1");
    const base = { ask: 41, returned: 6, unhappy: 5, second: 330, winback: 420, vip: 60 }[previewed] ?? 0;
    return ok({ perWeek: base > 100 ? Math.round(base / Math.max(days, 7)) : base });
  }
  if (path === "/care/reasons") return ok({ items: reasons });
  const customer = /^\/customers\/([^/]+)\/care$/u.exec(path)?.[1];
  return customer === undefined ? fail(404, "not_found") : ok(profile(customer));
}

function write(path: string, body: Obj, trial: string): Reply {
  const now = Date.now();
  // Đường có id: /care/results/{id}, /care/rules/{key}, /care/reasons/{id}, /customers/{id}/care-flags.
  const [, group = "", kind = "", id = "", tail = ""] = path.split("/");
  switch (group === "customers" ? "flags" : tail === "" ? kind + (id === "" ? "" : "/id") : tail) {
    case "presence":
      return { status: 204, body: undefined };
    case "tasks": {
      const c = personOf(str(body.customerId));
      const due = Date.parse(`${str(body.dueDay)}T23:59:00+07:00`);
      if (c === undefined || !(due >= vnDay(now))) return fail(422, "invalid_input");
      const f = flags.get(c.id);
      if (f?.doNotContact === true) return fail(409, "customer_do_not_contact");
      if (f?.noAds === true && ["sell", "second", "winback", "vip"].includes(str(body.kind)))
        return fail(409, "customer_no_ads");
      if (body.kind !== "other" && open().some((t) => t.customer.id === c.id && t.kind === body.kind))
        return fail(409, "care_task_exists");
      const note = str(body.note);
      const t: Row = {
        id: newId("1"),
        kind: body.kind as CareKind,
        customer: card(c),
        ...(note === "" ? {} : { note }),
        dueAt: iso(due),
        allDay: true,
        missed: 0,
        status: "open",
      };
      tasks.push(t);
      return ok(publicTask(t));
    }
    case "results": {
      const b = body as unknown as CareResultRequest;
      const t = tasks.find((x) => x.id === b.taskId);
      if (trial === "xung-dot" && t?.status === "open") {
        const last = past(
          t.customer,
          now - 3 * 60_000,
          {
            contact: "reached",
            method: "call",
            kind: t.kind,
            reasonId: "hai-long",
            reasonName: "Hài lòng",
            happy: true,
          },
          OTHERS[0],
        );
        history.push(last);
        Object.assign(t, { status: "done", last });
      }
      return save(b);
    }
    case "results/id": {
      const old = history.find((h) => h.id === id);
      const back = undo.get(id);
      if (old === undefined || back === undefined) return fail(404, "not_found");
      back();
      return save(body as unknown as CareResultRequest, Date.parse(old.at));
    }
    case "rules/id": {
      const r = rules.find((x) => x.key === id);
      if (r === undefined || daysError(String(body.days)) !== undefined) return fail(422, "invalid_input");
      Object.assign(r, {
        enabled: r.key === "unhappy" || body.enabled === true,
        days: body.days,
        hint: str(body.hint),
      });
      if (!r.enabled && body.closeOpen === true) for (const t of open()) if (t.kind === r.key) t.status = "done";
      return ok({ weeklyMax, items: rules.map(ruleRow) });
    }
    case "weekly-max":
      weeklyMax = Number(body.weeklyMax);
      return ok({ weeklyMax, items: rules.map(ruleRow) });
    case "reasons":
    case "reasons/id": {
      if (reasonError(str(body.name), reasons, id) !== undefined) return fail(409, "already_exists");
      const next = { name: str(body.name).trim(), happy: body.happy === true, active: body.active !== false };
      const at = reasons.find((r) => r.id === id);
      if (at !== undefined) return ok(Object.assign(at, next));
      const made = { id: newId("3"), ...next };
      reasons.push(made);
      return ok(made);
    }
    case "reason-order": {
      const ids = body.ids as string[];
      reasons.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      return ok({ items: reasons });
    }
    case "flags":
      flags.set(kind, { doNotContact: body.doNotContact === true, noAds: body.noAds === true });
      for (const t of open())
        if (
          t.customer.id === kind &&
          (body.doNotContact === true || (body.noAds === true && ["sell", "second", "winback", "vip"].includes(t.kind)))
        )
          t.status = "done";
      return ok(profile(kind));
    default:
      return fail(404, "not_found");
  }
}
