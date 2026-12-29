// Việc gọi lại và đơn chuyển chậm giả cho hồ sơ "thuong" của dev:gia: đơn giao thất bại của fakeDon, có quá hạn, thất bại
// lần 3, việc đã hẹn, tới giờ hẹn. POST /gia/goi-lai: {"nguoikhac": true} lần ghi kế tiếp trả version_conflict;
// {"dong": true} việc kế tiếp vừa bị đóng ở chỗ khác; {"tubao": true} hãng không nhận lệnh giao lại từ CRM.
import type {
  AddressChange,
  CallbackCall,
  CallbackTask,
  Order,
  RecordCallbackOutcomeRequest,
  StuckShipment,
} from "../src/api/index.ts";
import { donGia } from "./fakeDon.ts";
import { ago, errOf, ok, uuid, type Reply } from "./reply.ts";

type Obj = Record<string, unknown>;
const err = errOf("gl");
const ME = { id: "0195f3b2-0000-7000-8000-000000000001", name: "Quyên" };
const REASONS = [
  "Khách không nghe máy",
  "Khách hẹn giao lại ngày khác vì đang đi công tác, chưa rõ ngày về, nhân viên giao hàng đã gọi ba lần trong ngày",
  "Sai địa chỉ",
  "",
];

const get = (path: string) => donGia("GET", new URL(`http://gia/api/v1${path}`), {})?.body;
const orders = (label: string) =>
  (get(`/orders?limit=100&label=${label}`) as { items: { id: string }[] }).items.map(
    (o) => get(`/orders/${o.id}`) as Order,
  );
const shipmentOf = (o: Order) =>
  get(`/shipments/${o.currentShipmentId ?? ""}`) as { trackingCode?: string; carrierAccountId: string };

let tasks: CallbackTask[] | undefined;
const calls = new Map<string, CallbackCall[]>();
const moves = new Map<string, AddressChange>();
const next = { conflict: false, closed: false, manual: false };

function all(): CallbackTask[] {
  tasks ??= orders("delivery_failed").map((o, i): CallbackTask => {
    const failed = 60 - i * 9;
    const booked = i % 3 === 1;
    const track = shipmentOf(o).trackingCode;
    const t: CallbackTask = {
      id: uuid(0x95, i),
      shipmentId: o.currentShipmentId ?? "",
      orderId: o.id,
      orderCode: o.code,
      customerName:
        i === 1 ? "Nguyễn Thị Hoàng Anh Thư Phương Thảo Vy (khách quen ở Đà Nẵng)" : (o.customer?.fullName ?? "Khách"),
      carrierKey: "spx",
      ...(track === undefined ? {} : { trackingCode: track }),
      attemptNo: i === 0 ? 3 : (i % 2) + 1,
      failedReason: REASONS[i % REASONS.length] ?? "",
      failedAt: ago(failed),
      dueAt: ago(failed - 24),
      overdue: failed > 24,
      status: booked ? "in_progress" : "open",
      ...(booked ? { outcome: "reschedule", nextCallAt: i === 1 ? ago(0.5) : ago(-20), assignee: ME } : {}),
      deliveryStats: {
        delivered: i % 4,
        returned: i === 0 ? 4 : 0,
        returnRateBp: i === 0 ? 10_000 : 0,
        risk: i === 0 ? "high" : "none",
      },
      version: 1,
    };
    if (booked || i === 0) {
      calls.set(t.id, [
        {
          id: uuid(0x96, i),
          taskId: t.id,
          attemptNo: i === 0 ? 2 : t.attemptNo,
          outcome: i === 0 ? "no_answer" : "reschedule",
          note: "Khách bận, nhắn lại sau giờ làm",
          ...(t.nextCallAt === undefined ? {} : { nextCallAt: t.nextCallAt }),
          actor: ME,
          createdAt: ago(5),
        },
      ]);
    }
    return t;
  });
  return tasks;
}

function paged<T>(rows: readonly T[], q: URLSearchParams) {
  const at = Number(q.get("cursor") ?? "0");
  const end = at + Number(q.get("limit") ?? "50");
  return { items: rows.slice(at, end), ...(end < rows.length ? { nextCursor: String(end) } : {}) };
}

const isOpen = (t: CallbackTask) => t.status === "open" || t.status === "in_progress";

