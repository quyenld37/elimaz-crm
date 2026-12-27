// Website giả cho hồ sơ "thuong" của dev:gia: danh sách website. Luật chặn theo máy chủ thật.
// Thử ca khác: POST /api/v1/gia/website {"hai": true} (thêm website thứ hai chỉ để thử khung), {"dalay": true} (website
// đã lấy dữ liệu từ CRM), {"rong": true} (không có website), {"loi": true} (mọi lời gọi báo lỗi), {"thieu": ["content.manage"]} (chủ thiếu
// các quyền này; [] là đủ lại).
import type { FakeResult } from "./fakeApi.ts";

type Obj = Record<string, unknown>;
const uuid = (kind: number, i: number) =>
  `0195f3b2-0000-7000-8000-${kind.toString(16).padStart(2, "0")}${i.toString(16).padStart(10, "0")}`;
const ok = (body: unknown, status = 200): FakeResult => ({ status, body });
const err = (status: number, error: string): FakeResult => ({ status, body: { error, request_id: "qa-7f3a2c" } });

const view = { hai: false, dalay: false, rong: false, loi: false };
let missing: string[] = [];

/** /me: chủ có thêm website.manage (WS-4); bớt các quyền đang thử là thiếu. */
export function websiteGrants(body: unknown): unknown {
  if (typeof body !== "object" || body === null || !("grants" in body) || !Array.isArray(body.grants)) return body;
  const owner = "isOwner" in body && body.isOwner === true;
  const all: unknown[] = [
    ...body.grants.map((g: unknown) => g),
    ...(owner ? [{ permission: "website.manage", scope: { type: "all", id: "" } }] : []),
  ];
  return {
    ...body,
    grants: all.filter(
      (g) => !(typeof g === "object" && g !== null && "permission" in g && missing.includes(String(g.permission))),
    ),
  };
}

function sites() {
  if (view.rong) return [];
  const seen = view.dalay ? { lastSeenAt: new Date(Date.now() - 180_000).toISOString() } : {};
  return [
    {
      id: uuid(0xa1, 1),
      code: "elimaz",
      name: "ELIMAZ",
      domain: "elimaz.vn",
      blocks: ["banners", "looks", "carriers", "intake", "settings", "keys"],
      paused: false,
      ...seen,
    },
    ...(view.hai
      ? [
          {
            id: uuid(0xa1, 2),
            code: "gioi-thieu",
            name: "Website giới thiệu bộ sưu tập thời trang công sở xuân hè, chỉ để thử khung có tên rất dài",
            domain: "bo-suu-tap-thoi-trang-cong-so-xuan-he.vi-du-ten-mien-rat-dai.vn",
            blocks: ["banners", "keys"],
            paused: false,
          },
        ]
      : []),
  ];
}

/** Trả lời giả cho các đường của module Website; undefined: đường khác. */
export function websiteGia(method: string, url: URL, body: Obj): FakeResult | undefined {
  const path = url.pathname.replace("/api/v1", "");
  if (path === "/gia/website") {
    for (const k of ["hai", "dalay", "rong", "loi"] as const) if (typeof body[k] === "boolean") view[k] = body[k];
    if (Array.isArray(body.thieu)) missing = body.thieu.map(String);
    return ok({ ...view, thieu: missing });
  }
  if (view.loi) return err(500, "internal");
  if (path === "/websites" && method === "GET") return ok({ items: sites() });
  return undefined;
}
