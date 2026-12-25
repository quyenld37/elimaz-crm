// @vitest-environment jsdom
// Quyền đổi giữa chừng và lúc chưa tải xong quyền: lệnh ghi bị 403 thì báo để tải lại getMe; menu không vẽ như không có
// quyền; khối cần quyền chưa gửi request.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { useStaff } from "../screens/don/useStaff";
import { Layout } from "../shell/Layout";
import { ApiError, onForbidden } from "./errors";
import { useWriteAction } from "./idempotency";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("lệnh ghi 403 thì báo cho người nghe; lỗi khác thì không", async () => {
  const heard = vi.fn();
  const off = onForbidden(heard);
  let status = 409;
  const { result } = renderHook(() =>
    useWriteAction(() => Promise.reject(new ApiError({ status, code: "forbidden", details: {} }))),
  );
  await act(() => result.current.run({ n: 1 }));
  expect(heard).not.toHaveBeenCalled();
  status = 403;
  await act(() => result.current.run({ n: 2 }));
  expect(heard).toHaveBeenCalledOnce();
  off();
});

it("menu đang tải quyền: vẽ trạng thái tải, không vẽ menu", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const ui = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Layout screens={[]} grants={[]} email="" loading banner={null}>
          {null}
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(ui.getByRole("status", { name: "Đang tải menu" })).toBeTruthy();
  expect(ui.queryByText("Khách hàng")).toBeNull();
});

it("chưa rõ quyền thì khối cần quyền chưa gửi request", async () => {
  const seen: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((req: Request) => {
      seen.push(new URL(req.url).pathname);
      return new Promise<Response>(() => undefined);
    }),
  );
  const qc = new QueryClient();
  renderHook(useStaff, {
    wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  });
  await act(() => Promise.resolve());
  expect(seen).toEqual(["/api/v1/me"]);
});
