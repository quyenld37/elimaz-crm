// Chế độ dev dữ liệu giả: Vite trả mọi /api, /health bằng fakeResponse của qa/fakeApi.ts,
// không cần máy chủ api, không gọi ra ngoài, không dữ liệu thật. Để chủ shop duyệt màn trên Mac bằng trình duyệt thường.
// Hồ sơ dữ liệu: biến CRM_HO_SO (tên trong qa/hardData.ts PROFILES), mặc định "thuong" (dữ liệu giống thật; "tron": mỗi dòng một kiểu khó).
import type { IncomingMessage, ServerResponse } from "node:http";
import { baoCaoGia } from "./fakeBaoCao.ts";
import { caiDatGia } from "./fakeCaiDat.ts";
import { donGia } from "./fakeDon.ts";
import { khuyenMaiGia } from "./fakeKhuyenMai.ts";
import { khachGia } from "./fakeKhach.ts";
import { fakeResponse, type FakeResult, type Spec } from "./fakeApi.ts";
import { tongQuanGia } from "./fakeTongQuan.ts";
import { PROFILES, type ProfileName } from "./hardData.ts";

export const DEFAULT_PROFILE: ProfileName = "thuong";

const isProfile = (n: string): n is ProfileName => Object.hasOwn(PROFILES, n);

export function profileFrom(name: string | undefined): ProfileName {
  if (name === undefined || name === "") return DEFAULT_PROFILE;
  if (!isProfile(name)) {
    throw new Error(`CRM_HO_SO="${name}" không có; chọn một trong: ${Object.keys(PROFILES).join(", ")}`);
  }
  return name;
}

async function readJSON(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of req) text += String(chunk);
  return text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
}

/** Middleware kiểu connect cho Vite: /api, /health trả lời giả; đường khác đi tiếp. */
export function fakeApiMiddleware(spec: Spec, profile: ProfileName) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = new URL(req.url ?? "/", "http://gia");
    const { pathname } = url;
    if (!/^\/(api|health)\//u.test(pathname)) {
      next();
      return;
    }
    if (pathname === "/api/v1/stream") {
      // Kênh realtime: mở rồi để im (không có báo hiệu nào), màn tự làm mới theo lịch.
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      return;
    }
    if (pathname.startsWith("/api/v1/gia/bao-cao/")) {
      // Số báo cáo máy chủ chưa có: mọi hồ sơ đều dùng bộ giả riêng (không có trong openapi).
      void readJSON(req).then((body) => {
        send(baoCaoGia(req.method ?? "GET", url, body));
      });
      return;
    }
    if (
      profile === "thuong" &&
      /^\/api\/v1\/(me$|gia\/tong-quan\/|inventory\/warehouses$|orders$|orders\/counts$|reports\/)/u.test(pathname)
    ) {
      const base = () => fakeResponse(spec, req.method ?? "GET", pathname, profile);
      const own = req.method === "GET" ? tongQuanGia(url, req.headers.referer, base) : undefined;
      if (own !== undefined) {
        send(own);
        return;
      }
    }
    if (
      profile === "thuong" &&
      /^\/api\/v1\/(orders|deleted-orders|order-duplicate-check|shipments|returns|refund-obligations|customers|deleted-customers|admin-units|carrier-accounts|settings\/(shipping-fee-rules|shop|print-templates)|coupon-check|coupons|coupon-batches|promotion|catalog\/variants\/search|catalog\/categories|gia|traffic-sources|identity\/users|inventory\/warehouses(\/[^/]+\/pickup|$))/u.test(
        pathname,
      )
    ) {
      void readJSON(req).then((body) => {
        const method = req.method ?? "GET";
        const idem = req.headers["idempotency-key"];
        send(
          caiDatGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
            khuyenMaiGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
            khachGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
            donGia(method, url, body) ??
            fakeResponse(spec, method, pathname, profile),
        );
      });
      return;
    }
    send(fakeResponse(spec, req.method ?? "GET", pathname, profile));

    function send(r: FakeResult) {
      if (r.hang === true) return; // hồ sơ "tai": không bao giờ trả lời
      res.writeHead(r.status, { "content-type": "application/json" });
      res.end(r.body === null && r.status === 204 ? "" : JSON.stringify(r.body));
    }
  };
}
