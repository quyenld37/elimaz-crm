// @vitest-environment jsdom
// Danh sách phiếu kho (kế hoạch M1 Task 328; mockup docs/mockups/ux-1612 chốt 16/12; Task 729 làm lại trên khung): nút
// Tạo phiếu (chỉ khi có quyền soạn) mở menu các loại, tab trạng thái có số phiếu nháp, loại có dấu hướng, người tạo, lọc
// gửi đúng tham số, bấm dòng mở phiếu ở khung phải.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickSelect } from "../../app/screenTestkit";
import { DocumentList, DocumentRedirect } from "./DocumentList";
import * as kit from "./documentsTestkit";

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

const ui = { list: <DocumentList /> };
const rowOf = async (code: string) => {
  const tr = (await screen.findByText(code)).closest("tr");
  if (tr === null) throw new Error("không có dòng");
  return tr;
};
const pickTab = (name: RegExp) => {
  fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });
};
/** Mở menu Tạo phiếu (Radix DropdownMenu mở bằng phím trên nút). */
async function openMake() {
  fireEvent.keyDown(await screen.findByRole("button", { name: "Tạo phiếu" }), { key: "Enter" });
  return screen.findByRole("menu");
}

describe("DocumentList", () => {
  it("hiện mã, loại, kho, nhà cung cấp, trạng thái, giờ tạo; không nhà cung cấp là —", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    const imp = within(await rowOf("PN-000123"));
    expect(imp.getByText("↓ Nhập hàng")).toBeTruthy();
    expect(imp.getByText(LONG)).toBeTruthy();
    expect(imp.getByText("Đã ghi sổ")).toBeTruthy();
    expect(imp.getByText("18/11 14:30")).toBeTruthy();
    expect(imp.getByText("Kho chính")).toBeTruthy();
    const exp = within(await rowOf("PX-000045"));
    expect(exp.getByText("↑ Xuất khác")).toBeTruthy();
    expect(exp.getAllByText("—")).toHaveLength(3); // nhà cung cấp; số cái, giá trị (mẫu không kèm tổng)
    expect(exp.getByText("Nháp")).toBeTruthy();
    expect(within(await rowOf("DC-000003")).getByText("Đã hủy")).toBeTruthy();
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
    const imp = within(await rowOf("PN-000128"));
    expect(screen.getByRole("columnheader", { name: "Số cái" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Giá trị" })).toBeTruthy();
    expect(imp.getByText("48")).toBeTruthy();
    expect(imp.getByText(/^8\.640\.000/)).toBeTruthy();
    expect(within(await rowOf("PX-000045")).getByText("2")).toBeTruthy();
    const adj = within(await rowOf("DC-000003"));
    expect(adj.getByText("−2")).toBeTruthy();
    expect(adj.getAllByText("—")).toHaveLength(2);
    expect(within(await rowOf("PN-000129")).getByText("0")).toBeTruthy();
  });

  it("menu Tạo phiếu: đủ 5 loại API có, mỗi loại ghi dùng khi nào, chọn mở phiếu mới loại đó ở khung phải", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    const menu = await openMake();
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.querySelector("span")?.textContent)).toEqual([
      "↓ Nhập hàng",
      "↑ Xuất khác",
      "! Chuyển hàng lỗi",
      "↑ Xuất hàng lỗi",
      "± Điều chỉnh",
    ]);
    expect(items[0]?.textContent).toContain("hàng mới về từ nhà cung cấp");
    expect(within(menu).queryByText(/Chuyển kho/)).toBeNull();
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Xuất khác/ }));
    expect(await screen.findByRole("heading", { name: "Phiếu xuất mới" })).toBeTruthy();
  });

  it("bấm dòng mở phiếu ở khung phải", async () => {
    renderDocs(grantsOf(), "/kho/phieu", ui);
    fireEvent.click(await rowOf("PX-000045"));
    expect(await screen.findByRole("heading", { name: "Phiếu xuất PX-000045" })).toBeTruthy();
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
    expect(within(await rowOf("PN-000124")).getByText("Lan")).toBeTruthy();
    pickTab(/Nháp/);
    await waitFor(() => {
      expect(
        fake.listCalls
          .filter((q) => q.get("limit") !== "200")
          .at(-1)
          ?.get("status"),
      ).toBe("draft");
    });
  });

  it("danh sách trống có nút Nhập hàng; trống do lọc có Bỏ mọi bộ lọc", async () => {
    fake.docs.clear();
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    expect(await screen.findByText("Chưa có phiếu kho nào")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nhập hàng" })).toBeTruthy();
    await pickSelect(screen.getByRole("combobox", { name: "Loại phiếu" }), "Loại · Điều chỉnh");
    expect(await screen.findByText("Không có phiếu nào khớp bộ lọc")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ mọi bộ lọc" }));
    expect(await screen.findByText("Chưa có phiếu kho nào")).toBeTruthy();
  });

  it("lọc trạng thái, loại gửi status, kind; không quyền soạn thì không có nút Tạo phiếu", async () => {
    renderDocs(grantsOf(), "/kho/phieu", ui);
    await rowOf("PN-000123");
    expect(screen.queryByRole("button", { name: "Tạo phiếu" })).toBeNull();
    pickTab(/Nháp/);
    await pickSelect(screen.getByRole("combobox", { name: "Loại phiếu" }), "Loại · Nhập hàng");
    await waitFor(() => {
      const last = fake.listCalls.filter((q) => q.get("limit") !== "200").at(-1);
      expect(last?.get("status")).toBe("draft");
      expect(last?.get("kind")).toBe("import");
    });
    expect(fake.listCalls.find((q) => q.get("limit") !== "200")?.has("status")).toBe(false);
  });

  // E-01: nút Tạo phiếu chỉ khi có quyền soạn ở ít nhất một kho đang dùng mà người xem thấy.
  it("quyền soạn ở một kho thấy được → có Tạo phiếu; chỉ ở kho đã ngừng dùng → không", async () => {
    fake.warehouses = kit.TWO_WAREHOUSES;
    renderDocs([...grantsOf(), kit.grantAt("inventory.documents.create", kit.W2)], "/kho/phieu", ui);
    expect(await screen.findByRole("button", { name: "Tạo phiếu" })).toBeTruthy();
    cleanup();
    fake.warehouses = [...kit.WAREHOUSES, { id: kit.W2, code: "SUB", name: "Kho phụ", status: "closed" }];
    renderDocs([...grantsOf(), kit.grantAt("inventory.documents.create", kit.W2)], "/kho/phieu", ui);
    await rowOf("PN-000123");
    expect(screen.queryByRole("button", { name: "Tạo phiếu" })).toBeNull();
  });

  it("đường cũ /kho/phieu/:id và /kho/phieu/moi?kind= mở đúng phiếu ở khung phải", async () => {
    const both = { list: <DocumentList />, old: <DocumentRedirect /> };
    kit.renderDocs(grantsOf("inventory.documents.create"), `/kho/phieu/${DOC_EXPORT}`, both);
    expect(await screen.findByRole("heading", { name: "Phiếu xuất PX-000045" })).toBeTruthy();
    cleanup();
    kit.renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu/moi?kind=adjust", both);
    expect(await screen.findByRole("heading", { name: "Phiếu điều chỉnh mới" })).toBeTruthy();
  });
});
