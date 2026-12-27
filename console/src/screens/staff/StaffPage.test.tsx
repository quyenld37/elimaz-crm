// @vitest-environment jsdom
// Hàng tab tự cuộn tới tab đang đứng đúng một lần: cuộn lại ở mỗi lần vẽ thì điện thoại tích một ô là nhảy về đầu trang.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { StaffPage } from "./StaffPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("tích một ô thì trang không tự cuộn", async () => {
  const role = { key: "a", name: "Nhóm A", version: 1, ticked: [] as string[], hasColumn: true };
  const rows = [{ id: "r", parentId: null, level: 3, name: "Dòng", state: "ready" }];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const { pathname } = new URL(req.url, "http://x");
      if (pathname === "/api/v1/me") {
        return Promise.resolve(meReply([{ permission: "identity.roles.manage", scope: { type: "all", id: "" } }]));
      }
      if (pathname === "/api/v1/identity/users/basic") return Promise.resolve(reply([]));
      if (req.method === "PUT") return Promise.resolve(reply({ ...role, version: 2, ticked: ["r"] }));
      return Promise.resolve(reply({ rows, roles: [role] }));
    }),
  );
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
  renderScreens([], "/nhan-vien?tab=phan-quyen-nhom", [{ path: "/nhan-vien", element: <StaffPage /> }]);
  const box = await screen.findByRole("checkbox", { name: "Nhóm A: Dòng" });
  const before = scroll.mock.calls.length;
  expect(before).toBeGreaterThan(0);
  fireEvent.click(box);
  await waitFor(() => {
    expect(box).toHaveProperty("checked", true);
  });
  expect(scroll.mock.calls.length).toBe(before);
});
