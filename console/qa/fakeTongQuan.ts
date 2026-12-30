// Dữ liệu giả của màn Tổng quan cho dev:gia (plan docs/plan/ky-thuat/tong-quan-man-hinh.md). Bảng Kênh bán, biểu đồ, khối
// Đơn hàng, Đơn mới đếm từ cùng đơn giả với danh sách đơn (qa/fakeDon.ts), nên bấm số nào cũng ra đúng số đó.
// ?thu=nhieu: bảng và biểu đồ dùng số lớn bịa sẵn (120 ngày, 3 kênh, cách đây 3 hôm cao gấp 10, 40–46 hôm không đơn).
// Thử ca khó bằng tham số trên địa chỉ TRANG (đọc qua Referer), ghép nhiều ca bằng dấu phẩy:
//   ?thu=rong (kỳ này 0 đơn) · moi (kỳ trước 0 đơn) · giam (giảm so kỳ trước) · ty (số hàng tỷ) · cham (đang tải)
//   dai (tên rất dài) · don999 (999 đơn mỗi ô) · chua-gia-von · rong cũng làm trống Đơn mới, Bán chạy, Tồn kho
//   lo (bán lỗ) · thieu-gia-von (vài món chưa có giá vốn)
//   loi-doanh-thu, loi-nhom-trang-thai, loi-don-moi, loi-ban-chay, loi-ton-kho (khối lỗi 500) · loi-bieu-do (chỉ biểu đồ lỗi: mọi kỳ dài hơn một ngày, bảng để Hôm nay) · bo-report.revenue.read, bo-report.best_sellers.read, bo-order.read… (thiếu quyền)
import type { FakeResult } from "./fakeApi.ts";
import { donGia, shipOrders, type Viewer } from "./fakeDon.ts";
import { OTHER } from "./fakeKyChi.ts";
import { SALES } from "./fakeQuay.ts";

interface Trio {
  revenue: number;
  orders: number;
  items: number;
}

