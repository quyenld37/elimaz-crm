// @vitest-environment jsdom
// Soạn, ghi sổ, hủy phiếu kho (kế hoạch M1 Task 328; mockup docs/mockups/m1/kho-phieu.html trạng thái B–F). Task 729:
// phiếu mở ở khung phải của màn Phiếu kho (?mo=), dòng hàng là danh sách thẻ, ô chọn là Select/Combobox shadcn.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXT_NO_ADJUST_WAREHOUSE, TEXT_NO_POST_RIGHT } from "./DocumentPanel";
import { DocumentList } from "./DocumentList";
import {
  doc,
  grantAt,
  grantsOf,
  installFake,
  renderDocs,
  DOC_EXPORT,
  DOC_IMPORT,
  V1,
  V2,
  W1,
  W2,
  TWO_WAREHOUSES,
  type Fake,
} from "./documentsTestkit";
import { pickSelect } from "../../app/screenTestkit";

let fake: Fake;
const ALL = grantsOf("inventory.documents.create", "inventory.documents.post", "inventory.suppliers.manage");
const ui = { list: <DocumentList /> };
/** Khung phải (chi tiết phiếu): nhãn "Phiếu 1 / 1" của khung. */
const panel = () => screen.findByRole("region", { name: /^Phiếu \d+ \/ \d+$/ });
const changeValue = (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } });
};
const lineOf = (sku: string) => screen.getByText(sku).closest("li");
async function optionNames(trigger: HTMLElement): Promise<string[]> {
  fireEvent.keyDown(trigger, { key: "ArrowDown" });
  const names = (await screen.findAllByRole("option")).map((o) => o.textContent);
  fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
  return names;
}

