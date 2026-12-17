import { findTip } from "../../ui/tipTestkit";
// @vitest-environment jsdom
// Danh sách phiếu kho (kế hoạch M1 Task 328; mockup docs/mockups/ux-1612 chốt 16/12): ô loại phiếu (chỉ khi có quyền
// soạn), tab trạng thái có số phiếu nháp, loại có dấu hướng, người tạo, lọc gửi đúng tham số, phiếu hủy mờ.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentEdit } from "./DocumentEdit";
import { DocumentList } from "./DocumentList";
import * as kit from "./documentsTestkit";
import { changeValue, findOption } from "../../ui/selectTestkit";

const { doc, grantsOf, renderDocs, DOC_EXPORT, DOC_IMPORT } = kit;

let fake: kit.Fake;
const LONG =
  "Công ty TNHH Sản xuất Thương mại và Dịch vụ May mặc Xuất khẩu Thanh Bình Hưng Thịnh Phát, chi nhánh Khu công nghiệp";

beforeEach(() => {
  fake = kit.installFake();
  fake.docs.set(
    DOC_IMPORT,
    doc(DOC_IMPORT, { code: "PN-000123", kind: "import", status: "posted", supplierName: LONG, supplierId: "s1" }),
  );
  fake.docs.set(DOC_EXPORT, doc(DOC_EXPORT, {}));
  fake.docs.set("d-adj", doc("d-adj", { code: "DC-000003", kind: "adjust", status: "cancelled" }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ui = { list: <DocumentList />, edit: <DocumentEdit /> };

describe("DocumentList", () => {
  it("hiện mã, loại, nhà cung cấp, trạng thái, giờ tạo; phiếu hủy mờ; không nhà cung cấp là —", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    const link = await screen.findByRole("link", { name: "PN-000123" });
    expect(link.getAttribute("href")).toBe(`/kho/phieu/${DOC_IMPORT}`);
    const imp = link.closest("tr");
    if (imp === null) throw new Error("không có dòng");
    expect(within(imp).getByText(/Nhập hàng/).textContent).toBe("↓ Nhập hàng");
    expect(within(imp).getByText(LONG)).toBeTruthy();
    expect(within(imp).getByText("Đã ghi sổ")).toBeTruthy();
    expect(within(imp).getByText("14:30 18/11")).toBeTruthy();
    const exp = screen.getByRole("link", { name: "PX-000045" }).closest("tr");
    if (exp === null) throw new Error("không có dòng");
    expect(within(exp).getByText(/Xuất khác/).textContent).toBe("↑ Xuất khác");
    expect(within(exp).getAllByText("—")).toHaveLength(3); // nhà cung cấp; số cái, giá trị (mẫu không kèm tổng)
    expect(within(exp).getByText("Nháp")).toBeTruthy();
    const adj = screen.getByRole("link", { name: "DC-000003" }).closest("tr");
    expect(adj?.className).toContain("is-muted");
    expect((await screen.findByRole("link", { name: /\+ Nhập hàng/ })).getAttribute("href")).toBe(
      "/kho/phieu/moi?kind=import",
    );
    // S9: cột Kho (Số dòng chưa có vì danh sách API không kèm dòng).
    expect(within(imp).getByText("Kho chính")).toBeTruthy();
  });

  it("Task 696: cột Số cái (cộng có dấu) và Giá trị; không có giá trị là —", async () => {
    fake.docs.set(
      DOC_IMPORT,
      doc(DOC_IMPORT, { code: "PN-000128", kind: "import", totalUnits: 48, totalValue: 8_640_000 }),
    );
    fake.docs.set(DOC_EXPORT, doc(DOC_EXPORT, { totalUnits: 2 }));
    fake.docs.set("d-adj", doc("d-adj", { code: "DC-000003", kind: "adjust", totalUnits: -2 }));
    fake.docs.set("d-new", doc("d-new", { code: "PN-000129", kind: "import", totalUnits: 0 }));
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    const row = async (code: string) => {
      const tr = (await screen.findByRole("link", { name: code })).closest("tr");
      if (tr === null) throw new Error("không có dòng");
      return within(tr);
    };
    const imp = await row("PN-000128");
    expect(screen.getByRole("columnheader", { name: "Số cái" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Giá trị" })).toBeTruthy();
    expect(imp.getByText("48")).toBeTruthy();
    expect(imp.getByText("8.640.000 đ")).toBeTruthy();
    expect((await row("PX-000045")).getByText("2")).toBeTruthy();
    const adj = await row("DC-000003");
    expect(adj.getByText("−2")).toBeTruthy();
    expect(adj.getAllByText("—")).toHaveLength(2);
    expect((await row("PN-000129")).getByText("0")).toBeTruthy();
  });

  it("ô loại phiếu: đủ 5 loại API có, mỗi ô ghi dùng khi nào, bấm mở phiếu mới loại đó", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    const nav = await screen.findByRole("group", { name: "Tạo phiếu" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/kho/phieu/moi?kind=import",
      "/kho/phieu/moi?kind=export",
      "/kho/phieu/moi?kind=damage",
      "/kho/phieu/moi?kind=damage_export",
      "/kho/phieu/moi?kind=adjust",
    ]);
    expect(links[0]?.textContent).toContain("hàng mới về từ nhà cung cấp");
    expect(within(nav).queryByText(/Chuyển kho/)).toBeNull();
    fireEvent.click(within(nav).getByRole("link", { name: /\+ Xuất khác/ }));
    expect(await screen.findByRole("heading", { name: "Phiếu xuất mới" })).toBeTruthy();
  });

  it("tab trạng thái: Nháp có số phiếu nháp; bấm tab gửi status; người tạo cạnh giờ tạo", async () => {
    fake.docs.set(
      "d-draft2",
      doc("d-draft2", { code: "PN-000124", kind: "import", createdBy: { id: "u1", name: "Lan" } }),
    );
    renderDocs(grantsOf(), "/kho/phieu", ui);
    const draftTab = await screen.findByRole("tab", { name: /Nháp/ });
    const drafts = [...fake.docs.values()].filter((d) => d.status === "draft").length;
    expect(drafts).toBeGreaterThan(1);
    await waitFor(() => {
      expect(draftTab.textContent).toBe(`Nháp ${String(drafts)}`);
    });
    expect(screen.getByRole("tab", { name: "Tất cả" }).getAttribute("aria-selected")).toBe("true");
    const row = (await screen.findByRole("link", { name: "PN-000124" })).closest("tr");
    if (row === null) throw new Error("không có dòng");
    expect(row.textContent).toContain(" · Lan");
    expect(findTip("Lan", row)).toBeTruthy();
    fireEvent.click(draftTab);
    await waitFor(() => {
      expect(
        fake.listCalls
          .filter((q) => q.get("limit") !== "200")
          .at(-1)
          ?.get("status"),
      ).toBe("draft");
    });
  });

  it("danh sách trống có nút tạo phiếu nhập; trống do lọc có Bỏ mọi bộ lọc", async () => {
    fake.docs.clear();
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    expect(await screen.findByText("Chưa có phiếu kho nào")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /\+ Nhập hàng/ }).length).toBeGreaterThan(0);
    changeValue(screen.getByRole("combobox", { name: "Loại phiếu" }), "adjust");
    expect(await screen.findByText("Không có kết quả nào khớp")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ mọi bộ lọc" }));
    expect(await screen.findByText("Chưa có phiếu kho nào")).toBeTruthy();
  });

  it("lọc trạng thái, loại gửi status, kind; không quyền soạn thì không có ô tạo phiếu", async () => {
    renderDocs(grantsOf(), "/kho/phieu", ui);
    await screen.findByRole("link", { name: "PN-000123" });
    expect(screen.queryByRole("group", { name: "Tạo phiếu" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Nháp/ }));
    changeValue(screen.getByRole("combobox", { name: "Loại phiếu" }), "import");
    await waitFor(() => {
      const last = fake.listCalls.filter((q) => q.get("limit") !== "200").at(-1);
      expect(last?.get("status")).toBe("draft");
      expect(last?.get("kind")).toBe("import");
    });
    expect(fake.listCalls.find((q) => q.get("limit") !== "200")?.has("status")).toBe(false);
  });

  // E-01: nút Tạo phiếu chỉ khi có quyền soạn ở ít nhất một kho đang dùng mà người xem thấy.
  it("quyền soạn ở một kho thấy được → có Tạo phiếu; chỉ ở kho không thấy (hay ngừng dùng) → không", async () => {
    fake.warehouses = kit.TWO_WAREHOUSES;
    renderDocs([...grantsOf(), kit.grantAt("inventory.documents.create", kit.W2)], "/kho/phieu", ui);
    expect(await screen.findByRole("group", { name: "Tạo phiếu" })).toBeTruthy();
    cleanup();
    fake.warehouses = [...kit.WAREHOUSES, { id: kit.W2, code: "SUB", name: "Kho phụ", status: "closed" }];
    renderDocs([...grantsOf(), kit.grantAt("inventory.documents.create", kit.W2)], "/kho/phieu", ui);
    await screen.findByRole("link", { name: "PN-000123" });
    await findOption(document.body, "Kho · Kho phụ");
    expect(screen.queryByRole("group", { name: "Tạo phiếu" })).toBeNull();
  });
});
