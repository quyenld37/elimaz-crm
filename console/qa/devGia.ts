// Chế độ dev dữ liệu giả (`npm run dev:gia`, Task 719e): Vite trả mọi /api, /health bằng fakeResponse của qa/fakeApi.ts,
// không cần máy chủ api, không gọi ra ngoài, không dữ liệu thật. Để chủ shop duyệt màn trên Mac bằng trình duyệt thường.
// Hồ sơ dữ liệu: biến CRM_HO_SO (tên trong qa/hardData.ts PROFILES), mặc định "tron" (mỗi dòng một kiểu khó, như các ca
// "-kho" của máy dò vỡ).
import type { IncomingMessage, ServerResponse } from "node:http";
import { fakeResponse, type Spec } from "./fakeApi.ts";
import { PROFILES, type ProfileName } from "./hardData.ts";

export const DEFAULT_PROFILE: ProfileName = "tron";

const isProfile = (n: string): n is ProfileName => Object.hasOwn(PROFILES, n);

export function profileFrom(name: string | undefined): ProfileName {
  if (name === undefined || name === "") return DEFAULT_PROFILE;
  if (!isProfile(name)) {
    throw new Error(`CRM_HO_SO="${name}" không có; chọn một trong: ${Object.keys(PROFILES).join(", ")}`);
  }
  return name;
}

/** Middleware kiểu connect cho Vite: /api, /health trả lời giả; đường khác đi tiếp. */
export function fakeApiMiddleware(spec: Spec, profile: ProfileName) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const { pathname, searchParams } = new URL(req.url ?? "/", "http://gia");
    if (!/^\/(api|health)\//u.test(pathname)) {
      next();
      return;
    }
    if (pathname === "/api/v1/stream") {
      // Kênh realtime: mở rồi để im (không có báo hiệu nào), màn tự làm mới theo lịch.
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      return;
    }
    const r = fakeResponse(spec, req.method ?? "GET", pathname, profile, searchParams);
    if (r.hang === true) return; // hồ sơ "tai": không bao giờ trả lời
    res.writeHead(r.status, { "content-type": "application/json" });
    res.end(r.body === null && r.status === 204 ? "" : JSON.stringify(r.body));
  };
}