const CHANNELS = [
  { channel: "manual", perDay: 34 },
  { channel: "facebook", perDay: 21 },
  { channel: "web", perDay: 8 },
  // Kênh Cửa hàng (kenh-ban.md, việc A8): số cộng từ hóa đơn bán tại quầy giả (qa/fakeQuay.ts). Máy chủ thật có ở việc A9.
  { channel: "store", perDay: 12 },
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

/** Số của một kênh trong một ngày, cộng từ đơn giả. */
function ordersOf(date: string, _today: string, channel: number): Trio {
  const name = CHANNELS[channel]?.channel;
  const orders =
    name === "store"
      ? SALES.map((s) => ({
          at: Date.parse(s.createdAt),
          channel: name,
          revenue: s.grandTotal,
          items: s.lines.reduce((n, l) => n + l.qty, 0),
        }))
      : shipOrders();
  return orders
    .filter((o) => vnDay(o.at) === date && o.channel === name)
    .reduce((s, o) => add(s, { revenue: o.revenue, orders: 1, items: o.items }), zero());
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
  const source = cases.has("nhieu") ? dayOf : ordersOf;
  const times = cases.has("ty") ? 10_000 : 1;
  const scale = (t: Trio, k: number): Trio => ({
    revenue: Math.round(t.revenue * k) * times,
    orders: Math.round(t.orders * k),
    items: Math.round(t.items * k),
  });
  const nowK = cases.has("rong") ? 0 : cases.has("giam") ? 0.4 : 1;
  const prevK = cases.has("moi") ? 0 : 1;
  // Như máy chủ: thiếu quyền giá vốn thì không có khóa profit; chưa món nào có giá vốn thì null.
  const withProfit = (t: Trio) => {
    if (cases.has("bo-catalog.cost.read")) return t;
    if (cases.has("chua-gia-von")) return { ...t, profit: null, missingCost: t.items };
    const cost = t.items * (cases.has("lo") ? 480_000 : 128_000) * times;
    return { ...t, profit: t.revenue - cost, missingCost: cases.has("thieu-gia-von") && t.items > 0 ? 1 : 0 };
  };
  const sums = CHANNELS.map(({ channel }, i) => {
    const sumOf = (list: readonly string[]) => list.reduce((s, d) => add(s, source(d, today, i)), zero());
    return { channel, now: scale(sumOf(dates), nowK), previous: scale(sumOf(before), prevK) };
  });
  const totalOf = (of: "now" | "previous") => {
    const t = withProfit(sums.reduce((s, c) => add(s, c[of]), zero()));
    return "missingCost" in t && cases.has("thieu-gia-von") ? { ...t, missingCost: sums.length } : t;
  };
  const channels = sums.map((c) => ({ ...c, now: withProfit(c.now), previous: withProfit(c.previous) }));
  return {
    from,
    to,
    total: { now: totalOf("now"), previous: totalOf("previous") },
    channels,
    days: dates.flatMap((date) =>
      CHANNELS.flatMap(({ channel }, i) => {
        const t = scale(source(date, today, i), nowK);
        return t.orders === 0 ? [] : [{ date, channel, revenue: t.revenue, orders: t.orders }];
      }),
    ),
  };
}

const LONG_NAME = "Sơ mi dài tay linen thêu hoa nhí cổ đức bo gấu phối cúc ngọc trai dáng suông công sở";
const GOODS = ["Sơ mi dài tay linen nữ", "Sơ mi dài tay tơ gấm nữ", "Chân váy bút chì", "Quần âu ống đứng"];
const COLORS = ["Xanh", "Đỏ đô", "Trắng", "Đen"];
const SIZES = ["S", "M", "L", "XL"];

const uuid = (kind: string, n: number) => `0195f3b2-${kind}-7000-8000-${n.toString(16).padStart(12, "0")}`;

const topSellerSums = (sold: number, returned: number, price: number) => ({
  sold,
  returned,
  soldAmount: sold * price,
  returnedAmount: returned * price,
  discount: 0,
  revenue: (sold - returned) * price,
});

function topSellers(url: URL, cases: ReadonlySet<string>) {
  const [from, to] = [url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? ""];
  const limit = cases.has("rong") ? 0 : Number(url.searchParams.get("limit") ?? "20");
  const days = datesOf(from, to).length;
  const rows = Array.from({ length: limit }, (_, i) => {
    const sold = Math.max(1, Math.round(((60 - i) * days) / 7));
    return {
      productId: uuid("0023", i % GOODS.length),
      variantId: uuid("0022", i),
      sku: `EA27.0${String(10 + i)}-${SIZES[i % 4] ?? ""}`,
      name: cases.has("dai") ? `${LONG_NAME} ${String(i + 1)}` : (GOODS[i % GOODS.length] ?? ""),
      color: COLORS[(i * 3) % 4] ?? "",
      size: SIZES[i % 4] ?? "",
      sums: topSellerSums(
        sold,
        i % 4 === 1 ? Math.ceil(sold / 20) : 0,
        (329_000 + (i % 5) * 30_000) * (cases.has("ty") ? 10_000 : 1),
      ),
    };
  });
  // Tổng quan không đọc Tổng; giữ đúng dạng của API thật.
  return { period: { from, to }, rows, total: topSellerSums(0, 0, 0), count: rows.length };
}

function stockTotals(cases: ReadonlySet<string>) {
  if (cases.has("rong")) return { quantity: 0, saleValue: 0, costValue: 0, missingCost: 0 };
  const times = cases.has("ty") ? 10_000 : 1;
  const none = cases.has("chua-gia-von");
  return {
    quantity: 3_482,
    saleValue: 1_318_450_000 * times,
    costValue: none ? 0 : 612_900_000 * times,
    missingCost: none ? 214 : 3,
  };
}

/** Đơn mới dùng chung đường /orders với màn Đơn; chỉ đổi khi trang Tổng quan đang thử một ca. */
function latestOrders(url: URL, cases: ReadonlySet<string>, viewer?: Viewer): FakeResult | undefined {
  if (cases.has("cham")) return { status: 0, body: null, hang: true };
  if (cases.has("loi-don-moi")) return { status: 500, body: { error: "internal", request_id: "qa-tq-500" } };
  if (cases.has("rong")) return { status: 200, body: { items: [] } };
  if (!cases.has("dai")) return undefined;
  const page = donGia("GET", url, {}, viewer)?.body as { items: Record<string, unknown>[] } | undefined;
  return page === undefined
    ? undefined
    : {
        status: 200,
        body: {
          items: page.items.map((o) => ({
            ...o,
            customerName: "Công Tằng Tôn Nữ Huyền Trân Ngọc Anh Phương Thảo",
            grandTotal: 1_250_000_000,
          })),
        },
      };
}

const STORE = { id: "0195f3b2-0000-7000-8000-000000000071", code: "KHO", name: "Elimaz", status: "active" };

/** Đường của từng khối; tên khối dùng cho ca lỗi ?thu=loi-<khối>. */
const BLOCK_OF: Readonly<Record<string, string>> = {
  "/reports/sales/overview": "doanh-thu",
  "/orders/counts": "nhom-trang-thai",
  "/reports/sales/top-sellers": "ban-chay",
  "/reports/inventory/stock/totals": "ton-kho",
};

/** ?thu= trên /me: bo-<quyền> bỏ quyền đó, la-thu-ha là người thứ hai, không phải Chủ shop (CTV). Chạy sau forAccount, vì nó đặt lại quyền. */
export function meTheoThu(body: unknown, referer: string | undefined): unknown {
  if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
  const cases = new Set(new URL(referer ?? "/", "http://gia").searchParams.get("thu")?.split(",") ?? []);
  const grants = body.grants.filter(
    (g: unknown) =>
      !(typeof g === "object" && g !== null && "permission" in g && cases.has(`bo-${String(g.permission)}`)),
  );
  // Quyền mới của việc 11 (CTV-8) chưa có trong bảng quyền sinh sẵn: người duyệt kỳ chi có luôn.
  const release = "affiliate.attribution.release";
  const has = (p: string) =>
    grants.some((g: unknown) => typeof g === "object" && g !== null && "permission" in g && g.permission === p);
  if (has("affiliate.payout.approve") && !has(release) && !cases.has(`bo-${release}`))
    grants.push({ permission: release, scope: { type: "all", id: "" } });
  return { ...body, ...(cases.has("la-thu-ha") ? { userId: OTHER, isOwner: false } : {}), grants };
}

/** Trả lời riêng của Tổng quan; undefined: để API giả chung trả lời. */
export function tongQuanGia(
  url: URL,
  referer: string | undefined,
  base: () => FakeResult,
  viewer?: Viewer,
): FakeResult | undefined {
  const page = referer === undefined ? undefined : new URL(referer);
  const cases = new Set(page?.searchParams.get("thu")?.split(",") ?? []);
  const path = url.pathname.replace("/api/v1", "");
  if (path === "/me") {
    const me = base();
    const body = me.body as { grants: { permission: string }[] };
    // Các khóa máy chủ kiểm trong handler, không có ở x-permission của đường nào: cấp thêm ở đây.
    const extra = ["catalog.cost.read", "report.source.read", "report.channel.read"].map((permission) => ({
      permission,
      scope: { type: "all", id: "" },
    }));
    return { ...me, body: { ...body, grants: [...body.grants, ...extra] } };
  }
  if (path === "/inventory/warehouses") {
    // Màn khác vẫn dùng kho của API giả chung.
    return page?.pathname === "/bao-cao/tong-quan" ? { status: 200, body: [STORE] } : undefined;
  }
  if (path === "/orders") return page?.pathname === "/bao-cao/tong-quan" ? latestOrders(url, cases, viewer) : undefined;
  const block = BLOCK_OF[path];
  if (block === undefined || page?.pathname !== "/bao-cao/tong-quan") return undefined;
  if (cases.has("cham")) return { status: 0, body: null, hang: true };
  if (cases.has(`loi-${block}`)) return { status: 500, body: { error: "internal", request_id: "qa-tq-500" } };
  if (
    block === "doanh-thu" &&
    cases.has("loi-bieu-do") &&
    url.searchParams.get("from") !== url.searchParams.get("to")
  ) {
    return { status: 500, body: { error: "internal", request_id: "qa-tq-500" } };
  }
  switch (block) {
    case "doanh-thu":
      return { status: 200, body: overview(url, cases) };
    case "nhom-trang-thai": {
      const forced = cases.has("don999") ? 999 : cases.has("rong") ? 0 : undefined;
      const all = donGia("GET", url, {}, viewer)?.body as
        { statusGroups?: { group: string; count: number }[] } | undefined;
      const statusGroups = all?.statusGroups?.map((g) => ({ ...g, count: forced ?? g.count }));
      return { status: 200, body: { ...all, statusGroups } };
    }
    case "ban-chay":
      return { status: 200, body: topSellers(url, cases) };
    case "ton-kho":
      return { status: 200, body: stockTotals(cases) };
    default:
      return undefined;
  }
}
