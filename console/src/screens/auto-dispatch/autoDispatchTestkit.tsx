// API giả (fetch) cho test vitest của màn Tự gửi hãng (Task 580). Chỉ test nhập tệp này.
import { vi } from "vitest";
import type {
  AutoDispatchBreakerList,
  AutoDispatchChange,
  AutoDispatchSettings,
  AutoDispatchShadowReport,
  Grant,
  Me,
} from "../../api";
import { NOT_FOUND, bodyOf, renderScreens, reply, type Write } from "../../app/screenTestkit";
import { screens } from "./route";

export const grantsOf = (...perms: string[]): Grant[] =>
  perms.map((permission) => ({ permission, scope: { type: "all", id: "" } }));
export const MANAGER = ["fulfillment.auto_dispatch.manage"];
export const OWNER = [...MANAGER, "fulfillment.auto_dispatch.go_live"];

const p = (key: string, label: string, unit: string, min: number, max: number, def: number) => ({
  key,
  label,
  unit,
  min,
  max,
  default: def,
});

export function defaults(): AutoDispatchSettings {
  return {
    catalog: [
      {
        code: "K1",
        group: "Khách",
        level: "block",
        title: "Khách hay hoàn hàng",
        params: [
          p("rateBp", "Tỷ lệ hoàn từ", "bp", 1, 10000, 2500),
          p("minFinished", "Số đơn tối thiểu", "đơn", 1, 50, 2),
        ],
      },
      { code: "K3", group: "Khách", level: "block", title: "Khách có thẻ chặn", params: [] },
      {
        code: "D1",
        group: "Đơn",
        level: "block",
        title: "Tiền thu hộ quá ngưỡng",
        params: [p("codAmount", "Tiền thu hộ trên", "đ", 0, 100000000, 1500000)],
      },
    ],
    enabled: false,
    shadow: true,
    carriers: { viettelpost: true },
    channels: { web: true },
    holdMinutes: 45,
    prepaidHoldMinutes: 15,
    batchEveryMinutes: 30,
    workStartMinute: 480,
    workEndMinute: 1200,
    workOnSunday: false,
    cutoffMinute: null,
    blockTags: ["Bom hàng", "Không gửi tự động"],
    trustTags: ["Khách quen"],
    rules: {
      K1: { enabled: true, params: { rateBp: 2500, minFinished: 2 } },
      K3: { enabled: true, params: {} },
      D1: { enabled: true, params: { codAmount: 1500000 } },
    },
    version: 0,
  };
}

const zeroDay = { date: "", matchSend: 0, matchHold: 0, wrongSend: 0, overHold: 0, pending: 0, resolved: 0 };

export function emptyShadow(): AutoDispatchShadowReport {
  return {
    days: [],
    total: zeroDay,
    overHoldRules: [],
    sentHours: [],
    ready: false,
    notReadyReasons: ["mới có 0 ngày có đơn, cần ≥ 7 ngày"],
    requiredMatchRateBp: 9800,
    requiredDays: 7,
    requiredResolved: 30,
  };
}

export interface Fake {
  grants: Grant[];
  settings: AutoDispatchSettings;
  changes: AutoDispatchChange[];
  shadow: AutoDispatchShadowReport;
  breakers: AutoDispatchBreakerList;
  /** Mã trả về của GET cầu dao (mặc định 200). */
  breakersStatus: number;
  replies: { status: number; body: unknown }[];
  writes: Write[];
}

export function installFake(): Fake {
  const fake: Fake = {
    grants: grantsOf(...MANAGER),
    settings: defaults(),
    changes: [],
    shadow: emptyShadow(),
    breakers: { items: [], threshold: 3, openForMinutes: 10 },
    breakersStatus: 200,
    replies: [],
    writes: [],
  };
  const handle = async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    if (req.method === "GET") {
      if (url.pathname === "/api/v1/me")
        return reply({ userId: "u1", email: "a@elimaz.vn", grants: fake.grants } satisfies Me);
      if (url.pathname === "/api/v1/fulfillment-auto-dispatch/settings") return reply(fake.settings);
      if (url.pathname === "/api/v1/fulfillment-auto-dispatch/breakers")
        return fake.breakersStatus === 200
          ? reply(fake.breakers)
          : reply({ error: "internal", request_id: "t" }, fake.breakersStatus);
      if (url.pathname === "/api/v1/fulfillment-auto-dispatch/shadow-report") return reply(fake.shadow);
      if (url.pathname === "/api/v1/fulfillment-auto-dispatch/changes") {
        const before = Number(url.searchParams.get("beforeVersion") ?? "0");
        const rows = fake.changes.filter((c) => before === 0 || c.versionAfter < before);
        const page = rows.slice(0, 1);
        const next = rows.length > 1 ? page[0]?.versionAfter : undefined;
        return reply({ items: page, ...(next === undefined ? {} : { nextBeforeVersion: next }) });
      }
      return reply(NOT_FOUND, 404);
    }
    fake.writes.push({
      method: req.method,
      path: url.pathname,
      key: req.headers.get("Idempotency-Key"),
      body: await bodyOf(req),
    });
    const next = fake.replies.shift();
    if (next !== undefined) return reply(next.body, next.status);
    const reset = /\/breakers\/([^/]+)\/reset$/.exec(url.pathname);
    if (reset !== null) {
      const closed = { carrierKey: decodeURIComponent(reset[1] ?? ""), status: "closed" as const, failures: 0 };
      fake.breakers = {
        ...fake.breakers,
        items: fake.breakers.items.map((b) => (b.carrierKey === closed.carrierKey ? closed : b)),
      };
      return reply(closed);
    }
    return reply({ ...fake.settings, version: fake.settings.version + 1 });
  };
  vi.stubGlobal("fetch", vi.fn(handle));
  return fake;
}

export const renderAt = (path: string) => renderScreens(screens, path);
