// @vitest-environment jsdom
// Màn Tồn kho (kế hoạch M1 Task 51; Task 597: ô tóm tắt, nhãn lọc nhanh có số, tổng theo mẫu và ảnh của máy chủ): gửi
// đúng tham số listBalances (kho đầu tiên, lọc, q sau khi ngừng gõ), dòng có thể bán âm ghi rõ bằng chữ, trạng thái
// trống. Fetch giả trả đúng kiểu của client sinh.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { Balance, BalanceCounts, BalancePage, BalanceProduct, Grant, Me, Warehouse } from "../../api";
import { queryKey } from "../../app/queryClient";
import { Balances, discontinued, signed, stockChip, TEXT_NO_SHORT, TEXT_NO_WAREHOUSE } from "./Balances";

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
/** BalancePage.products của mọi trang (tổng theo mẫu của máy chủ). */
let products: BalanceProduct[];
let counts: BalanceCounts;
/** countBalances trả 500. */
let countsFail = false;
/** countBalances chờ tới khi gọi releaseCounts (thử trạng thái đang tải). */
let countsGate: Promise<void> | null = null;
let calls: URLSearchParams[];
let countCalls: URLSearchParams[];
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
  products = [];
  counts = {
    variants: 1103,
    availableUnits: 2418,
    availableVariants: 1062,
    heldUnits: 96,
    lowStock: 14,
    outOfStock: 41,
    shortage: 2,
  };
  countsFail = false;
  countsGate = null;
  calls = [];
  countCalls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: Request) => {
      const url = new URL(input.url);
      const body = (b: unknown) =>
        Promise.resolve(new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } }));
      if (url.pathname === "/api/v1/inventory/warehouses") return body(warehouses);
      if (url.pathname === "/api/v1/me") return body(me);
      if (url.pathname === "/api/v1/inventory/balances/counts") {
        countCalls.push(url.searchParams);
        if (countsGate !== null) return countsGate.then(() => body(counts));
        if (countsFail)
          return Promise.resolve(
            new Response(JSON.stringify({ error: "internal", request_id: "r1" }), {
              status: 500,
              headers: { "Content-Type": "application/json" },
            }),
          );
        return body(counts);
      }
      calls.push(url.searchParams);
      let items = pages[url.searchParams.get("warehouseId") ?? ""] ?? [];
      if (url.searchParams.get("onlyShort") === "true") items = items.filter((b) => b.available < 0);
      if (url.searchParams.get("stock") === "low") items = items.filter((b) => b.available > 0 && b.available <= 2);
      if (url.searchParams.get("stock") === "out") items = items.filter((b) => b.available === 0);
      // Trang thứ hai (có cursor) rỗng và hết: bảng tự lấy tiếp cho đủ trang cũng không nhân đôi dòng.
      const hasCursor = url.searchParams.get("cursor") !== null;
      if (hasCursor) items = [];
      const page: BalancePage = { items, products, ...(more && !hasCursor ? { nextCursor: "c1" } : {}) };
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

