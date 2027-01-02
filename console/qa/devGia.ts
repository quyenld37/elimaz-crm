// Chế độ dev dữ liệu giả: Vite trả mọi /api, /health bằng fakeResponse của qa/fakeApi.ts,
// không cần máy chủ api, không gọi ra ngoài, không dữ liệu thật. Để chủ shop duyệt màn trên Mac bằng trình duyệt thường.
// Hồ sơ dữ liệu: biến CRM_HO_SO (tên trong qa/hardData.ts PROFILES), mặc định "thuong" (dữ liệu giống thật; "tron": mỗi dòng một kiểu khó).
import type { IncomingMessage, ServerResponse } from "node:http";
import { baoCaoGia } from "./fakeBaoCao.ts";
import { dangNhapGia, phienHet, sessionCookie } from "./fakeDangNhap.ts";
import { caiDatGia } from "./fakeCaiDat.ts";
import { chamSocGia } from "./fakeChamSoc.ts";
import { chamSocNhomGia } from "./fakeChamSocNhom.ts";
import { ctvGia } from "./fakeCtv.ts";
import { chanTaoDon, donGia } from "./fakeDon.ts";
import { khoGia } from "./fakeKho.ts";
import { kiemKhoGia } from "./fakeKiemKho.ts";
import { chienDichGia } from "./fakeChienDich.ts";
import { khuyenMaiGia } from "./fakeKhuyenMai.ts";
import { flashGia } from "./fakeFlash.ts";
import { hopChatGia, hopChatGrants, hopChatLacks, hopChatOrder, hopChatStream } from "./fakeHopChat.ts";
import { khachGia } from "./fakeKhach.ts";
import { phanQuyenGia } from "./fakeMatrix.ts";
import { goiLaiGia } from "./fakeGoiLai.ts";
import { hoaDonGia } from "./fakeHoaDon.ts";
import { quayGia } from "./fakeQuay.ts";
import { suCoGia } from "./fakeSuCo.ts";
import { thanhToanGia } from "./fakeThanhToan.ts";
import { nhanVienGia, viewerOf } from "./fakeNhanVien.ts";
import { nhatKyGia } from "./fakeNhatKy.ts";
import { fileBytes, putFile, sanPhamFormGia } from "./fakeSanPhamForm.ts";
import { sanPhamGia, sanPhamGrants } from "./fakeSanPhamList.ts";
import { sinhNhatGia } from "./fakeSinhNhat.ts";
import { fakeResponse, type FakeResult, type Spec } from "./fakeApi.ts";
import { quyenTichDiem, tichDiemGia, tichDiemGrants } from "./fakeTichDiem.ts";
import { meTheoThu, tongQuanGia } from "./fakeTongQuan.ts";
import { websiteGia, websiteGrants } from "./fakeWebsite.ts";
import { xemDuLieuGia } from "./fakeXemDuLieu.ts";
import { yeuCauGia } from "./fakeYeuCau.ts";
import { PROFILES, type ProfileName } from "./hardData.ts";
import { ACCOUNT_COOKIE, accountFromCookie, accountPerms, asAccount, forAccount } from "./taiKhoanGia.ts";

export const DEFAULT_PROFILE: ProfileName = "thuong";

const isProfile = (n: string): n is ProfileName => Object.hasOwn(PROFILES, n);

export function profileFrom(name: string | undefined): ProfileName {
  if (name === undefined || name === "") return DEFAULT_PROFILE;
  if (!isProfile(name)) {
    throw new Error(`CRM_HO_SO="${name}" không có; chọn một trong: ${Object.keys(PROFILES).join(", ")}`);
  }
  return name;
}

