// Flash sale giả cho dev:gia: đủ bốn trạng thái, thêm món, lên lịch, thêm suất, đóng trong bộ nhớ. Màu, size lấy từ bộ sản
// phẩm giả. Thử lỗi: tên đợt có chữ "trùng" → trùng giờ đợt khác; giá flash 11.000 → người khác vừa sửa; số suất lớn hơn
// tồn → thiếu hàng.
import type { FlashItem, FlashLiveItem, FlashSaleStatus, FlashSaleSummary } from "../src/api/types.gen.ts";
import { sanPhamGia } from "./fakeSanPhamList.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
interface Sale extends Omit<FlashSaleSummary, "itemCount" | "quantity" | "sold" | "createdAt" | "updatedAt"> {
  items: FlashItem[];
}
interface Unit {
  id: string;
  sku: string;
  name: string;
  price: number;
  sellable: number;
}
const HOUR = 3_600_000;
const ok = (body: unknown, status = 200): Reply => ({ status, body });
const err = (status: number, error: string, more: Obj = {}): Reply => ({
  status,
  body: { error, request_id: "gia-fs", ...more },
});

let units: Unit[] | undefined;
function catalog(): Unit[] {
  if (units !== undefined) return units;
  const url = new URL("http://gia/api/v1/catalog/products?limit=100&status=active&include=variants");
  const page = sanPhamGia("GET", url, {})?.body as {
    items: {
      name: string;
      variants: {
        id: string;
        sku: string;
        color: string;
        size: string;
        price: number;
        stock?: { available: number };
      }[];
    }[];
  };
  units = page.items.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      name: `${p.name} - ${v.color} / ${v.size}`,
      price: v.price,
      sellable: v.stock?.available ?? 0,
    })),
  );
  return units;
}
const uuid = (kind: number, n: number) => `0195f3b2-00f${String(kind)}-7000-8000-${n.toString(16).padStart(12, "0")}`;
let nextId = 5000;
const itemOf = (u: Unit, salePrice: number, quantity: number, perCustomerLimit = 1, holdMinutes = 10): FlashItem => ({
  id: uuid(1, nextId++),
  variantId: u.id,
  sellerId: uuid(2, 1),
  sku: u.sku,
  name: u.name,
  listPrice: u.price,
  salePrice,
  quantity,
  perCustomerLimit,
  holdMinutes,
  version: 1,
  sellable: u.sellable,
});

let sales: Sale[] | undefined;
function all(): Sale[] {
  if (sales !== undefined) return sales;
  const pool = catalog().filter((u) => u.sellable >= 10 && u.price > 100_000);
  const hour = Math.floor(Date.now() / HOUR) * HOUR;
  const make = (n: number, name: string, status: FlashSaleStatus, from: number, long: number, count: number): Sale => ({
    id: uuid(0, n),
    name,
    status,
    startsAt: new Date(hour + from * HOUR).toISOString(),
    endsAt: new Date(hour + (from + long) * HOUR).toISOString(),
    version: 1,
    items: pool.slice(n * 5, n * 5 + count).map((u, i) => itemOf(u, Math.round(u.price / 2000) * 1000, 5 + i)),
    ...(status === "closed" ? { closedReason: "ended" } : {}),
  });
  sales = [
    make(1, "Flash sale trưa nay", "open", -1, 3, 6),
    make(2, "Tối thứ Sáu 20h", "scheduled", 30, 1, 4),
    make(3, "Nháp cuối tuần", "draft", 60, 2, 3),
    make(
      4,
      "Xả hàng cuối mùa, tên đợt dài để thử chữ có bị cắt hay đẩy lệch cột trạng thái ở điện thoại không",
      "draft",
      80,
      48,
      0,
    ),
    ...Array.from({ length: 56 }, (_, i) =>
      make(5 + (i % 6), `Flash sale tuần ${String(56 - i)}`, "closed", -168 * (i + 1), 1, 3),
    ),
  ];
  sales.forEach((s, i) => {
    s.id = uuid(0, i + 1);
  });
  return sales;
}
const liveOf = (s: Sale, i: FlashItem, n: number): FlashLiveItem => {
  const running = s.status !== "scheduled" && s.status !== "draft";
  const sold = running ? Math.min(i.quantity, 1 + n) : 0;
  const held = s.status === "open" && sold < i.quantity ? 1 : 0;
  const left = i.quantity - sold - held;
  const closed = s.status === "closed";
  return {
    itemId: i.id,
    quantity: i.quantity,
    available: closed ? 0 : left,
    held,
    sold,
    released: closed ? left : 0,
    buyers: sold + held,
  };
};
const summary = ({ items, ...s }: Sale): FlashSaleSummary => ({
  ...s,
  createdAt: s.startsAt,
  updatedAt: s.startsAt,
  itemCount: items.length,
  quantity: items.reduce((n, i) => n + i.quantity, 0),
  sold: items.reduce((n, i, k) => n + liveOf({ ...s, items }, i, k).sold, 0),
});
const full = (s: Sale) => ({ sale: summary(s), items: s.items });
const bump = (s: Sale) => {
  s.version++;
};

