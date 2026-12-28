// @vitest-environment jsdom
// Ô lọc kho của báo cáo: danh sách kho cần inventory.read, thiếu quyền thì không hiện ô và không gọi API.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { getMe, listWarehouses } from "../../api";
import { ReportFrame } from "./ReportFrame";
import { clientWrapper, newClient } from "./reportsTestkit";

vi.mock("../../api", async (orig) => ({ ...(await orig<object>()), getMe: vi.fn(), listWarehouses: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function mount(permissions: string[], url = "/") {
  const grants = permissions.map((permission) => ({ permission, scope: { type: "all", id: "" } }));
  vi.mocked(getMe).mockResolvedValue({ data: { userId: "u", email: "", grants }, response: new Response() } as never);
  vi.mocked(listWarehouses).mockResolvedValue({ data: [], response: new Response() } as never);
  render(
    <MemoryRouter initialEntries={[url]}>
      <ReportFrame title="Doanh thu">nội dung</ReportFrame>
    </MemoryRouter>,
    { wrapper: clientWrapper(newClient()) },
  );
}
const box = () => screen.queryByRole("combobox", { name: "Kho hàng" });

it("có quyền xem kho: hiện ô lọc", async () => {
  mount(["inventory.read"]);
  await waitFor(() => {
    expect(box()).not.toBeNull();
  });
  expect(listWarehouses).toHaveBeenCalled();
});

it("thiếu quyền xem kho: ẩn ô lọc, không gọi danh sách kho", async () => {
  mount(["report.sales.read"]);
  await waitFor(() => {
    expect(getMe).toHaveBeenCalled();
  });
  await new Promise((r) => setTimeout(r, 20));
  expect(box()).toBeNull();
  expect(listWarehouses).not.toHaveBeenCalled();
});

it("link có sẵn kho: giữ ô để người xem biết đang lọc và bỏ được", async () => {
  mount(["report.sales.read"], "/?kho=k1");
  await waitFor(() => {
    expect(box()).not.toBeNull();
  });
});
