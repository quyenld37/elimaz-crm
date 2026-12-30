// @vitest-environment jsdom
// Màn Tài khoản ngân hàng: đăng ký đúng đường và quyền; khóa gõ vào chỉ đi trong yêu cầu ghi khóa.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { canSee } from "../../app/nav";
import { routeRows } from "../../app/routeTestkit";
import { emptyWrites, meReply, renderScreens, reply, stubApi } from "../../app/screenTestkit";
import { PERM_PAYMENT_SETTINGS_TEMP } from "../../shared/paymentSettings";
import { screens } from "./route";
import { toast } from "sonner";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grants = (...names: string[]) =>
  names.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } }));
const ACCOUNT = {
  id: "tk1",
  provider: "sepay",
  bankBin: "970422",
  bankName: "MBBank",
  accountNumber: "0368222888",
  accountName: "HKD ELIMAZ",
  hasApiKey: false,
  hasWebhookKey: false,
  status: "active",
  version: 3,
};

it("route.tsx khai đúng path, nhãn, nhóm, quyền tạm, order", () => {
  expect(routeRows(screens)).toEqual([
    ["/cai-dat/thanh-toan", "Tài khoản ngân hàng", "Hệ thống", PERM_PAYMENT_SETTINGS_TEMP, false, [], 7],
  ]);
  const s = screens[0];
  if (s === undefined) throw new Error("thiếu màn");
  expect(canSee(grants("order.settings.manage"), s)).toBe(false);
});

it("đổi khóa: khóa chỉ nằm trong yêu cầu ghi khóa, kèm version; chưa đủ khóa thì công tắc mờ", async () => {
  const fake = stubApi(
    emptyWrites(),
    (_f, path) => {
      if (path === "/api/v1/me") return meReply(grants(PERM_PAYMENT_SETTINGS_TEMP));
      if (path === "/api/v1/settings/payment") {
        return reply({ webCheckoutEnabled: false, orderLinkEnabled: false, expiresMinutes: 30, version: 1 });
      }
      return reply({ items: [ACCOUNT] });
    },
    () => reply({ ...ACCOUNT, hasApiKey: true, hasWebhookKey: true, version: 4 }),
  );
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

it("kiểm tra kết nối: hỏi lại theo nhịp tới khi có kết quả mới thì báo", async () => {
  const success = vi.spyOn(toast, "success");
  let reads = 0;
  stubApi(
    emptyWrites(),
    (f, path) => {
      if (path === "/api/v1/me") return meReply(grants(PERM_PAYMENT_SETTINGS_TEMP));
      if (path === "/api/v1/settings/payment") {
        return reply({ webCheckoutEnabled: false, orderLinkEnabled: false, expiresMinutes: 30, version: 1 });
      }
      // Lần đọc ngay sau khi bấm chưa có kết quả; lần theo nhịp mới có.
      const answered = f.writes.length > 0 && ++reads > 1;
      const checked = answered ? { lastCheckAt: "2026-12-30T07:00:00Z", lastCheckResult: "ok" } : {};
      return reply({ items: [{ ...ACCOUNT, hasApiKey: true, hasWebhookKey: true, ...checked }] });
    },
    () => reply({ jobId: "v1" }, 202),
  );
  renderScreens(screens, "/cai-dat/thanh-toan");
  fireEvent.click(await screen.findByRole("button", { name: "Kiểm tra kết nối" }));
  await waitFor(
    () => {
      expect(success).toHaveBeenCalledWith("Đã kết nối");
    },
    { timeout: 4_000 },
  );
  expect(await screen.findByText("Đã nối, chưa thấy SePay gọi về")).toBeTruthy();
});
