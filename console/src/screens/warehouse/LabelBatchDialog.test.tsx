// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LabelBatchDialog } from "./LabelBatchDialog";

vi.mock("../../api", async (orig) => ({
  ...(await orig<typeof import("../../api")>()),
  getLabelBatch: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(cleanup);

describe("LabelBatchDialog", () => {
  it("in từ khung đơn (đơn không có trong trang danh sách): tiêu đề đếm theo lô máy chủ trả, không '0 vận đơn'", () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <LabelBatchDialog
          created={{
            batches: [{ id: "b1", carrierAccountId: "a1", count: 1 }],
            skipped: [],
          }}
          rows={[]}
          canReadAccounts={false}
          onClose={() => undefined}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("dialog", { name: "In nhãn · 1 vận đơn" })).toBeTruthy();
    expect(screen.queryByText(/hết hạn sau 5 phút/u)).toBeNull();
  });
});
