// @vitest-environment jsdom
// Màn Tồn kho (kế hoạch M1 Task 51): gửi đúng tham số listBalances (kho đầu tiên, onlyShort, q sau khi ngừng gõ),
// dòng có thể bán âm ghi rõ bằng chữ, trạng thái trống. Fetch giả trả đúng kiểu của client sinh.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { Balance, BalancePage, Grant, Me, Warehouse } from "../../api";
import { queryKey } from "../../app/queryClient";
import { Balances, discontinued, signed, TEXT_NO_SHORT, TEXT_NO_WAREHOUSE } from "./Balances";

const W1 = "0195f3b2-0000-7000-8000-00000000a001";
const W2 = "0195f3b2-0000-7000-8000-00000000a002";

function bal(sku: string, s: Partial<Balance>): Balance {
  const b: Balance = {
    variantId: `0195f3b2-0000-7000-8000-${sku
      .padStart(12, "0")
      .slice(-12)
      .replace(/[^0-9a-f]/gi, "0")}`,
    sku,
    barcode: "2000000000015",
    productCode: sku,
    productName: "Quần âu",
    color: "Đen",
    size: "M",
    productStatus: "active",
    variantStatus: "active",
    onHand: 0,
    held: 0,
    inTransit: 0,
    damaged: 0,
    available: 0,
    ...s,
  };
  b.available = b.onHand - b.damaged - b.held - b.inTransit;
  return b;
}

let warehouses: Warehouse[];
let pages: Record<string, Balance[]>;
let calls: URLSearchParams[];
let me: Me;
/** Máy chủ còn trang sau (có nextCursor). */
let more = false;

beforeEach(() => {
  more = false;
  warehouses = [
    { id: W1, code: "MAIN", name: "Kho chính", status: "active" },
    { id: W2, code: "PHU", name: "Kho phụ", status: "active" },
  ];
  pages = { [W1]: [bal("QU1", { onHand: 2, held: 4 }), bal("AO2", { onHand: 5 })], [W2]: [] };
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const url = new URL(input.url);
      const body = (b: unknown) =>
        Promise.resolve(new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } }));
      if (url.pathname === "/api/v1/inventory/warehouses") return body(warehouses);
      if (url.pathname === "/api/v1/me") return body(me);
      calls.push(url.searchParams);
      let items = pages[url.searchParams.get("warehouseId") ?? ""] ?? [];
      if (url.searchParams.get("onlyShort") === "true") items = items.filter((b) => b.available < 0);
      const page: BalancePage = { items, ...(more ? { nextCursor: "c1" } : {}) };
      return body(page);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grantsOf = (...perms: string[]): Grant[] =>
  ["inventory.read", ...perms].map((permission) => ({ permission, scope: { type: "all", id: "" } }));

