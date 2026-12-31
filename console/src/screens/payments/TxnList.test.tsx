// @vitest-environment jsdom
// Băng mất kết nối SePay: ai mở được màn cũng thấy (chủ shop 30/12/2026); đường sang Cài đặt chỉ cho người cài được.
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { formatDateTime } from "../../shared/khung";
import { TxnList } from "./TxnList";
import { lostText } from "./txnRules";

const PATH = "/don/xac-nhan-thanh-toan";
const STATUS = "/api/v1/payments/connection-status";
const STAFF = ["cash.payments.record"];
const LOST = { connected: false, since: "2026-01-05T02:15:00Z" };

// jsdom không có scrollTo; danh sách cuộn về đầu khi đổi trang.
beforeAll(() => {
  Element.prototype.scrollTo = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(permissions: readonly string[], status: () => Response) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const { pathname } = new URL(req.url);
      asked.push(pathname);
      if (pathname === "/api/v1/me")
        return Promise.resolve(
          meReply(permissions.map((permission) => ({ permission, scope: { type: "all", id: "" } }))),
        );
      if (pathname === STATUS) return Promise.resolve(status());
      if (pathname.endsWith("/counts")) return Promise.resolve(reply({ all: 0, waiting: 0, paid: 0, review: 0 }));
      return Promise.resolve(reply({ items: [] }));
    }),
  );
  const view = renderScreens(
    [{ path: PATH, label: "", group: "Đơn hàng", permission: "cash.payments.record", order: 1, element: <TxnList /> }],
    PATH,
  );
  const settled = () =>
    waitFor(() => {
      expect(asked).toContain(STATUS);
      expect(view.qc.isFetching()).toBe(0);
    });
  return { asked, settled };
}

it("người không phải chủ shop: thấy băng, không có đường sang Cài đặt, không đọc tài khoản ngân hàng", async () => {
  const { asked } = open(STAFF, () => reply(LOST));
  const banner = await screen.findByRole("alert");
  expect(banner.textContent).toBe(
    `CRM không hỏi được SePay từ ${formatDateTime(LOST.since)}. CRM chưa kiểm lại được tiền về, tiền có thể ghi vào đơn chậm.`,
  );
  expect(screen.queryByRole("link", { name: "Kiểm lại ở Cài đặt" })).toBeNull();
  expect(asked).not.toContain("/api/v1/payment-accounts");
});

it("người cài được thanh toán: băng kèm đường sang Cài đặt", async () => {
  open([...STAFF, "payment.settings.manage"], () => reply(LOST));
  const link = await screen.findByRole("link", { name: "Kiểm lại ở Cài đặt" });
  expect(link.getAttribute("href")).toBe("/cai-dat/thanh-toan");
});

it("đang nối: không có băng", async () => {
  const { settled } = open(STAFF, () => reply({ connected: true }));
  await settled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("đọc trạng thái lỗi: không báo mất kết nối, màn vẫn dùng được", async () => {
  const { settled } = open(STAFF, () => reply({ error: "internal", request_id: "t" }, 500));
  await settled();
  expect(screen.queryByText(/mất kết nối/u)).toBeNull();
  expect(screen.getByText("Chưa có giao dịch nào")).toBeDefined();
});

it.each([
  ["unavailable", "CRM không hỏi được SePay từ {since}. CRM chưa kiểm lại được tiền về, tiền có thể ghi vào đơn chậm."],
  [
    "credentials",
    "Khóa API SePay sai hoặc hết hạn từ {since}. CRM chưa kiểm lại được tiền về, tiền có thể ghi vào đơn chậm.",
  ],
  [
    "account_missing",
    "SePay không thấy tài khoản nhận tiền của shop từ {since}. CRM chưa kiểm lại được tiền về, tiền có thể ghi vào đơn chậm.",
  ],
  [
    "bank_inactive",
    "Tài khoản ngân hàng đang mất kết nối bên SePay từ {since}. Tiền về sẽ không ghi vào đơn cho tới khi nối lại tài khoản trong SePay.",
  ],
])("băng nói đúng nguyên nhân %s", async (cause, text) => {
  open(STAFF, () => reply({ ...LOST, cause }));
  const banner = await screen.findByRole("alert");
  expect(banner.textContent).toBe(text.replace("{since}", formatDateTime(LOST.since)));
});

it("chỉ khi ngân hàng mất kết nối bên SePay mới nói tiền không về", () => {
  for (const cause of ["unavailable", "credentials", "account_missing", undefined] as const)
    expect(lostText(cause, "")).not.toMatch(/sẽ không/u);
  expect(lostText("bank_inactive", "")).toMatch(/sẽ không ghi vào đơn/u);
});
