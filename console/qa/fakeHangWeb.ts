// Hãng giao và nhận đơn giả của màn Website, luật theo webcarriers.go và webintake.go. Công tắc ghi ở fakeWebsite.ts.
import type { CarrierAccount, WebCarrierSettings, WebCarrierStat, WebIntake } from "../src/api/index.ts";
import type { FakeResult } from "./fakeApi.ts";

type Obj = Record<string, unknown>;
const ok = (body: unknown): FakeResult => ({ status: 200, body });
const err = (status: number, error: string): FakeResult => ({ status, body: { error, request_id: "qa-7f3a2c" } });
const ME = "Chủ Shop Mẫu";
const OTHER = "Trần Khánh Linh";
const now = () => new Date().toISOString();

const NAMES = ["SPX kho chính", "SPX kho Hà Đông, lấy hàng buổi chiều và giao ngoại thành", "SPX hỏa tốc nội thành"];
const STATUSES: readonly CarrierAccount["status"][] = [
  "draft",
  "checking",
  "active",
  "auth_failed",
  "paused",
  "revoked",
  "disabled",
];
const accountsOf = (list: readonly unknown[]): CarrierAccount[] =>
  list.map((v, i) => ({
    id: `0195f3b2-0000-7000-8000-c1${i.toString(16).padStart(10, "0")}`,
    carrierKey: "spx",
    mode: "api",
    environment: "production",
    name: NAMES[i] ?? `SPX ${String(i + 1)}`,
    status: STATUSES.find((s) => s === v) ?? "active",
    warehouseId: "0195f3b2-0070-7000-8000-000000000001",
    isDefaultForWarehouse: i === 0,
    showOnWeb: i < 2,
    webSort: i + 1,
    hasCredentials: true,
    needsRewrap: false,
    version: 1,
  }));

let accounts = accountsOf(["active", "active", "paused"]);
type Saved = Pick<WebCarrierSettings, "preferredAccountId" | "fallbackFee" | "version" | "updatedByName" | "updatedAt">;
let saved: Saved = { version: 1 };
let intake: WebIntake = { paused: false, version: 1 };
export const intakePaused = () => intake.paused;

const onWeb = () => accounts.filter((a) => a.showOnWeb && a.status !== "revoked").sort((a, b) => a.webSort - b.webSort);
function settings(): WebCarrierSettings {
  const stat = (a: CarrierAccount): WebCarrierStat => ({
    accountId: a.id,
    carrierKey: a.carrierKey,
    name: a.name,
    status: a.status,
    webSort: a.webSort,
    preferred: a.id === saved.preferredAccountId,
    shipments30d: 1284 >> (accounts.indexOf(a) * 3),
  });
  return {
    ...saved,
    carriers: onWeb().map(stat),
    hiddenCarriers: accounts.filter((a) => !a.showOnWeb && a.status !== "revoked").map(stat),
  };
}

export function carrierSwitch(body: Obj): void {
  if (Array.isArray(body.hang)) {
    accounts = accountsOf(body.hang);
    saved = { version: 1 };
  }
  if (body.nguoikhac === "hang")
    saved = { ...saved, fallbackFee: 45_000, version: saved.version + 1, updatedByName: OTHER, updatedAt: now() };
  if (body.nguoikhac === "nhandon")
    intake = {
      paused: !intake.paused,
      ...(intake.paused ? {} : { reason: "Nghỉ Tết Dương lịch" }),
      changedByName: OTHER,
      changedAt: now(),
      version: intake.version + 1,
    };
}

function patchAccount(id: string, body: Obj): FakeResult {
  const a = accounts.find((x) => x.id === id);
  if (a === undefined) return err(404, "not_found");
  if (body.version !== a.version) return err(409, "version_conflict");
  if (body.showOnWeb === false && a.showOnWeb) {
    if (a.status === "active" && !onWeb().some((x) => x.id !== id && x.status === "active"))
      return err(422, "last_web_carrier");
    if (saved.preferredAccountId === id) {
      saved = { ...saved, version: saved.version + 1, updatedByName: ME, updatedAt: now() };
      delete saved.preferredAccountId;
    }
  }
  if (typeof body.showOnWeb === "boolean") a.showOnWeb = body.showOnWeb;
  if (typeof body.webSort === "number") a.webSort = body.webSort;
  a.version += 1;
  return ok(a);
}

export function carrierCall(call: string, body: Obj, failSave: boolean): FakeResult | undefined {
  if (call === "GET /carrier-accounts") return ok({ items: accounts });
  if (call === "GET /web-carrier-settings") return ok(settings());
  if (call === "GET /web-intake") return ok(intake);
  const id = /^PATCH \/carrier-accounts\/([^/]+)$/u.exec(call)?.[1];
  const known = ["PUT /web-carrier-settings", "PUT /web-carrier-settings/order", "PUT /web-intake"].includes(call);
  if (id === undefined && !known) return undefined;
  if (failSave) return err(500, "internal");
  if (id !== undefined) return patchAccount(id, body);
  if (call === "PUT /web-intake") {
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (body.paused === true && reason === "") return err(422, "reason_required");
    if (body.version !== intake.version) return err(409, "version_conflict");
    intake = {
      paused: body.paused === true,
      ...(reason === "" ? {} : { reason }),
      changedByName: ME,
      changedAt: now(),
      version: intake.version + 1,
    };
    return ok(intake);
  }
  if (call === "PUT /web-carrier-settings") {
    const fee = body.fallbackFee;
    if (typeof fee === "number" && (fee < 0 || fee > 500_000)) return err(422, "setting_out_of_range");
    const p = body.preferredAccountId;
    if (p !== undefined && !onWeb().some((a) => a.id === p && a.status === "active"))
      return err(422, "carrier_not_on_web");
    if (body.version !== saved.version) return err(409, "version_conflict");
    saved = {
      version: saved.version + 1,
      ...(typeof p === "string" ? { preferredAccountId: p } : {}),
      ...(typeof fee === "number" ? { fallbackFee: fee } : {}),
      updatedByName: ME,
      updatedAt: now(),
    };
    return ok(settings());
  }
  const ids = Array.isArray(body.accountIds) ? body.accountIds : [];
  const list = onWeb();
  if (body.version !== saved.version || ids.length !== list.length || !list.every((a) => ids.includes(a.id)))
    return err(409, "version_conflict");
  for (const a of list) a.webSort = ids.indexOf(a.id) + 1;
  saved = { ...saved, version: saved.version + 1, updatedByName: ME, updatedAt: now() };
  return ok(settings());
}
