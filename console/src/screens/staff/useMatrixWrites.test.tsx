// @vitest-environment jsdom
// Tích ô của chính nhóm mình: menu và tab phải theo quyền mới ngay, không chờ một lệnh bị từ chối.
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createQueryClient, queryKey } from "../../app/queryClient";
import { reply } from "../../app/screenTestkit";
import { MATRIX_KEY, useMatrixWrites } from "./useMatrixWrites";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("tích xong thì đọc lại quyền của người đang dùng", async () => {
  const role = { key: "a", name: "Nhóm A", version: 1, ticked: ["r"], hasColumn: true };
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(reply({ ...role, version: 2, ticked: [] }))),
  );
  const qc = createQueryClient();
  qc.setQueryData(MATRIX_KEY, {
    rows: [{ id: "r", parentId: null, level: 3, name: "R", state: "ready" }],
    roles: [role],
  });
  qc.setQueryData(queryKey("identity.me"), { userId: "me" });
  const { result } = renderHook(() => useMatrixWrites(), {
    wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
  });
  act(() => {
    result.current.tick("a", "r", false);
  });
  await waitFor(() => {
    expect(qc.getQueryState(queryKey("identity.me"))?.isInvalidated).toBe(true);
  });
  expect(result.current.pending).toEqual([]);
});