/** Dựng màn với /api/v1/me có sẵn như khung (mặc định chỉ quyền xem kho). */
function renderScreen(grants: Grant[] = grantsOf()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  me = { userId: "u1", email: "lan@elimaz.vn", grants };
  qc.setQueryData(queryKey("identity.me"), me);
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Balances />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Balances", () => {
  it("gọi tồn của kho đầu tiên; dòng âm có chữ thiếu so với phần giữ", async () => {
    renderScreen();
    // Theo mẫu (mặc định): mỗi mã là một mẫu riêng vì productCode khác nhau.
    fireEvent.click(await screen.findByRole("radio", { name: "Theo mã" }));
    const row = (await screen.findByText(/QU1 · 2000/)).closest("tr");
    expect(row).not.toBeNull();
    const r = within(row as HTMLElement);
    expect(r.getByText("−2")).toBeTruthy();
    expect(r.getByText("Thiếu 2 so với phần giữ")).toBeTruthy();
    expect(calls[0]?.get("warehouseId")).toBe(W1);
    expect(calls[0]?.get("onlyShort")).toBeNull();
  });

  it('bật lọc "Thiếu so với phần giữ" gửi onlyShort=true; kho không có dòng thiếu → câu trống và Tắt lọc', async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Tồn kho" });
    fireEvent.click(screen.getByRole("button", { name: "Thiếu so với phần giữ" }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("onlyShort")).toBe("true");
    });
    await waitFor(() => {
      expect(screen.queryByText("AO2")).toBeNull();
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Kho" }), { target: { value: W2 } });
    expect(await screen.findByText(TEXT_NO_SHORT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tắt lọc" }));
    expect(await screen.findByText("Kho phụ chưa có hàng")).toBeTruthy();
    expect(calls.at(-1)?.get("onlyShort")).toBeNull();
  });

  it("chỉ có kho API trả (phạm vi w1): không có lựa chọn w2, không gọi w2", async () => {
    warehouses = [{ id: W1, code: "MAIN", name: "Kho chính", status: "active" }];
    renderScreen();
    await screen.findByRole("table", { name: "Tồn kho" });
    const opts = within(screen.getByRole("combobox", { name: "Kho" })).getAllByRole("option");
    expect(opts.map((o) => o.textContent)).toEqual(["Kho chính"]);
    expect(calls.every((p) => p.get("warehouseId") === W1)).toBe(true);
  });

  it("không được xem kho nào: không gọi tồn", async () => {
    warehouses = [];
    renderScreen();
    expect(await screen.findByText(TEXT_NO_WAREHOUSE)).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it("quyền xem: không có nút tạo phiếu; quyền soạn phiếu (Task 328): Tạo phiếu kho, kho trống có Tạo phiếu nhập", async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Tồn kho" });
    expect(screen.queryByRole("link", { name: "Tạo phiếu kho" })).toBeNull();
    cleanup();
    renderScreen(grantsOf("inventory.documents.create"));
    expect((await screen.findByRole("link", { name: "Tạo phiếu kho" })).getAttribute("href")).toBe("/kho/phieu/moi");
    fireEvent.change(await screen.findByRole("combobox", { name: "Kho" }), { target: { value: W2 } });
    expect((await screen.findByRole("link", { name: "Tạo phiếu nhập" })).getAttribute("href")).toBe(
      "/kho/phieu/moi?kind=import",
    );
  });

  // E-01: máy chủ kiểm quyền soạn phiếu theo kho. Nút đầu trang: có quyền soạn ở ít nhất một kho; nút "Tạo phiếu nhập"
  // của kho trống: theo đúng kho đang xem.
  it("quyền soạn chỉ ở kho chính: có Tạo phiếu kho, kho phụ trống không có Tạo phiếu nhập", async () => {
    const atW1: Grant = { permission: "inventory.documents.create", scope: { type: "warehouse", id: W1 } };
    renderScreen([...grantsOf(), atW1]);
    expect(await screen.findByRole("link", { name: "Tạo phiếu kho" })).toBeTruthy();
    fireEvent.change(await screen.findByRole("combobox", { name: "Kho" }), { target: { value: W2 } });
    expect(await screen.findByText("Kho phụ chưa có hàng")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Tạo phiếu nhập" })).toBeNull();
    cleanup();
    const atW2: Grant = { permission: "inventory.documents.create", scope: { type: "warehouse", id: W2 } };
    renderScreen([...grantsOf(), atW2]);
    fireEvent.change(await screen.findByRole("combobox", { name: "Kho" }), { target: { value: W2 } });
    expect(await screen.findByRole("link", { name: "Tạo phiếu nhập" })).toBeTruthy();
  });

  it("mặc định gom theo mẫu: dòng mẫu có số cộng, Tạm giữ, Tồn trong kho; bấm ▸ mở các mã", async () => {
    pages = {
      [W1]: [
        bal("DAM-S", {
          productCode: "DAM0123",
          productName: "Đầm suông",
          size: "S",
          onHand: 10,
          damaged: 1,
          held: 2,
          inTransit: 3,
        }),
        bal("DAM-M", { productCode: "DAM0123", productName: "Đầm suông", size: "M", onHand: 12, held: 1 }),
      ],
      [W2]: [],
    };
    renderScreen();
    const table = await screen.findByRole("table", { name: "Tồn kho" });
    const heads = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual(["Mẫu", "Tồn", "Tồn trong kho", "Lỗi", "Tạm giữ", "Đang giao", "Có thể bán"]);
    const group = (await screen.findByText("Đầm suông")).closest("tr") as HTMLElement;
    const cells = within(group)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    // Tồn 22, Tồn trong kho 22 − 3 = 19, Lỗi 1, Tạm giữ 3, Đang giao 3, Có thể bán 15.
    expect(cells.slice(1)).toEqual(["22", "19", "1", "3", "3", "15"]);
    expect(within(group).getByText(/DAM0123 · 2 mã/)).toBeTruthy();
    expect(screen.queryByText(/DAM-S ·/)).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Mở DAM0123" }));
    expect(await screen.findByText(/DAM-S ·/)).toBeTruthy();
    expect(screen.getByText(/DAM-M ·/)).toBeTruthy();
  });

  it("dòng mẫu có mã thiếu ghi số mã thiếu; Theo mã không có cột Mẫu mà là Mã hàng", async () => {
    renderScreen();
    expect(await screen.findByText(/QU1 · 1 mã · 1 mã thiếu/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Theo mã" }));
    expect(await screen.findByRole("columnheader", { name: "Mã hàng" })).toBeTruthy();
  });

  it("còn trang sau: theo mẫu có dòng nhắc số cộng chỉ tính mã đã tải; theo mã thì không", async () => {
    more = true;
    renderScreen();
    expect(await screen.findByText(/Số cộng theo mẫu chỉ tính các mã đã tải/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Theo mã" }));
    await waitFor(() => {
      expect(screen.queryByText(/Số cộng theo mẫu chỉ tính các mã đã tải/)).toBeNull();
    });
  });

  it("dấu trừ thật và ngừng bán", () => {
    expect(signed(-3)).toBe("−3");
    expect(signed(4)).toBe("4");
    expect(discontinued(bal("X", { variantStatus: "discontinued" }))).toBe(true);
    expect(discontinued(bal("X", { productStatus: "draft" }))).toBe(false);
  });
});