/** Dòng mẫu có tên name và chữ của các ô. */
async function groupRow(name: string) {
  const group = (await screen.findByText(name)).closest("tr") as HTMLElement;
  const cells = within(group)
    .getAllByRole("cell")
    .map((c) => c.textContent);
  return { group, cells };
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
    expect(r.getByText("Thiếu 2")).toBeTruthy();
    expect(calls[0]?.get("warehouseId")).toBe(W1);
    expect(calls[0]?.get("onlyShort")).toBeNull();
  });

  it('nhãn "Thiếu so với phần giữ" gửi onlyShort=true; kho không có dòng thiếu → câu trống và Tắt lọc', async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Tồn kho" });
    fireEvent.click(screen.getByRole("tab", { name: /^Thiếu so với phần giữ/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("onlyShort")).toBe("true");
    });
    expect(calls.at(-1)?.get("stock")).toBeNull();
    await waitFor(() => {
      expect(screen.queryByText("AO2")).toBeNull();
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Kho" }), { target: { value: W2 } });
    expect(await screen.findByText(TEXT_NO_SHORT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tắt lọc" }));
    expect(await screen.findByText("Kho phụ chưa có hàng")).toBeTruthy();
    expect(calls.at(-1)?.get("onlyShort")).toBeNull();
  });

  it("4 ô tóm tắt lấy số countBalances của kho đang xem (tính trên cả kho)", async () => {
    renderScreen();
    const tiles = await screen.findByRole("group", { name: "Tóm tắt tồn kho" });
    const t = within(tiles);
    expect(t.getByText("2.418")).toBeTruthy();
    expect(t.getByText("cái · 1.062 mã")).toBeTruthy();
    expect(t.getByText("96")).toBeTruthy();
    expect(t.getByRole("button", { name: /Hết hàng\s*41/ })).toBeTruthy();
    const short = t.getByRole("button", { name: /Thiếu so với phần giữ\s*2/ });
    expect(short.className).toContain("ui-stat-alert");
    expect(countCalls[0]?.get("warehouseId")).toBe(W1);
    fireEvent.change(screen.getByRole("combobox", { name: "Kho" }), { target: { value: W2 } });
    await waitFor(() => {
      expect(countCalls.at(-1)?.get("warehouseId")).toBe(W2);
    });
  });

  it("nhãn lọc nhanh có số; Sắp hết gửi stock=low, Hết hàng stock=out, Tất cả bỏ lọc", async () => {
    pages = {
      [W1]: [bal("A1", { onHand: 2 }), bal("A2", { onHand: 9 }), bal("A3", { onHand: 1, damaged: 1 })],
      [W2]: [],
    };
    renderScreen();
    const tabs = await screen.findByRole("tablist", { name: "Lọc nhanh" });
    await waitFor(() => {
      expect(within(tabs).getByRole("tab", { name: /Sắp hết/ }).textContent).toContain("14");
    });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((x) => x.textContent),
    ).toEqual(["Tất cả 99+", "Sắp hết 14", "Hết hàng 41", "Thiếu so với phần giữ 2"]);
    fireEvent.click(within(tabs).getByRole("tab", { name: /Sắp hết/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("stock")).toBe("low");
    });
    expect(calls.at(-1)?.get("onlyShort")).toBeNull();
    fireEvent.click(within(tabs).getByRole("tab", { name: /Hết hàng/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("stock")).toBe("out");
    });
    fireEvent.click(within(tabs).getByRole("tab", { name: /Tất cả/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("stock")).toBeNull();
    });
  });

  it("bấm ô Hết hàng / Thiếu là lọc theo ô đó (nhãn cùng chọn); bấm lại ô đang lọc thì bỏ lọc", async () => {
    renderScreen();
    const tiles = await screen.findByRole("group", { name: "Tóm tắt tồn kho" });
    fireEvent.click(within(tiles).getByRole("button", { name: /Thiếu so với phần giữ/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("onlyShort")).toBe("true");
    });
    expect(
      within(tiles)
        .getByRole("button", { name: /Thiếu so với phần giữ/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("tab", { name: /^Thiếu so với phần giữ/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(within(tiles).getByRole("button", { name: /Hết hàng/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("stock")).toBe("out");
    });
    fireEvent.click(within(tiles).getByRole("button", { name: /Hết hàng/ }));
    await waitFor(() => {
      expect(calls.at(-1)?.get("stock")).toBeNull();
    });
    expect(screen.getByRole("tab", { name: /Tất cả/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("countBalances lỗi: ô tóm tắt báo lỗi riêng có Thử lại, nhãn không có số, bảng vẫn hiện", async () => {
    countsFail = true;
    renderScreen();
    expect(await screen.findByText(/Không tải được số tóm tắt/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Tóm tắt tồn kho" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Tất cả" }).textContent).toBe("Tất cả");
    expect(await screen.findByRole("table", { name: "Tồn kho" })).toBeTruthy();
    countsFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("group", { name: "Tóm tắt tồn kho" })).toBeTruthy();
  });

  it("đang tải số: không vẽ ô tóm tắt bằng số 0", async () => {
    let open: (() => void) | undefined;
    countsGate = new Promise<void>((r) => {
      open = r;
    });
    renderScreen();
    expect(await screen.findByText("Đang tải số tóm tắt…")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Tóm tắt tồn kho" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Sắp hết" }).textContent).toBe("Sắp hết");
    open?.();
    expect(await screen.findByRole("group", { name: "Tóm tắt tồn kho" })).toBeTruthy();
  });

  it("chỉ có kho API trả (phạm vi w1): không có lựa chọn w2, không gọi w2", async () => {
    warehouses = [{ id: W1, code: "MAIN", name: "Kho chính", status: "active" }];
    renderScreen();
    await screen.findByRole("table", { name: "Tồn kho" });
    const opts = within(screen.getByRole("combobox", { name: "Kho" })).getAllByRole("option");
    expect(opts.map((o) => o.textContent)).toEqual(["Kho · Kho chính"]);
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
    expect(heads).toEqual(["Mẫu", "Tình trạng", "Tồn", "Tồn trong kho", "Lỗi", "Tạm giữ", "Đang giao", "Có thể bán"]);
    const { group, cells } = await groupRow("Đầm suông");
    // Tồn 22, Tồn trong kho 22 − 3 = 19, Lỗi 1, Tạm giữ 3, Đang giao 3, Có thể bán 15.
    expect(cells.slice(2)).toEqual(["22", "19", "1", "3", "3", "15"]);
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

  it("dòng mẫu dùng tổng của máy chủ (mọi mã của mẫu, cả mã chưa tải) và ảnh bìa; mở ra chỉ có mã đã tải", async () => {
    more = true;
    pages = { [W1]: [bal("DAM-S", { productCode: "DAM0123", productName: "Đầm suông", onHand: 10 })], [W2]: [] };
    products = [
      {
        productId: "p1",
        productCode: "DAM0123",
        variantCount: 8,
        onHand: 58,
        held: 6,
        inTransit: 3,
        damaged: 3,
        available: 46,
        shortCount: 0,
        discontinued: false,
        cover: {
          imageId: "i1",
          status: "ready",
          variants: [{ width: 160, format: "jpeg", url: "https://img.test/d160.jpg" }],
        },
      },
    ];
    renderScreen();
    const { group, cells } = await groupRow("Đầm suông");
    expect(cells.slice(2)).toEqual(["58", "55", "3", "6", "3", "46"]);
    // Máy chủ còn trang: bảng tự lấy tiếp cho đủ trang, nên số mã đã tải có thể lớn hơn 1; chỉ cần vẫn ghi "đang hiện N/8".
    expect(within(group).getByText(/DAM0123 · đang hiện \d+\/8 mã/)).toBeTruthy();
    expect(within(group).getByRole("img", { name: "Đầm suông" }).getAttribute("src")).toBe("https://img.test/d160.jpg");
    expect(screen.queryByText(/Số cộng theo mẫu chỉ tính/)).toBeNull();
    fireEvent.click(within(group).getByRole("button", { name: "Mở DAM0123" }));
    expect(await screen.findByText(/DAM-S ·/)).toBeTruthy();
  });

  it("mẫu chưa có ảnh: khung trống có nhãn", async () => {
    renderScreen();
    expect(await screen.findAllByRole("img", { name: "Quần âu (chưa có ảnh)" })).toHaveLength(2);
  });

  it('công thức vào hộp "Cách tính" ở dòng mô tả, không còn dòng chữ dưới tiêu đề', async () => {
    renderScreen();
    await screen.findByRole("table", { name: "Tồn kho" });
    expect(screen.queryByText(/Có thể bán = Tồn/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Cách tính/ }));
    const dlg = await screen.findByRole("dialog", { name: "Cách tính tồn kho" });
    expect(within(dlg).getByText(/Tồn − Lỗi − Tạm giữ − Đang giao/)).toBeTruthy();
    expect(within(dlg).getByText(/Tồn trong kho/)).toBeTruthy();
  });

  it("S7: nút Kiểm kho cạnh Tạo phiếu kho, chỉ khi có quyền kiểm kho", async () => {
    renderScreen(grantsOf("inventory.documents.create"));
    await screen.findByRole("link", { name: "Tạo phiếu kho" });
    expect(screen.queryByRole("link", { name: "Kiểm kho" })).toBeNull();
    cleanup();
    renderScreen(grantsOf("inventory.documents.create", "inventory.stocktake"));
    expect((await screen.findByRole("link", { name: "Kiểm kho" })).getAttribute("href")).toBe("/kho/kiem-kho");
  });

  it("S22: mẫu mở ra hiện tối đa 4 mã, Xem thêm N mã hiện nốt", async () => {
    pages = {
      [W1]: ["S", "M", "L", "XL", "XXL", "3XL"].map((size) =>
        bal(`DAM-${size}`, { productCode: "DAM0123", productName: "Đầm suông", size, onHand: 5 }),
      ),
      [W2]: [],
    };
    renderScreen();
    const { group } = await groupRow("Đầm suông");
    fireEvent.click(within(group).getByRole("button", { name: "Mở DAM0123" }));
    expect(await screen.findByText(/DAM-XL ·/)).toBeTruthy();
    expect(screen.queryByText(/DAM-XXL ·/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Xem thêm 2 mã của DAM0123" }));
    expect(await screen.findByText(/DAM-3XL ·/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Xem thêm/ })).toBeNull();
  });

  it("S18: nút Quét mã chuyển sang Theo mã và đưa con trỏ vào ô tìm; có thể bán ≤ 2 có chip Sắp hết", async () => {
    pages = { [W1]: [bal("A1", { onHand: 2 })], [W2]: [] };
    renderScreen();
    const table = await screen.findByRole("table", { name: "Tồn kho" });
    expect((await within(table).findAllByText("Sắp hết")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Quét mã" }));
    expect(screen.getByRole("radio", { name: "Theo mã" }).getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Tìm mã hàng" }));
  });

  it("chip tình trạng: Ngừng bán trước, rồi Thiếu N, Hết hàng, Sắp hết", () => {
    expect(stockChip({ available: -3, discontinued: true, short: true })).toEqual({ tone: "off", text: "Ngừng bán" });
    expect(stockChip({ available: -3, discontinued: false, short: false })).toEqual({
      tone: "danger",
      text: "Thiếu 3",
    });
    expect(stockChip({ available: 5, discontinued: false, short: true })).toEqual({ tone: "danger", text: "Thiếu" });
    expect(stockChip({ available: 0, discontinued: false, short: false })?.text).toBe("Hết hàng");
    expect(stockChip({ available: 2, discontinued: false, short: false })).toEqual({
      tone: "attention",
      text: "Sắp hết",
    });
    expect(stockChip({ available: 3, discontinued: false, short: false })).toBeNull();
  });

  it("dấu trừ thật và ngừng bán", () => {
    expect(signed(-3)).toBe("−3");
    expect(signed(4)).toBe("4");
    expect(discontinued(bal("X", { variantStatus: "discontinued" }))).toBe(true);
    expect(discontinued(bal("X", { productStatus: "draft" }))).toBe(false);
  });
});
