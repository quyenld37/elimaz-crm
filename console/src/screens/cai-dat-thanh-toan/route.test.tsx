// @vitest-environment jsdom
// Màn Tài khoản ngân hàng: đăng ký đúng đường và quyền; khóa gõ vào chỉ đi trong yêu cầu ghi khóa.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PaymentAccount } from "../../api";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { screens } from "./route";

const grants = (...names: string[]) =>
  names.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }));
const ACCOUNT: PaymentAccount = {
  id: "tk1",
  provider: "sepay",
  bankBin: "970422",
  bankName: "MBBank",
  accountNumber: "0123456789",
  accountName: "HKD ELIMAZ",
  hasApiKey: false,
  hasWebhookKey: false,
  webhookUrl: "https://hooks.elimaz.test/hooks/sepay/ma-rieng",
  status: "active",
  version: 3,
};

/** API giả của người cài được thanh toán: hai công tắc đang tắt, một tài khoản. */
const stub = (account: PaymentAccount) =>
  stubApi(
    emptyWrites(),
    (_f, path) => {
      if (path === "/api/v1/me") return meReply(grants("payment.settings.manage"));
      if (path === "/api/v1/settings/payment") {
        return reply({ webCheckoutEnabled: false, orderLinkEnabled: false, expiresMinutes: 30, version: 0 });
      }
      return reply({ items: [account] });
    },
    () => reply({ ...account, hasApiKey: true, hasWebhookKey: true, version: account.version + 1 }),
  );

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("route.tsx khai đúng path, nhãn, nhóm, quyền, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/cai-dat/thanh-toan", "Tài khoản ngân hàng", "Hệ thống", "payment.settings.manage", false, [], 7],
  ]);
  const s = screens[0];
  if (s === undefined) throw new Error("thiếu màn");
  expect(canSee(grants("order.settings.manage"), s)).toBe(false);
});

it("đổi khóa: khóa chỉ nằm trong yêu cầu ghi khóa, kèm version; chưa đủ khóa thì công tắc mờ", async () => {
  const fake = stub(ACCOUNT);
  renderScreens(screens, "/cai-dat/thanh-toan");
  const web = await screen.findByRole("switch", { name: "Nhận chuyển khoản QR trên web" });
  expect(web).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Thêm mới" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Sửa" }));
  fireEvent.change(await screen.findByLabelText("Khóa API"), { target: { value: "api-thu" } });
  fireEvent.change(screen.getByLabelText("Khóa webhook"), { target: { value: "hook-thu" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu tài khoản" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  expect(fake.writes[0]).toMatchObject({
    method: "PUT",
    path: "/api/v1/payment-accounts/tk1/credentials",
    body: { apiKey: "api-thu", webhookKey: "hook-thu", version: 3 },
  });
  expect(fake.writes[0]?.key).toBeTruthy();
});

it("máy chủ chưa đặt tên miền nhận webhook: hiện đường dẫn, không tự ghép tên miền của CRM", async () => {
  stub({ ...ACCOUNT, webhookUrl: "/hooks/sepay/ma-rieng" });
  renderScreens(screens, "/cai-dat/thanh-toan");
  expect(await screen.findByLabelText("Địa chỉ nhận webhook")).toHaveProperty("value", "/hooks/sepay/ma-rieng");
});

it("địa chỉ webhook hiện đúng như máy chủ trả, không ghép tên miền của CRM; Kiểm tra kết nối gửi lệnh kiểm kèm khóa chống trùng", async () => {
  const fake = stub({ ...ACCOUNT, hasApiKey: true, hasWebhookKey: true });
  renderScreens(screens, "/cai-dat/thanh-toan");
  expect(await screen.findByLabelText("Địa chỉ nhận webhook")).toHaveProperty(
    "value",
    "https://hooks.elimaz.test/hooks/sepay/ma-rieng",
  );
  fireEvent.click(screen.getByRole("button", { name: "Kiểm tra kết nối" }));
  await waitFor(() => {
    expect(fake.writes).toHaveLength(1);
  });
  expect(fake.writes[0]).toMatchObject({ method: "POST", path: "/api/v1/payment-accounts/tk1/check" });
  expect(fake.writes[0]?.key).toBeTruthy();
  expect(await screen.findByText("Đang kiểm kết nối với SePay…")).toBeTruthy();
  expect(await screen.findByRole("switch", { name: "Nhận chuyển khoản QR trên web" })).toHaveProperty(
    "disabled",
    false,
  );
});
