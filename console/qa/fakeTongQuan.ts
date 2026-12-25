// Dữ liệu giả của màn Tổng quan cho dev:gia (plan docs/plan/ky-thuat/tong-quan-man-hinh.md). Số bịa, tất định: 120 ngày,
// 3 kênh, ngày cách đây 3 hôm cao gấp 10, cách đây 40–46 hôm không có đơn.
// Thử ca khó bằng tham số trên địa chỉ TRANG (đọc qua Referer), ghép nhiều ca bằng dấu phẩy:
//   ?thu=rong (kỳ này 0 đơn) · moi (kỳ trước 0 đơn) · giam (giảm so kỳ trước) · ty (số hàng tỷ) · cham (đang tải)
//   loi-doanh-thu (khối lỗi 500) · loi-bieu-do (chỉ biểu đồ lỗi: mọi kỳ dài hơn một ngày, bảng để Hôm nay) · bo-report.sales.read, bo-order.read… (thiếu quyền)
import type { FakeResult } from "./fakeApi.ts";

interface Trio {
  revenue: number;
  orders: number;
  items: number;
}

const CHANNELS = [
  { channel: "manual", perDay: 34 },
  { channel: "facebook", perDay: 21 },
  { channel: "web", perDay: 8 },
] as const;

const DAY_MS = 86_400_000;
const vnDay = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
const zero = (): Trio => ({ revenue: 0, orders: 0, items: 0 });
const add = (a: Trio, b: Trio): Trio => ({
  revenue: a.revenue + b.revenue,
  orders: a.orders + b.orders,
  items: a.items + b.items,
});

/** Số của một kênh trong một ngày; `ago` là số ngày trước hôm nay. */
function dayOf(date: string, today: string, channel: number): Trio {
  const ago = Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS);
  const c = CHANNELS[channel];
  if (c === undefined || ago < 0 || ago >= 120 || (ago >= 40 && ago <= 46)) return zero();
  const wave = 0.7 + (((ago * 37 + channel * 11) % 13) / 13) * 0.7;
  const orders = Math.round(c.perDay * wave) * (ago === 3 ? 10 : 1);
  return {
    orders,
    revenue: orders * (389_000 + ((ago * 7 + channel * 5) % 9) * 21_000),
    items: orders + Math.round(orders * (0.2 + ((ago + channel) % 5) / 10)),
  };
}

function datesOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += DAY_MS) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

function overview(url: URL, cases: ReadonlySet<string>) {
  const today = vnDay(Date.now());
  const from = url.searchParams.get("from") ?? today;
  const to = url.searchParams.get("to") ?? today;
  const dates = datesOf(from, to);
  const before = dates.map((d) => new Date(Date.parse(d) - dates.length * DAY_MS).toISOString().slice(0, 10));
  const times = cases.has("ty") ? 10_000 : 1;
  const scale = (t: Trio, k: number): Trio => ({
    revenue: Math.round(t.revenue * k) * times,
    orders: Math.round(t.orders * k),
    items: Math.round(t.items * k),
  });
  const nowK = cases.has("rong") ? 0 : cases.has("giam") ? 0.4 : 1;
  const prevK = cases.has("moi") ? 0 : 1;
  const channels = CHANNELS.map(({ channel }, i) => {
    const sumOf = (list: readonly string[]) => list.reduce((s, d) => add(s, dayOf(d, today, i)), zero());
    return { channel, now: scale(sumOf(dates), nowK), previous: scale(sumOf(before), prevK) };
  });
  return {
    from,
    to,
    total: {
      now: channels.reduce((s, c) => add(s, c.now), zero()),
      previous: channels.reduce((s, c) => add(s, c.previous), zero()),
    },
    channels,
    days: dates.flatMap((date) =>
      CHANNELS.flatMap(({ channel }, i) => {
        const t = scale(dayOf(date, today, i), nowK);
        return t.orders === 0 ? [] : [{ date, channel, revenue: t.revenue, orders: t.orders }];
      }),
    ),
  };
}

const STORE = { id: "0195f3b2-0000-7000-8000-000000000071", code: "KHO", name: "Elimaz", status: "active" };

/** Trả lời riêng của Tổng quan; undefined: để API giả chung trả lời. */
export function tongQuanGia(url: URL, referer: string | undefined, base: () => FakeResult): FakeResult | undefined {
  const page = referer === undefined ? undefined : new URL(referer);
  const cases = new Set(page?.searchParams.get("thu")?.split(",") ?? []);
  const path = url.pathname.replace("/api/v1", "");
  if (path === "/me") {
    const me = base();
    const body = me.body as { grants: { permission: string }[] };
    return { ...me, body: { ...body, grants: body.grants.filter((g) => !cases.has(`bo-${g.permission}`)) } };
  }
  if (path === "/inventory/warehouses") {
    // Màn khác vẫn dùng kho của API giả chung.
    return page?.pathname === "/bao-cao/tong-quan" ? { status: 200, body: [STORE] } : undefined;
  }
  const block = path.replace("/gia/tong-quan/", "");
  if (cases.has("cham")) return { status: 0, body: null, hang: true };
  if (cases.has(`loi-${block}`)) return { status: 500, body: { error: "internal", request_id: "qa-tq-500" } };
  if (
    block === "doanh-thu" &&
    cases.has("loi-bieu-do") &&
    url.searchParams.get("from") !== url.searchParams.get("to")
  ) {
    return { status: 500, body: { error: "internal", request_id: "qa-tq-500" } };
  }
  return block === "doanh-thu" ? { status: 200, body: overview(url, cases) } : undefined;
}