export function flashGia(method: string, url: URL, body: Obj): Reply | undefined {
  const path = url.pathname.replace("/api/v1/flash-sales", "");
  if (path === url.pathname) return undefined;
  const list = all();
  if (path === "/counts") {
    const n = (st: FlashSaleStatus) => list.filter((s) => s.status === st).length;
    return ok({
      total: list.length,
      draft: n("draft"),
      scheduled: n("scheduled"),
      open: n("open"),
      closed: n("closed"),
    });
  }
  if (path === "" && method === "GET") {
    const st = url.searchParams.get("status");
    const rows = list.filter((s) => st === null || s.status === st);
    const from = Number(url.searchParams.get("cursor") ?? "0");
    const to = from + Number(url.searchParams.get("limit") ?? "50");
    return ok({ items: rows.slice(from, to).map(summary), ...(to < rows.length ? { nextCursor: String(to) } : {}) });
  }
  const input = body as Partial<FlashSaleSummary>;
  if (path === "" && method === "POST") {
    const s: Sale = {
      id: uuid(0, nextId++),
      name: input.name ?? "",
      startsAt: input.startsAt ?? "",
      endsAt: input.endsAt ?? "",
      status: "draft",
      version: 1,
      items: [],
    };
    list.unshift(s);
    return ok(summary(s), 201);
  }
  const [, id, part, itemId, act] = path.split("/");
  const s = list.find((x) => x.id === id);
  if (s === undefined) return err(404, "not_found");
  const item = s.items.find((i) => i.id === itemId);
  const stale = () => body.version !== undefined && body.version !== s.version;
  switch (`${method} ${part ?? ""} ${act ?? ""}`.trim()) {
    case "GET":
      return ok(full(s));
    case "GET live":
      return ok({ items: s.items.map((i, n) => liveOf(s, i, n)) });
    case "PATCH":
      if (stale()) return err(409, "version_conflict");
      if (s.status !== "draft") return err(422, "not_editable");
      Object.assign(s, { name: input.name, startsAt: input.startsAt, endsAt: input.endsAt });
      bump(s);
      return ok(full(s));
    case "DELETE":
      if (s.status !== "draft") return err(422, "not_editable");
      list.splice(list.indexOf(s), 1);
      return ok(null, 204);
    case "POST schedule": {
      if (stale()) return err(409, "version_conflict");
      if (s.items.length === 0) return err(422, "flash_sale_empty");
      if (Date.parse(s.endsAt) <= Date.now()) return err(422, "flash_ended");
      if (/trùng/iu.test(s.name)) return err(422, "flash_overlap");
      const shortages = s.items
        .filter((i) => i.sellable < i.quantity)
        .map((i) => ({ variantId: i.variantId, sku: i.sku, need: i.quantity, sellable: i.sellable }));
      if (shortages.length > 0) return err(409, "insufficient_stock", { shortages });
      for (const i of s.items) i.sellable -= i.quantity;
      s.status = Date.parse(s.startsAt) <= Date.now() ? "open" : "scheduled";
      bump(s);
      return ok(full(s));
    }
    case "POST close":
      if (s.status !== "open" && s.status !== "scheduled") return err(409, "flash_not_active");
      s.status = "closed";
      s.closedReason = "manual";
      bump(s);
      return ok(full(s));
    case "POST items": {
      const u = catalog().find((x) => x.id === body.variantId);
      if (u === undefined) return err(422, "variant_not_for_sale");
      if (s.items.some((i) => i.variantId === u.id)) return err(422, "already_exists");
      const price = Number(body.salePrice);
      if (price >= u.price) return err(422, "not_a_discount");
      const made = itemOf(u, price, Number(body.quantity), Number(body.perCustomerLimit), Number(body.holdMinutes));
      s.items.push(made);
      bump(s);
      return ok(made, 201);
    }
    case "PATCH items":
      if (item === undefined) return err(404, "not_found");
      if (body.version !== item.version || body.salePrice === 11_000) return err(409, "version_conflict");
      Object.assign(item, body, { version: item.version + 1 });
      bump(s);
      return ok(item);
    case "DELETE items":
      s.items = s.items.filter((i) => i !== item);
      bump(s);
      return ok(null, 204);
    case "POST items add-slots": {
      if (item === undefined) return err(404, "not_found");
      const add = Number(body.add);
      if (add > item.sellable)
        return err(409, "insufficient_stock", {
          shortages: [{ variantId: item.variantId, sku: item.sku, need: add, sellable: item.sellable }],
        });
      item.quantity += add;
      item.sellable -= add;
      bump(s);
      return ok(item);
    }
    default:
      return undefined;
  }
}
