// @vitest-environment jsdom
// Tạo phiếu trả: người không được xem SĐT gõ một phần số thì máy chủ từ chối, ô tìm phải chỉ cách gõ.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { ReturnList } from "./ReturnList";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("gõ một phần SĐT: hiện câu chỉ cách tìm", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/api/v1/me") {
        const grants = ["order.return.read", "order.return"].map((permission) => ({
          permission,
          scope: { type: "all" as const, id: "" },
        }));
        return Promise.resolve(meReply(grants));
      }
      if (pathname === "/api/v1/orders") return Promise.resolve(reply({ error: "query_too_short" }, 422));
      return Promise.resolve(reply({ items: [] }));
    }),
  );
  renderScreens([], "/x", [{ path: "/x", element: <ReturnList /> }]);
  fireEvent.click(await screen.findByRole("button", { name: "Thêm mới" }));
  const box = screen.getByLabelText("Tìm đơn khách trả");
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: "090000" } });
  await screen.findByText("Gõ đủ số hoặc 4 số cuối", {}, { timeout: 3000 });
});
