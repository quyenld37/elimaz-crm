// @vitest-environment jsdom
// Phân quyền màn Khách: thiếu quyền thì ẩn; SĐT bị che thì không gọi và không bao giờ gửi ngược lên.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { bodyOf, meReply, renderScreens, reply } from "../../app/screenTestkit";
import { screens } from "./route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const MASKED = "******6789";
const stats = { orderCount: 0, deliveredCount: 0, returnedCount: 0, totalSpent: 0, returnRateBp: 0 };
const address = {
  name: "Lan",
  phone: MASKED,
  line: "12 Lê Lợi",
  provinceCode: "01",
  provinceName: "Hà Nội",
  wardCode: "001",
  wardName: "Phường A",
};
const customer = {
  id: "c1",
  code: "KH1",
  fullName: "Nguyễn Lan",
  version: 1,
  stats,
  identities: [{ id: "p1", customerId: "c1", kind: "phone", value: MASKED, source: "staff", createdAt: "2026-01-01" }],
  addresses: [{ id: "a1", customerId: "c1", address, isDefault: true, version: 1 }],
};

function api(perms: string[]) {
  const paths: string[] = [];
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const { pathname } = new URL(req.url);
      paths.push(pathname);
      if (req.method !== "GET") {
        bodies.push(await bodyOf(req));
        return reply(customer);
      }
      if (pathname === "/api/v1/me")
        return meReply(perms.map((p) => ({ permission: p, scope: { type: "all", id: "" } })));
      if (pathname === "/api/v1/customers/counts")
        return reply({ total: 1, tabs: { buyMany: 0, buyOften: 0, buyLapsed: 0 } });
      if (pathname === "/api/v1/customers")
        return reply({ items: [{ id: "c1", code: "KH1", fullName: "Nguyễn Lan", phones: [MASKED], stats }] });
      if (pathname === "/api/v1/customers/c1") return reply(customer);
      return reply({ items: [] });
    }),
  );
  return { paths, bodies };
}

const noTel = () => {
  expect(document.querySelectorAll('a[href^="tel:"]')).toHaveLength(0);
};

it("chỉ xem danh sách: không Thêm, không menu dòng, không tab Đã xóa, không mở hồ sơ", async () => {
  const { paths } = api(["customer.read"]);
  renderScreens(screens, "/khach?khach=c1&sua=moi");
  await screen.findByText("Nguyễn Lan");
  expect(screen.queryByRole("button", { name: "Nguyễn Lan" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Thao tác với/u })).toBeNull();
  expect(screen.queryByRole("tab", { name: /Đã xóa/u })).toBeNull();
  expect(screen.queryByRole("button", { name: /Thêm|Tạo/u })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(paths).not.toContain("/api/v1/customers/c1");
  expect(paths).not.toContain("/api/v1/deleted-customers");
});

it("SĐT che: hồ sơ không có đường gọi", async () => {
  api(["customer.read", "customer.detail", "customer.write"]);
  renderScreens(screens, "/khach?khach=c1");
  await screen.findByRole("heading", { name: "Nguyễn Lan" });
  expect(screen.getAllByText(MASKED).length).toBeGreaterThan(0);
  noTel();
});

it("SĐT che: sửa địa chỉ không gửi phone; địa chỉ mới không điền sẵn số che", async () => {
  const { bodies } = api(["customer.read", "customer.detail", "customer.write"]);
  renderScreens(screens, "/khach?sua=c1");
  fireEvent.click(await screen.findByRole("button", { name: "Sửa" }));
  expect(screen.getByLabelText("SĐT người nhận")).toHaveProperty("value", "");
  fireEvent.change(screen.getByRole("textbox", { name: "Địa chỉ" }), { target: { value: "14 Lê Lợi" } });
  fireEvent.click(screen.getByRole("button", { name: "Lưu địa chỉ" }));
  await waitFor(() => {
    expect(bodies).toHaveLength(1);
  });
  expect(bodies[0]).toHaveProperty("address.line", "14 Lê Lợi");
  expect(bodies[0]).not.toHaveProperty("address.phone");
  expect(JSON.stringify(bodies)).not.toContain("*");

  fireEvent.click(await screen.findByRole("button", { name: "Thêm địa chỉ" }));
  expect(screen.getByLabelText("SĐT người nhận")).toHaveProperty("value", "");
});