function record(t: CallbackTask, b: RecordCallbackOutcomeRequest): Reply {
  if (next.closed) {
    next.closed = false;
    Object.assign(t, { status: "closed", outcome: "delivered", version: t.version + 1 });
  }
  if (!isOpen(t)) return err(409, "invalid_transition");
  if (next.conflict) {
    next.conflict = false;
    t.version++;
  }
  if (b.version !== t.version) return err(409, "version_conflict");
  if (b.outcome === "reschedule" && b.nextCallAt === undefined) return err(422, "invalid_input");
  if (b.outcome === "redeliver_new_address" && b.newAddress === undefined) return err(422, "invalid_input");
  const stays = b.outcome === "no_answer" || b.outcome === "reschedule";
  const manual = b.outcome === "redeliver" && next.manual;
  if (b.outcome === "redeliver_new_address")
    moves.set(t.shipmentId, {
      id: uuid(0x98, moves.size),
      shipmentId: t.shipmentId,
      mode: next.manual ? "manual" : "api",
      status: "pending",
      createdAt: ago(0),
    });
  const note = [manual ? "Nhân viên báo hãng giao lại (hãng không nhận yêu cầu qua API)" : "", b.note ?? ""]
    .filter((x) => x !== "")
    .join(": ");
  Object.assign(t, {
    status: stays ? "in_progress" : "done",
    outcome: b.outcome,
    nextCallAt: stays ? (b.nextCallAt ?? t.nextCallAt) : undefined,
    version: t.version + 1,
  });
  const list = calls.get(t.id) ?? [];
  list.unshift({
    id: uuid(0x97, list.length),
    taskId: t.id,
    attemptNo: t.attemptNo,
    outcome: b.outcome,
    ...(note === "" ? {} : { note }),
    ...(b.nextCallAt === undefined ? {} : { nextCallAt: b.nextCallAt }),
    actor: ME,
    createdAt: ago(0),
  });
  calls.set(t.id, list);
  return ok(t);
}

function stuck(q: URLSearchParams): Reply {
  const rows = (["returning", "delivery_failed", "shipping", "awaiting_pickup"] as const).flatMap((status, k) =>
    orders(status)
      .slice(0, 4)
      .map((o, i): StuckShipment & { carrierAccountId: string } => {
        const s = shipmentOf(o);
        const hours = 190 - k * 40 - i * 3;
        return {
          shipmentId: o.currentShipmentId ?? "",
          orderId: o.id,
          orderCode: o.code,
          carrierKey: "spx",
          carrierAccountId: s.carrierAccountId,
          accountName: "SPX Express",
          ...(s.trackingCode === undefined ? {} : { trackingCode: s.trackingCode }),
          status,
          stuckSince: ago(hours - 24),
          ...(i === 2 ? {} : { lastCarrierEventAt: ago(hours) }),
          ...(i === 1 ? { lastSyncError: "timeout" } : {}),
          hoursSinceUpdate: hours,
        };
      }),
  );
  const hits = rows.filter(
    (s) =>
      (q.get("status") === null || q.get("status") === s.status) &&
      (q.get("carrierAccountId") === null || q.get("carrierAccountId") === s.carrierAccountId),
  );
  return ok(paged(hits, q));
}

export function goiLaiGia(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1", "");
  const q = url.searchParams;
  if (method === "GET" && path === "/shipments/stuck") return stuck(q);
  if (method === "POST" && path === "/gia/goi-lai") {
    if (body.nguoikhac === true) next.conflict = true;
    if (body.dong === true) next.closed = true;
    if (body.tubao === true) next.manual = true;
    return ok({});
  }
  const ship = /^\/shipments\/([^/]+)\/address-changes$/u.exec(path)?.[1];
  if (ship !== undefined && method === "GET") {
    const c = moves.get(ship);
    return ok({ items: c === undefined ? [] : [c] });
  }
  const move = /^\/address-changes\/([^/]+)\/resolve$/u.exec(path)?.[1];
  if (move !== undefined) {
    const c = [...moves.values()].find((x) => x.id === move);
    if (c === undefined) return err(404, "not_found");
    moves.delete(c.shipmentId);
    return ok({ ...c, status: body.result });
  }
  if (!path.startsWith("/callback-tasks")) return undefined;
  if (path === "/callback-tasks") {
    const status = q.get("status");
    const before = q.get("dueBefore");
    const hits = all().filter(
      (t) =>
        (status === null ? isOpen(t) : t.status === status) &&
        (q.get("assignee") !== "me" || t.assignee?.id === ME.id) &&
        (before === null || t.dueAt < before),
    );
    return ok({ ...paged(hits, q), openCount: all().filter(isOpen).length });
  }
  const [, , id, act] = path.split("/");
  const t = all().find((x) => x.id === id);
  if (t === undefined) return err(404, "not_found");
  if (act === "calls") return ok(paged(calls.get(t.id) ?? [], q));
  if (act === "assign") {
    if (!isOpen(t)) return err(409, "invalid_transition");
    const staff = get("/identity/users") as { id: string; displayName: string }[];
    const who = staff.find((s) => s.id === body.assigneeId);
    if (who === undefined) return err(422, "invalid_input");
    Object.assign(t, { assignee: { id: who.id, name: who.displayName }, version: t.version + 1 });
    return ok(t);
  }
  return record(t, body as unknown as RecordCallbackOutcomeRequest);
}