beforeEach(() => {
  fake = installFake();
  fake.docs.set(
    DOC_EXPORT,
    doc(DOC_EXPORT, {
      note: "Xuất mẫu cho buổi chụp ảnh",
      lines: [
        { variantId: V1, quantity: 3 },
        { variantId: V2, quantity: 2 },
      ],
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const posts = () => fake.writes.filter((w) => w.path.endsWith("/post"));

async function scan(text: string) {
  const input = screen.getByRole("textbox", { name: "Thêm dòng" });
  changeValue(input, text);
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => {
    expect((input as HTMLInputElement).value).toBe("");
  });
}

describe("DocumentEdit — phiếu nhập mới", () => {
  it("thêm nhanh nhà cung cấp trong ô chọn, quét mã hai lần, lưu nháp gửi tạo phiếu rồi thay dòng", async () => {
    renderDocs(ALL, "/kho/phieu?mo=moi&kind=import", ui);
    const combo = await screen.findByRole("combobox", { name: "Nhà cung cấp" });
    combo.focus();
    changeValue(combo, "Xưởng Hoa");
    fireEvent.keyDown(combo, { key: "ArrowDown" });
    const add = await screen.findByRole("option", { name: '+ Thêm nhà cung cấp "Xưởng Hoa"' });
    expect(screen.getByRole("option", { name: "Xưởng may Hoa Sen" })).toBeTruthy();
    fireEvent.click(add);
    // Chọn xong: ô gõ thành tên nhà cung cấp đã chọn, có nút bỏ chọn.
    expect(await screen.findByRole("button", { name: "Bỏ nhà cung cấp" })).toBeTruthy();
    expect(screen.getByText("Xưởng Hoa")).toBeTruthy();
    expect(fake.writes.filter((w) => w.path === "/api/v1/inventory/suppliers")).toHaveLength(1);
    expect(fake.writes[0]?.body).toEqual({ name: "Xưởng Hoa" });
    expect(fake.writes[0]?.key).toBeTruthy();

    await scan("QU0789-DEN-M");
    await scan("QU0789-DEN-M");
    const row = lineOf("QU0789-DEN-M");
    if (row === null) throw new Error("không có dòng");
    expect(within(row).getByRole<HTMLInputElement>("textbox", { name: "Số lượng" }).value).toBe("2");
    changeValue(within(row).getByRole("textbox", { name: "Số lượng" }), "10");
    changeValue(within(row).getByRole("textbox", { name: "Giá nhập" }), "180.000");
    expect(within(row).getByText("1.800.000 ₫")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ghi sổ…" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await screen.findByRole("heading", { name: "Phiếu nhập PN-000125" });
    const create = fake.writes.find((w) => w.path === "/api/v1/inventory/documents");
    const supplierId = fake.suppliers.find((s) => s.name === "Xưởng Hoa")?.id;
    expect(create?.body).toEqual({ warehouseId: W1, kind: "import", supplierId });
    const lines = fake.writes.find((w) => w.path.endsWith("/lines"));
    expect(lines?.body).toEqual({ version: 1, lines: [{ variantId: V1, quantity: 10, unitCost: 180000 }] });
    // Sau khi lưu: phiếu nháp có nút ghi sổ, hiện tên nhà cung cấp.
    expect(await screen.findByRole("button", { name: "Ghi sổ…" })).toBeTruthy();
    expect(within(await panel()).getByText("Xưởng Hoa")).toBeTruthy();
  });

  it("đổi loại sang phiếu xuất: không có ô nhà cung cấp", async () => {
    renderDocs(ALL, "/kho/phieu?mo=moi&kind=import", ui);
    await screen.findByRole("combobox", { name: "Nhà cung cấp" });
    await pickSelect(screen.getByRole("combobox", { name: "Loại phiếu" }), "Xuất khác");
    expect(screen.queryByRole("combobox", { name: "Nhà cung cấp" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Phiếu xuất mới" })).toBeTruthy();
  });
});

describe("DocumentEdit — phiếu xuất nháp", () => {
  it("không có ô nhà cung cấp; cột có thể bán; ghi sổ vượt phần giữ → không đủ hàng: còn 2, phiếu vẫn nháp", async () => {
    fake.failPost = {
      status: 409,
      body: { error: "insufficient_stock", variantId: V1, available: 2 },
    };
    renderDocs(ALL, `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    await screen.findByRole("heading", { name: "Phiếu xuất PX-000045" });
    expect(screen.queryByText("Nhà cung cấp")).toBeNull();
    const row = (await screen.findByText("QU0789-DEN-M")).closest("li");
    if (row === null) throw new Error("không có dòng");
    expect(within(row).getByText("Có thể bán 2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ghi sổ…" }));
    const dlg = await screen.findByRole("alertdialog", { name: "Ghi sổ phiếu PX-000045?" });
    expect(within(dlg).getByText(/giảm/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Ghi sổ" }));
    await screen.findByText("Không đủ hàng: còn 2.");
    expect(within(row).getByText("Không đủ hàng: còn 2")).toBeTruthy();
    expect(row.getAttribute("aria-invalid")).toBe("true");
    expect(within(await panel()).getByText("Nháp")).toBeTruthy();
    expect(posts()).toHaveLength(1);
    expect(posts()[0]?.body).toEqual({ version: 1 });
  });

  it("bấm đúp Ghi sổ chỉ gửi một lần; nút thành Đang ghi sổ… rồi phiếu thành Đã ghi sổ (chỉ xem)", async () => {
    const placeholder = () => undefined;
    fake.holdPost = placeholder;
    renderDocs(ALL, `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    fireEvent.click(await screen.findByRole("button", { name: "Ghi sổ…" }));
    const dlg = await screen.findByRole("alertdialog");
    const go = within(dlg).getByRole("button", { name: "Ghi sổ" });
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => {
      expect(
        within(dlg)
          .getByRole("button", { name: /Đang ghi sổ…/ })
          .hasAttribute("disabled"),
      ).toBe(true);
    });
    // Máy chủ đã nhận yêu cầu và đang giữ câu trả lời (holdPost đã thành hàm thả).
    await waitFor(() => {
      expect(fake.holdPost).not.toBe(placeholder);
    });
    fake.holdPost();
    await within(await panel()).findByText("Đã ghi sổ");
    expect(posts()).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Lưu nháp" })).toBeNull();
    expect(screen.getByText("Phiếu đã ghi sổ không sửa được. Sửa sai bằng phiếu điều chỉnh.")).toBeTruthy();
  });

  it("sửa số lượng rồi ghi sổ: lưu dòng trước, ghi sổ với version mới", async () => {
    renderDocs(ALL, `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    const row = (await screen.findByText("QU0789-DEN-M")).closest("li");
    if (row === null) throw new Error("không có dòng");
    fireEvent.click(within(row).getByRole("button", { name: "Bớt 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Ghi sổ…" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Ghi sổ" }));
    await within(await panel()).findByText("Đã ghi sổ");
    const paths = fake.writes.map((w) => w.path.split("/").at(-1));
    expect(paths).toEqual(["lines", "post"]);
    expect(fake.writes[0]?.body).toEqual({
      version: 1,
      lines: [
        { variantId: V1, quantity: 2 },
        { variantId: V2, quantity: 2 },
      ],
    });
    expect(fake.writes[1]?.body).toEqual({ version: 2 });
  });

  it("không có quyền ghi sổ: nút mờ kèm lý do; vẫn lưu nháp được", async () => {
    renderDocs(grantsOf("inventory.documents.create"), `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    const btn = await screen.findByRole("button", { name: "Ghi sổ…" });
    expect(btn.hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByText("Cần quyền ghi sổ phiếu kho (vai trò Chủ hoặc Quản lý). Lưu nháp rồi báo người duyệt."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lưu nháp" })).toBeTruthy();
  });

  it("chỉ quyền xem: không nút sửa, không ô số lượng", async () => {
    renderDocs(grantsOf(), `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    await screen.findByText("QU0789-DEN-M");
    expect(screen.queryByRole("button", { name: "Lưu nháp" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hủy phiếu" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Số lượng" })).toBeNull();
  });

  it("hủy phiếu có xác nhận, gửi version; phiếu thành Đã hủy", async () => {
    renderDocs(ALL, `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    fireEvent.click(await screen.findByRole("button", { name: "Hủy phiếu" }));
    const dlg = await screen.findByRole("alertdialog", { name: "Hủy phiếu PX-000045?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy phiếu" }));
    await within(await panel()).findByText("Đã hủy");
    expect(fake.writes.map((w) => [w.path.split("/").at(-1), w.body])).toEqual([["cancel", { version: 1 }]]);
  });

  it("người khác vừa sửa: câu tải lại, bấm Tải lại lấy bản mới", async () => {
    renderDocs(ALL, `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    const first = (await screen.findByText("QU0789-DEN-M")).closest("li");
    if (first === null) throw new Error("không có dòng");
    const d = fake.docs.get(DOC_EXPORT);
    if (d === undefined) throw new Error("thiếu phiếu");
    fake.docs.set(DOC_EXPORT, { ...d, version: 5, lines: [{ variantId: V2, quantity: 7 }] });
    fireEvent.click(within(first).getByRole("button", { name: "Bớt 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await screen.findByText("Người khác vừa sửa mục này. Tải lại để xem bản mới rồi sửa lại");
    fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
    await waitFor(() => {
      expect(screen.queryByText("QU0789-DEN-M")).toBeNull();
    });
    const row = screen.getByText("VAY0101-BE-M").closest("li");
    expect((row?.querySelector("input") as HTMLInputElement | null)?.value).toBe("7");
  });
});

describe("DocumentEdit — phiếu nhập đã ghi sổ", () => {
  it("chỉ xem: tên nhà cung cấp, kho, tổng", async () => {
    fake.docs.set(
      DOC_IMPORT,
      doc(DOC_IMPORT, {
        code: "PN-000123",
        kind: "import",
        status: "posted",
        postedAt: "2026-11-18T02:15:00Z",
        supplierId: "s1",
        supplierName: "Xưởng Hoa",
        lines: [{ variantId: V1, quantity: 10, unitCost: 180000 }],
      }),
    );
    renderDocs(ALL, `/kho/phieu?mo=${DOC_IMPORT}`, ui);
    await screen.findByRole("heading", { name: "Phiếu nhập PN-000123" });
    expect(screen.getByText("Xưởng Hoa")).toBeTruthy();
    expect(screen.getByText(/ghi sổ lúc 09:15 18\/11/)).toBeTruthy();
    expect(await screen.findByText("Kho chính")).toBeTruthy();
    expect(screen.getAllByText("1.800.000 ₫").length).toBeGreaterThan(0);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

// E-01 (review độc lập M1): máy chủ kiểm quyền phiếu theo kho của phiếu (canAt trong handlers_inventory.go); phiếu
// điều chỉnh đòi thêm inventory.documents.post khi tạo và thay dòng. Người xem đọc được cả hai kho (inventory.read toàn
// shop) nhưng chỉ soạn, ghi sổ ở kho chính.
describe("DocumentEdit — quyền theo kho (E-01)", () => {
  const atW1 = (...perms: string[]) => [...grantsOf(), ...perms.map((p) => grantAt(p, W1))];
  const warehouseChoices = async () => {
    // Đọc lại ô mỗi lần: kho tải xong thì màn vẽ lại ô.
    return optionNames(await screen.findByRole("combobox", { name: "Kho" }));
  };

  beforeEach(() => {
    fake.warehouses = TWO_WAREHOUSES;
  });

  it("phiếu mới chỉ cho chọn kho có quyền soạn ở kho đó", async () => {
    renderDocs(atW1("inventory.documents.create"), "/kho/phieu?mo=moi&kind=export", ui);
    await waitFor(async () => {
      expect(await warehouseChoices()).toEqual(["Kho chính"]);
    });
  });

  it("quyền soạn toàn shop: chọn được mọi kho đang dùng", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu?mo=moi&kind=export", ui);
    await waitFor(async () => {
      expect(await warehouseChoices()).toEqual(["Kho chính", "Kho phụ"]);
    });
  });

  it("phiếu điều chỉnh mới cần cả quyền ghi sổ ở kho: thiếu thì không có kho và không lưu được", async () => {
    renderDocs(
      [...atW1("inventory.documents.create", "inventory.documents.post"), grantAt("inventory.documents.create", W2)],
      "/kho/phieu?mo=moi&kind=adjust",
      ui,
    );
    await waitFor(async () => {
      expect(await warehouseChoices()).toEqual(["Kho chính"]);
    });
    cleanup();
    renderDocs(atW1("inventory.documents.create"), "/kho/phieu?mo=moi&kind=adjust", ui);
    expect(await screen.findByText(TEXT_NO_ADJUST_WAREHOUSE)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lưu nháp" }).hasAttribute("disabled")).toBe(true);
  });

  it("phiếu nháp ở kho phụ: quyền soạn, ghi sổ chỉ ở kho chính → chỉ xem, không nút", async () => {
    fake.docs.set(DOC_EXPORT, { ...doc(DOC_EXPORT, { warehouseId: W2 }), lines: [{ variantId: V1, quantity: 1 }] });
    renderDocs(atW1("inventory.documents.create", "inventory.documents.post"), `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    await screen.findByText("QU0789-DEN-M");
    expect(screen.queryByRole("button", { name: "Lưu nháp" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ghi sổ…" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hủy phiếu" })).toBeNull();
  });

  it("phiếu nháp ở kho chính: soạn toàn shop, ghi sổ chỉ ở kho phụ → Ghi sổ mờ kèm lý do", async () => {
    renderDocs(
      [...grantsOf("inventory.documents.create"), grantAt("inventory.documents.post", W2)],
      `/kho/phieu?mo=${DOC_EXPORT}`,
      ui,
    );
    const btn = await screen.findByRole("button", { name: "Ghi sổ…" });
    expect(btn.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(TEXT_NO_POST_RIGHT)).toBeTruthy();
  });

  it("phiếu điều chỉnh nháp: có soạn mà không có ghi sổ ở kho → chỉ xem (máy chủ từ chối thay dòng)", async () => {
    fake.docs.set(
      DOC_EXPORT,
      doc(DOC_EXPORT, { kind: "adjust", code: "DC-000004", lines: [{ variantId: V1, quantity: -1 }] }),
    );
    renderDocs(grantsOf("inventory.documents.create"), `/kho/phieu?mo=${DOC_EXPORT}`, ui);
    await screen.findByText("QU0789-DEN-M");
    expect(screen.queryByRole("button", { name: "Lưu nháp" })).toBeNull();
  });
});