async function readBytes(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const chunk of req) parts.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(parts);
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
      // ?as= trên địa chỉ trang: nhớ tài khoản giả cho các yêu cầu API sau (qa/taiKhoanGia.ts).
      const as = url.searchParams.get("as");
      // ?phien=out: xem màn đăng nhập (qa/fakeDangNhap.ts).
      const phien = url.searchParams.get("phien");
      const cookies = [
        ...(as === null ? [] : [`${ACCOUNT_COOKIE}=${asAccount(as)}; Path=/; SameSite=Lax`]),
        ...(phien === "in" || phien === "out" ? [sessionCookie(phien)] : []),
      ];
      if (cookies.length > 0) res.setHeader("set-cookie", cookies);
      next();
      return;
    }
    // Đăng nhập bằng mật khẩu (chỉ hồ sơ thường): hết phiên thì mọi đường trả 401 login_required, trừ đăng nhập.
    if (profile === "thuong") {
      if (pathname !== "/api/v1/auth/login" && phienHet(req.headers.cookie)) {
        send({ status: 401, body: { error: "login_required", request_id: "gia-dn-0" } });
        return;
      }
      if (/^\/api\/v1\/(auth\/|me\/(account|password)$)/u.test(pathname)) {
        void readJSON(req).then((body) => {
          const r = dangNhapGia(req.method ?? "GET", pathname, body, req.headers.cookie);
          if (r?.cookies !== undefined) res.setHeader("set-cookie", r.cookies);
          send(r ?? { status: 404, body: { error: "not_found" } });
        });
        return;
      }
    }
    // Hóa đơn điện tử: pháp nhân, cài đặt, ghép sản phẩm, hóa đơn và phần nằm trong đơn sống trong bộ nhớ.
    if (profile === "thuong" && /^\/api\/v1\/(invoice\/|orders\/[^/]+\/(invoice-buyer|invoices)$)/u.test(pathname)) {
      void readJSON(req).then((body) => {
        const idem = req.headers["idempotency-key"];
        const account = accountFromCookie(req.headers.cookie);
        send(
          hoaDonGia(
            req.method ?? "GET",
            url,
            body,
            typeof idem === "string" ? idem : undefined,
            accountPerms(account, spec.permissions),
            req.headers.referer,
          ) ?? { status: 404, body: { error: "not_found" } },
        );
      });
      return;
    }
    if (pathname === "/api/v1/stream") {
      // Kênh realtime: im, trừ tin bơm thử của Hộp chat giả; có nhịp tim như máy chủ.
      hopChatStream(res);
      return;
    }
    const image = /^\/api\/v1\/gia\/san-pham\/anh\/([^/]+)$/u.exec(pathname)?.[1];
    if (image !== undefined) {
      if (req.method === "PUT") {
        void readBytes(req).then((bytes) => {
          putFile(image, bytes);
          res.writeHead(200);
          res.end();
        });
      } else {
        const file = fileBytes(image);
        res.writeHead(file?.bytes === undefined ? 404 : 200, { "content-type": file?.type ?? "text/plain" });
        res.end(file?.bytes);
      }
      return;
    }
    // Website: hãng giao và tệp tải lên của màn này đi vào bộ giả riêng.
    const onWebsite = () => new URL(req.headers.referer ?? "/", "http://gia").pathname.startsWith("/website");
    if (
      profile === "thuong" &&
      (/^\/api\/v1\/(websites|identity\/service-keys|content\/|web-intake|web-carrier-settings|gia\/website)/u.test(
        pathname,
      ) ||
        (/^\/api\/v1\/(carrier-accounts|files\/)/u.test(pathname) && onWebsite()))
    ) {
      void readJSON(req).then((body) => {
        const method = req.method ?? "GET";
        const key = String(req.headers["idempotency-key"] ?? "");
        const form = websiteGia(method, url, body) ?? sanPhamFormGia(method, url, body, key);
        send(form === undefined || "drop" in form ? fakeResponse(spec, method, pathname, profile) : form);
      });
      return;
    }
    // Kho và danh mục: màn Báo cáo, Cài đặt, Đơn hàng, Khách, Khuyến mãi, Nhân viên dùng bộ mẫu khớp với đơn giả; màn khác dùng bộ của Sản phẩm.
    const ownLists =
      req.method === "GET" &&
      /^\/api\/v1\/(catalog\/categories|inventory\/warehouses)$/u.test(pathname) &&
      /^\/(bao-cao|cai-dat|don|khach|ma-giam-gia|khuyen-mai|nhan-vien)(\/|$)/u.test(
        new URL(req.headers.referer ?? "/", "http://gia").pathname,
      );
    if (
      profile === "thuong" &&
      !ownLists &&
      /^\/api\/v1\/(gia\/san-pham|files\/|catalog\/(products|deleted-products|categories|brands|attributes|attribute-values|tags|variants\/(?!search))|inventory\/(warehouses$|suppliers|documents|moves(\/|$)|move-lines|balances$|stocktakes))/u.test(
        pathname,
      )
    ) {
      void readJSON(req).then((body) => {
        const method = req.method ?? "GET";
        const key = String(req.headers["idempotency-key"] ?? "");
        const r =
          kiemKhoGia(method, url, body, key) ??
          sanPhamFormGia(method, url, body, key) ??
          khoGia(method, url) ??
          sanPhamGia(method, url, body) ??
          fakeResponse(spec, method, pathname, profile);
        if ("drop" in r) req.socket.destroy();
        else send(r);
      });
      return;
    }
    if (profile === "thuong" && hopChatGia(req, res, url)) return;
    if (
      profile === "thuong" &&
      /^\/api\/v1\/identity\/(staff|roles|users|permission-matrix|view-limits|audit-logs|audit-actors)(\/|$)/u.test(
        pathname,
      )
    ) {
      void readJSON(req).then((body) => {
        const method = req.method ?? "GET";
        const idem = req.headers["idempotency-key"];
        const account = accountFromCookie(req.headers.cookie);
        const key = typeof idem === "string" ? idem : undefined;
        send(
          phanQuyenGia(method, url, body, key, account) ??
            nhanVienGia(method, url, body, key, account) ??
            xemDuLieuGia(method, url, body, key, account) ??
            nhatKyGia(method, url) ??
            donGia(method, url, body) ??
            fakeResponse(spec, method, pathname, profile),
        );
      });
      return;
    }
    if (
      profile === "thuong" &&
      /^\/api\/v1\/(me$|gia\/tong-quan\/|inventory\/warehouses$|orders$|orders\/counts$|reports\/)/u.test(pathname)
    ) {
      const base = () => fakeResponse(spec, req.method ?? "GET", pathname, profile);
      const viewer = viewerOf(accountFromCookie(req.headers.cookie));
      const own = req.method === "GET" ? tongQuanGia(url, req.headers.referer, base, viewer) : undefined;
      if (own !== undefined) {
        send(pathname === "/api/v1/me" ? { ...own, body: hopChatGrants(sanPhamGrants(own.body)) } : own);
        return;
      }
    }
    if (profile === "thuong" && pathname.startsWith("/api/v1/reports/")) {
      void readJSON(req).then((body) => {
        const method = req.method ?? "GET";
        const off = new URL(req.headers.referer ?? "/", "http://gia").searchParams.get("thu")?.split(",") ?? [];
        const r =
          baoCaoGia(method, url, body, (p) => !off.includes(`bo-${p}`)) ??
          fakeResponse(spec, method, pathname, profile);
        // Lần chạy nền: không có báo hiệu realtime, nên kết quả tới sau vài giây ngay ở lần hỏi đầu.
        const wait = method === "GET" && pathname.includes("/runs/") ? 3000 : 0;
        setTimeout(() => {
          send(r);
        }, wait);
      });
      return;
    }
    if (
      profile === "thuong" &&
      /^\/api\/v1\/(address-changes|affiliate|callback-tasks|care|order-requests|orders|deleted-orders|order-duplicate-check|order-duplicates|shipments|shipping-quotes|returns|refund-obligations|customers|deleted-customers|admin-units|old-admin-units|carrier-accounts|carrier-locations|fulfillment-settings|customer-levels|settings\/(shipping-fee-rules|shop|print-templates|loyalty|payment)|payment-accounts|payments\/connection-status|bank-transactions|coupon-check|coupons|coupon-batches|promotion|web-campaign[a-z-]*|flash-sales|birthday-[a-z]+|catalog\/variants\/search|catalog\/categories|gia|traffic-sources|identity\/users|inventory\/warehouses(\/[^/]+\/pickup|$))/u.test(
        pathname,
      )
    ) {
      void readJSON(req).then((body) => {
        const method = req.method ?? "GET";
        const idem = req.headers["idempotency-key"];
        const denied =
          method === "POST" && pathname === "/api/v1/orders"
            ? chanTaoDon(
                body,
                accountPerms(accountFromCookie(req.headers.cookie), []).filter((p) => !hopChatLacks(p)),
              )
            : undefined;
        if (denied === undefined && method === "POST" && pathname === "/api/v1/orders") {
          const r = hopChatOrder(body, typeof idem === "string" ? idem : "", () => {
            const made =
              khachGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
              donGia(method, url, body, viewerOf(accountFromCookie(req.headers.cookie))) ??
              fakeResponse(spec, method, pathname, profile);
            return { status: made.status, body: made.body };
          });
          setTimeout(() => {
            if (r.drop === true) req.socket.destroy();
            else send({ status: r.status, body: r.body });
          }, r.wait ?? 0);
          return;
        }
        const account = accountFromCookie(req.headers.cookie);
        const diem = tichDiemGia(
          method,
          url,
          body,
          typeof idem === "string" ? idem : undefined,
          quyenTichDiem(account, accountPerms(account, spec.permissions)),
        );
        if (diem !== undefined && "drop" in diem) {
          req.socket.destroy();
          return;
        }
        send(
          denied ??
            diem ??
            chamSocNhomGia(method, url, body, typeof idem === "string" ? idem : undefined, req.headers.referer) ??
            chamSocGia(method, url, body, typeof idem === "string" ? idem : undefined, req.headers.referer) ??
            thanhToanGia(
              method,
              url,
              body,
              typeof idem === "string" ? idem : undefined,
              account,
              req.headers.referer,
            ) ??
            ctvGia(method, url, body, typeof idem === "string" ? idem : undefined, req.headers.referer) ??
            caiDatGia(method, url, body, typeof idem === "string" ? idem : undefined, req.headers.referer) ??
            khuyenMaiGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
            chienDichGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
            sinhNhatGia(method, url, body) ??
            flashGia(method, url, body) ??
            khachGia(method, url, body, typeof idem === "string" ? idem : undefined) ??
            suCoGia(method, url, body) ??
            goiLaiGia(method, url, body) ??
            yeuCauGia(method, url, body) ??
            donGia(method, url, body, viewerOf(account), (p) => accountPerms(account, spec.permissions).includes(p)) ??
            fakeResponse(spec, method, pathname, profile),
        );
      });
      return;
    }
    // Bán tại quầy: hóa đơn, phiếu trả, ca làm việc sống trong bộ nhớ.
    if (profile === "thuong" && pathname.startsWith("/api/v1/pos/")) {
      void readJSON(req).then((body) => {
        const idem = req.headers["idempotency-key"];
        const r = quayGia(
          req.method ?? "GET",
          url,
          body,
          typeof idem === "string" ? idem : undefined,
          accountFromCookie(req.headers.cookie),
        );
        if (r === undefined) send({ status: 404, body: { error: "not_found" } });
        else if ("drop" in r) req.socket.destroy();
        else send(r);
      });
      return;
    }
    const reply = fakeResponse(spec, req.method ?? "GET", pathname, profile);
    send(pathname === "/api/v1/me" ? { ...reply, body: hopChatGrants(sanPhamGrants(reply.body)) } : reply);

    function send(r: FakeResult & { raw?: string; headers?: Record<string, string> }) {
      if (r.hang === true) return; // hồ sơ "tai": không bao giờ trả lời
      if (r.raw !== undefined) {
        res.writeHead(r.status, r.headers);
        res.end(r.raw);
        return;
      }
      // Tài khoản giả chỉ ở hồ sơ thường; hồ sơ dữ liệu khó giữ nguyên.
      const body =
        profile === "thuong" && r.status < 300
          ? forAccount(accountFromCookie(req.headers.cookie), pathname, r.body)
          : r.body;
      res.writeHead(r.status, { "content-type": "application/json" });
      if (
        profile === "thuong" &&
        pathname === "/api/v1/me" &&
        r.status < 300 &&
        typeof body === "object" &&
        body !== null
      ) {
        // Quyền đang tắt ở trang điều khiển Hộp chat: bỏ sau cùng, vì tài khoản giả thay cả danh sách quyền.
        res.end(
          JSON.stringify(
            meTheoThu(
              hopChatGrants({
                ...Object(tichDiemGrants(websiteGrants(body), accountFromCookie(req.headers.cookie))),
                authMode: "password",
              }),
              req.headers.referer,
            ),
          ),
        );
        return;
      }
      res.end(r.status === 204 ? "" : JSON.stringify(body));
    }
  };
}
