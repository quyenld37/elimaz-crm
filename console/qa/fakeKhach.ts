// Khách giả cho hồ sơ "thuong" của dev:gia (màn Khách hàng): 120 khách tên, SĐT bịa. Tám khách đầu là khách của đơn giả
// (fakeDon.ts) nên "Lọc đơn của khách" ra đơn. Trường và đường chưa có ở máy chủ: src/screens/khach/pendingApi.ts.
import { TAB_PRESET, type Ranges } from "../src/screens/khach/tabRules.ts";
import type { CustomerAddress } from "../src/api/index.ts";
import type { CustomerRow } from "../src/screens/khach/pendingApi.ts";
import { PEOPLE_ROWS } from "./fakeDon.ts";

const DAY = 86_400_000;
const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô", "Dương", "Lý"];
const MIDDLE = ["Thị", "Thu", "Ngọc", "Minh", "Phương"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ", "Ly", "Sen", "Xuân"];

const pick = (list: readonly string[], n: number) => list[n % list.length] ?? "";
const phoneOf = (n: number) => `09${String(10_000_000 + ((n * 7_654_321) % 89_999_999))}`;

function build(i: number): CustomerRow {
  const base = PEOPLE_ROWS[i];
  const id = base?.id ?? `0195f3b2-0012-7000-8000-${i.toString(16).padStart(12, "0")}`;
  const long = i === 12;
  const name =
    base?.name ??
    (long
      ? "Nguyễn Hoàng Phương Thảo Quỳnh Anh (chị Sen, giao cho bảo vệ tòa nhà)"
      : `${pick(FAMILY, i)} ${pick(MIDDLE, i * 3)} ${pick(GIVEN, i * 7)}`);
  const delivered = i === 10 ? 200 : i % 9 === 0 ? 0 : (i % 7) + 1;
  const returned = i % 13 === 3 ? delivered + 2 : i % 11 === 5 ? 1 : 0;
  const cycle = i === 10 ? 4 : 10 + ((i * 17) % 100);
  const idle = 1 + ((i * 29) % 150);
  const last = Date.now() - idle * DAY;
  const phones = [base?.phone ?? phoneOf(i)];
  if (i === 11) phones.push(phoneOf(500), phoneOf(501));
  const address =
    (base?.address as CustomerAddress["address"] | undefined) ??
    (i % 17 === 16
      ? undefined
      : {
          name,
          phone: phones[0] ?? "",
          line: long
            ? "Số 15 ngách 82 ngõ 310 đường Nghi Tàm, tập thể giả lập khu B, cạnh cổng sau trường tiểu học"
            : `${String(i + 3)} đường Thử`,
          wardName: "Phường Mẫu",
          provinceName: "Hà Nội",
          provinceCode: "T1",
          wardCode: "T1X0",
        });
  return {
    id,
    code: base?.code ?? `KH${String(1000 + i)}`,
    fullName: name,
    phones,
    ...(i % 4 === 0
      ? {}
      : {
          birthday: `19${String(70 + (i % 30))}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`,
        }),
    ...(address === undefined ? {} : { defaultAddress: { id, customerId: id, address, isDefault: true, version: 1 } }),
    stats: {
      orderCount: delivered + returned,
      deliveredCount: delivered,
      returnedCount: returned,
      totalSpent: delivered * 412_000,
      returnRateBp: returned === 0 ? 0 : Math.round((returned * 10_000) / (delivered + returned)),
      ...(delivered === 0
        ? {}
        : {
            firstPurchaseAt: new Date(last - cycle * (delivered - 1) * DAY).toISOString(),
            lastPurchaseAt: new Date(last).toISOString(),
            idleDays: idle,
          }),
      ...(delivered < 2 ? {} : { cycleDays: cycle }),
    },
  };
}

const CUSTOMERS = Array.from({ length: 120 }, (_, i) => build(i));

const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/gu, "d").toLowerCase();
const squash = (t: string) => fold(t).replace(/\s/gu, "");

/** Ô số đang lọc mà khách không có số đó (chưa mua, mới mua một lần) thì khách không khớp. */
function within(v: number | undefined, from: number | undefined, to: number | undefined): boolean {
  if (from === undefined && to === undefined) return true;
  return v !== undefined && v >= (from ?? 0) && v <= (to ?? Infinity);
}
const matches = (c: CustomerRow, r: Ranges) =>
  within(c.stats.deliveredCount, r.purchasesFrom, r.purchasesTo) &&
  within(c.stats.cycleDays, r.cycleFrom, r.cycleTo) &&
  within(c.stats.idleDays, r.idleFrom, r.idleTo);

/** Trả lời giả cho các đường của màn Khách hàng; undefined: đường khác. */
export function khachGia(method: string, url: URL): { status: number; body: unknown } | undefined {
  if (method !== "GET") return undefined;
  const path = url.pathname.replace("/api/v1", "");
  const ok = (body: unknown) => ({ status: 200, body });
  if (path === "/customers/counts") {
    const count = (r: Ranges) => CUSTOMERS.filter((c) => matches(c, r)).length;
    return ok({
      total: CUSTOMERS.length,
      tabs: { buyMany: count(TAB_PRESET.many), buyOften: count(TAB_PRESET.often), buyLapsed: count(TAB_PRESET.lapsed) },
    });
  }
  if (path === "/customers") {
    const q = url.searchParams;
    const num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined);
    const ranges = Object.fromEntries(
      ["purchasesFrom", "purchasesTo", "cycleFrom", "cycleTo", "idleFrom", "idleTo"].flatMap((k) => {
        const v = num(k);
        return v === undefined ? [] : [[k, v]];
      }),
    );
    const text = squash(q.get("q") ?? "");
    const code = squash(q.get("code") ?? "");
    const hits = CUSTOMERS.filter(
      (c) =>
        matches(c, ranges) &&
        squash(c.code).includes(code) &&
        [c.fullName, c.code, ...c.phones].some((x) => squash(x).includes(text)),
    );
    const at = Number(q.get("cursor") ?? "0");
    const end = at + Number(q.get("limit") ?? "50");
    return ok({
      items: hits.slice(at, end),
      total: hits.length,
      ...(end < hits.length ? { nextCursor: String(end) } : {}),
    });
  }
  // Khách không thuộc đơn giả: đủ để màn Đơn hàng hiện tên khi lọc hay tạo đơn cho khách.
  const one = CUSTOMERS.slice(PEOPLE_ROWS.length).find((c) => path === `/customers/${c.id}`);
  if (one === undefined) return undefined;
  const link = { customerId: one.id };
  return ok({
    ...one,
    rootId: one.id,
    lifecycle: "customer",
    memberIds: [one.id],
    identities: one.phones.map((value) => ({
      ...link,
      id: value,
      kind: "phone",
      value,
      source: "order",
      createdAt: new Date().toISOString(),
    })),
    addresses: one.defaultAddress === undefined ? [] : [one.defaultAddress],
    tags: [],
    version: 1,
    createdAt: new Date().toISOString(),
  });
}
