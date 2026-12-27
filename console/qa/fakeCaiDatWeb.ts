// Cài đặt website và khóa kết nối giả, luật theo PR WS-4 và servicekeys.go. Công tắc ghi ở fakeWebsite.ts.
import type { ServiceKey } from "../src/api/index.ts";
import type { WebsiteSettings } from "../src/screens/website/pendingApi.ts";
import { EMPTY, settingsErrors } from "../src/screens/website/settings/settingsRules.ts";
import type { FakeResult } from "./fakeApi.ts";

type Obj = Record<string, unknown>;
const ok = (body: unknown, status = 200): FakeResult => ({ status, body });
const err = (status: number, error: string): FakeResult => ({ status, body: { error, request_id: "qa-7f3a2c" } });
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const START: WebsiteSettings = {
  ...EMPTY,
  hotline: "1900 0000",
  email: "cskh@vi-du.vn",
  supportHours: "8:00 đến 21:00 hằng ngày",
  facebookUrl: "https://facebook.com/vi-du",
  businessName: "Công ty Cổ phần Thời trang Ví Dụ",
  taxCode: "0100000000",
  registeredOn: "2017-04-19",
  address: "Số 1 đường Thử, phường Ví Dụ, TP Hà Nội",
  version: 4,
};
let settings = START;

const key = (i: number, more: Partial<ServiceKey>): ServiceKey => ({
  id: `0195f3b2-0000-7000-8000-c5${i.toString(16).padStart(10, "0")}`,
  name: `Khóa ${String(i)}`,
  keyPrefix: `mau${String(i)}`.padEnd(12, "x"),
  permissions: ["web.catalog.read"],
  allowedCidrs: [],
  createdAt: ago(24 * 30 * i),
  version: 1,
  ...more,
});
const ALL = ["catalog.read", "orders.create", "orders.read", "orders.cancel", "shipping.quote"].map((p) => `web.${p}`);
const KEYS: readonly ServiceKey[] = [
  key(3, { name: "Khóa thử lúc nối website", createdAt: ago(2400), revokedAt: ago(1200), lastUsedAt: ago(1300) }),
  key(2, {
    name: "Website ELIMAZ, máy chủ chính đặt ở Hà Nội, dùng cho cả trang thanh toán",
    permissions: ALL,
    lastUsedAt: ago(1),
  }),
  key(1, { name: "Máy thử", allowedCidrs: ["203.0.113.7/32"] }),
];
let keys = KEYS;

export function siteSwitch(body: Obj): void {
  if (body.nguoikhac === "caidat")
    settings = { ...settings, hotline: "1900 9999", address: "Địa chỉ Linh vừa đổi", version: settings.version + 1 };
  if (typeof body.trong === "boolean") settings = body.trong ? { ...EMPTY, version: 1 } : START;
  if (Array.isArray(body.khoa)) keys = body.khoa.length === 0 ? [] : KEYS;
}

const isSettings = (b: object): b is WebsiteSettings =>
  Object.entries(EMPTY).every(([k, v]) => typeof Object.entries(b).find(([x]) => x === k)?.[1] === typeof v) &&
  "version" in b;

export function siteCall(call: string, body: Obj, failSave: boolean): FakeResult | undefined {
  if (/^GET \/websites\/[^/]+\/settings$/u.test(call)) return ok(settings);
  if (call === "GET /identity/service-keys") return ok(keys);
  const save = /^PUT \/websites\/[^/]+\/settings$/u.test(call);
  const revoke = /^POST \/identity\/service-keys\/([^/]+)\/revoke$/u.exec(call)?.[1];
  if (!save && revoke === undefined && call !== "POST /identity/service-keys") return undefined;
  if (failSave) return err(500, "internal");
  if (save) {
    if (!isSettings(body) || Object.keys(settingsErrors(body)).length > 0) return err(422, "invalid_input");
    if (body.version !== settings.version) return err(409, "version_conflict");
    settings = { ...body, version: settings.version + 1 };
    return ok(settings);
  }
  if (revoke !== undefined) {
    const k = keys.find((x) => x.id === revoke);
    if (k === undefined) return err(404, "not_found");
    if (k.version !== body.version) return err(409, "version_conflict");
    const next = { ...k, revokedAt: ago(0), version: k.version + 1 };
    keys = keys.map((x) => (x === k ? next : x));
    return ok(next);
  }
  const k = key(keys.length + 1, {
    id: crypto.randomUUID(),
    name: String(body.name),
    permissions: Array.isArray(body.permissions) ? body.permissions.map(String) : [],
    createdAt: ago(0),
  });
  keys = [...keys, k];
  return ok({ ...k, secret: `ek_${k.keyPrefix}_khoa-mau-khong-dung-duoc-${"x".repeat(20)}` }, 201);
}
