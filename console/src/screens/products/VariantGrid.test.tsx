// @vitest-environment jsdom
// Bảng biến thể màu × size (kế hoạch M1 Task 324; mockup docs/mockups/m1/san-pham-sua.html, thẻ "Biến thể").
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import type { Variant } from "../../api";
import { addOption, draftFromProduct, emptyDraft, setCode, type Draft, type RowErrors } from "./editRules";
import { VariantGrid } from "./VariantGrid";

afterEach(cleanup);

function Harness({
  initial,
  errors = {},
  readOnly = false,
  busy = false,
}: {
  initial: Draft;
  errors?: Record<string, RowErrors>;
  readOnly?: boolean;
  busy?: boolean;
}) {
  const [d, setD] = useState(initial);
  return (
    <MemoryRouter>
      <VariantGrid draft={d} errors={errors} readOnly={readOnly} busy={busy} onChange={setD} />
    </MemoryRouter>
  );
}

const saved: Variant = {
  id: "0195f3b2-0000-7000-8000-000000000011",
  productId: "0195f3b2-0000-7000-8000-000000000001",
  sku: "DAM0123-DEN-S",
  barcode: "2000000000015",
  color: "Đen",
  size: "S",
  price: 350000,
  costPrice: 180000,
  status: "active",
  version: 1,
};

const valueOf = (el: HTMLElement) => (el instanceof HTMLInputElement ? el.value : null);

function addVia(label: string, value: string) {
  const input = screen.getByRole("textbox", { name: label });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: "Enter" });
}

/** Nháp của mẫu đã lưu một biến thể (Đen · S). */
function savedDraft(): Draft {
  return draftFromProduct(
    {
      id: saved.productId,
      code: "DAM0123",
      name: "Đầm",
      description: "",
      article: [],
      articleHtml: "",
      status: "active",
      version: 3,
      variants: [saved],
      images: [],
    },
    { productId: saved.productId, version: 3, attributeValueIds: [], tagIds: [] },
  );
}

/** Dòng biến thể (mọi nhóm màu) theo thứ tự trên màn, dạng "Màu · Size". */
const order = () =>
  Array.from(document.querySelectorAll("tr[data-key]")).map((r) => r.querySelector(".v-name")?.getAttribute("title"));
const rowOf = (name: string) => document.querySelector(`.v-name[title="${name}"]`)?.closest("tr") ?? null;
const menuItem = async (row: string, item: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name: `Thao tác của ${row}` }));
  return screen.findByRole("menuitem", { name: item });
};

describe("VariantGrid", () => {
  it("mọi ô SKU, Giá bán có chữ gợi ý; giá nhập trống ghi Chưa có; tên màu dài có title đủ chữ (check-ui 658)", () => {
    const long = "Đầmsuôngcôngsởcổvuôngtaylỡphốinútngọcmàu";
    const d = savedDraft();
    render(<Harness initial={addOption(d, "color", long)} />);
    expect(screen.getByRole("textbox", { name: "Giá bán của Đen · S" }).getAttribute("placeholder")).toMatch(/^VD: /u);
    expect(rowOf("Đen · S")?.querySelector(".v-sku-t")?.getAttribute("title")).toBe("DAM0123-DEN-S");
    expect(screen.getByRole("textbox", { name: `Giá nhập của ${long} · S` }).getAttribute("placeholder")).toBe(
      "Chưa có",
    );
    expect(screen.getByText(long, { selector: ".tag-t" }).closest(".v-tag")?.getAttribute("title")).toBe(long);
  });

  it("thêm 2 màu, 3 size bằng Enter → mỗi màu một bảng, 6 dòng, SKU gợi ý, câu đếm", () => {
    render(<Harness initial={setCode(emptyDraft(), "DAM0123")} />);
    expect(screen.getByText("Thêm màu và size để có biến thể.")).toBeTruthy();
    addVia("Thêm màu", "Đen");
    addVia("Thêm màu", "Be");
    for (const s of ["S", "M", "L"]) addVia("Thêm size", s);
    expect(order()).toEqual(["Đen · S", "Đen · M", "Đen · L", "Be · S", "Be · M", "Be · L"]);
    expect(screen.getByRole("region", { name: "Màu Đen" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Màu Be" })).toBeTruthy();
    expect(rowOf("Be · L")?.querySelector(".v-sku-t")?.textContent).toBe("DAM0123-BE-L");
    expect(screen.getByText("2 màu × 3 size = 6 biến thể")).toBeTruthy();
    expect(valueOf(screen.getByRole("textbox", { name: "Thêm size" }))).toBe("");
  });

  it("nút bỏ màu: chỉ có ở màu chưa có biến thể đã lưu; bỏ màu mới bỏ dòng của nó", () => {
    const d = addOption(savedDraft(), "color", "Be");
    render(<Harness initial={d} />);
    expect(screen.queryByRole("button", { name: "Bỏ màu Đen" })).toBeNull();
    expect(order().length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Bỏ màu Be" }));
    expect(order().length).toBe(1);
    // Biến thể đã lưu có ô trạng thái; Ngừng bán làm mờ dòng.
    const status = screen.getByRole("combobox", { name: "Trạng thái của Đen · S" });
    fireEvent.change(status, { target: { value: "discontinued" } });
    expect(status.closest("tr")?.className).toContain("is-muted");
  });

  it("lỗi của dòng: viền đỏ, câu dưới ô, dòng tô đỏ; lỗi barcode hiện dưới SKU", () => {
    const d = addOption(addOption(setCode(emptyDraft(), "DAM0123"), "color", "Đen"), "size", "L");
    const key = d.rows[0]?.key ?? "";
    render(
      <Harness initial={d} errors={{ [key]: { sku: "Mã hàng đã có", price: "Nhập giá bán", barcode: "Trùng" } }} />,
    );
    const sku = screen.getByText("SKU: Mã hàng đã có");
    expect(sku.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Nhập giá bán")).toBeTruthy();
    expect(screen.getByText("Barcode: Trùng")).toBeTruthy();
    expect(sku.closest("tr")?.className).toContain("is-err");
  });

  it("chỉ đọc: không có ô thêm màu/size, không nút bỏ, không Đặt cùng lúc, không menu", () => {
    const d = addOption(addOption(addOption(emptyDraft(), "color", "Đen"), "size", "L"), "size", "M");
    render(<Harness initial={d} readOnly />);
    expect(screen.queryByRole("textbox", { name: "Thêm màu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Bỏ màu Đen" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Đặt giá cùng lúc" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Thao tác của/u })).toBeNull();
  });

  it("lãi gộp tự tính; thiếu giá nhập → — và khung báo đếm biến thể đang bán", () => {
    const d = addOption(savedDraft(), "size", "M");
    render(<Harness initial={d} />);
    expect(rowOf("Đen · S")?.textContent).toContain("48,6%");
    expect(rowOf("Đen · M")?.textContent).toContain("—");
    // Dòng mới Đen · M chưa có giá nhập (đang bán) → 1.
    expect(screen.getByText(/1 biến thể đang bán chưa có giá nhập/u)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Giá bán của Đen · M" }), { target: { value: "300.000" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Giá nhập của Đen · M" }), { target: { value: "330.000" } });
    expect(rowOf("Đen · M")?.querySelector(".v-loss")?.textContent).toBe("-10%");
    expect(screen.queryByText(/chưa có giá nhập/u)).toBeNull();
  });

  it("Đặt cùng lúc: cả mẫu hay một màu; ô trống không đổi; nút Áp khóa khi hai ô trống", () => {
    let d = setCode(emptyDraft(), "DAM0123");
    for (const c of ["Đen", "Be"]) d = addOption(d, "color", c);
    for (const s of ["S", "M"]) d = addOption(d, "size", s);
    render(<Harness initial={d} />);
    const apply = screen.getByRole("button", { name: "Áp" });
    expect(apply.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "Giá bán cùng lúc" }), { target: { value: "450.000" } });
    fireEvent.click(apply);
    for (const n of ["Đen · S", "Đen · M", "Be · S", "Be · M"])
      expect(valueOf(screen.getByRole("textbox", { name: `Giá bán của ${n}` }))).toBe("450.000");
    fireEvent.change(screen.getByRole("combobox", { name: "Áp cho" }), { target: { value: "Be" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Giá nhập cùng lúc" }), { target: { value: "200.000" } });
    fireEvent.click(screen.getByRole("button", { name: "Áp" }));
    expect(valueOf(screen.getByRole("textbox", { name: "Giá nhập của Be · M" }))).toBe("200.000");
    expect(valueOf(screen.getByRole("textbox", { name: "Giá nhập của Đen · M" }))).toBe("");
    expect(valueOf(screen.getByRole("textbox", { name: "Giá bán của Be · M" }))).toBe("450.000");
  });

  it("cột Tồn chỉ khi có số: số có thể bán theo biến thể, ≤ 0 tô đỏ, tổng ở đầu nhóm màu", () => {
    const d = savedDraft();
    const { unmount } = render(<Harness initial={d} />);
    expect(screen.queryByRole("columnheader", { name: "Tồn" })).toBeNull();
    unmount();
    render(
      <MemoryRouter>
        <VariantGrid
          draft={d}
          errors={{}}
          readOnly={false}
          stock={new Map([[saved.id, 0]])}
          onChange={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("columnheader", { name: "Tồn" })).toBeTruthy();
    expect(rowOf("Đen · S")?.querySelector(".v-out")?.textContent).toBe("0");
    expect(screen.getByText("1 biến thể · tồn 0")).toBeTruthy();
  });

  it("barcode sửa trong menu ⋯: hộp nhập, Xong ghi vào bản nháp, menu hiện barcode mới", async () => {
    render(<Harness initial={savedDraft()} />);
    fireEvent.click(await menuItem("Đen · S", "Barcode: 2000000000015"));
    const box = await screen.findByRole("textbox", { name: "Barcode" });
    fireEvent.change(box, { target: { value: " 8934567890123 " } });
    fireEvent.click(screen.getByRole("button", { name: "Xong" }));
    expect(await menuItem("Đen · S", "Barcode: 8934567890123")).toBeTruthy();
  });

  it("SKU sửa trong menu ⋯: hộp nhập có SKU hiện tại, Xong ghi vào bản nháp và dòng hiện SKU mới", async () => {
    render(<Harness initial={savedDraft()} />);
    fireEvent.click(await menuItem("Đen · S", "Sửa SKU: DAM0123-DEN-S"));
    const box = await screen.findByRole("textbox", { name: "SKU" });
    expect(valueOf(box)).toBe("DAM0123-DEN-S");
    fireEvent.change(box, { target: { value: "DAM0123-DEN-S2 " } });
    fireEvent.click(screen.getByRole("button", { name: "Xong" }));
    expect(rowOf("Đen · S")?.querySelector(".v-sku-t")?.textContent).toBe("DAM0123-DEN-S2");
  });

  describe("thứ tự (Task 513, dời trong cùng màu từ 16/12)", () => {
    const six = () => {
      let d = setCode(emptyDraft(), "DAM0123");
      for (const c of ["Đen", "Be"]) d = addOption(d, "color", c);
      for (const s of ["S", "M", "L"]) d = addOption(d, "size", s);
      return d;
    };

    it("menu Đưa lên / Đưa xuống: dời một bậc trong màu, dòng đã dời nền xám; đầu, cuối màu khóa có lý do", async () => {
      render(<Harness initial={six()} />);
      expect((await menuItem("Đen · S", /^Đưa lên/u)).getAttribute("aria-disabled")).toBe("true");
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      expect((await menuItem("Be · L", /^Đưa xuống/u)).getAttribute("aria-disabled")).toBe("true");
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      fireEvent.click(await menuItem("Be · M", /^Đưa lên/u));
      expect(order()).toEqual(["Đen · S", "Đen · M", "Đen · L", "Be · M", "Be · S", "Be · L"]);
      expect(rowOf("Be · M")?.className).toContain("is-moved");
    });

    it("bàn phím: phím ↑ ↓ trên tay nắm dời dòng, tay nắm giữ tiêu điểm; phím khác không làm gì", () => {
      render(<Harness initial={six()} />);
      const grip = screen.getByRole("button", { name: "Kéo để dời Đen · L" });
      grip.focus();
      fireEvent.keyDown(grip, { key: "ArrowUp" });
      fireEvent.keyDown(screen.getByRole("button", { name: "Kéo để dời Đen · L" }), { key: "ArrowUp" });
      expect(order()).toEqual(["Đen · L", "Đen · S", "Đen · M", "Be · S", "Be · M", "Be · L"]);
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Kéo để dời Đen · L");
      fireEvent.keyDown(document.activeElement ?? grip, { key: "ArrowDown" });
      fireEvent.keyDown(document.activeElement ?? grip, { key: "Enter" });
      expect(order()).toEqual(["Đen · S", "Đen · L", "Đen · M", "Be · S", "Be · M", "Be · L"]);
    });

    it("kéo thả trong màu: thả lên dòng khác → đứng ở chỗ dòng đó; thả sang màu khác không đổi", () => {
      render(<Harness initial={six()} />);
      const from = rowOf("Be · L");
      const to = rowOf("Be · S");
      const other = rowOf("Đen · M");
      if (from === null || to === null || other === null) throw new Error("thiếu dòng");
      fireEvent.dragStart(from);
      expect(from.className).toContain("is-drag");
      fireEvent.dragOver(other);
      fireEvent.drop(other);
      expect(order()).toEqual(["Đen · S", "Đen · M", "Đen · L", "Be · S", "Be · M", "Be · L"]);
      fireEvent.dragOver(to);
      fireEvent.drop(to);
      fireEvent.dragEnd(from);
      expect(order()).toEqual(["Đen · S", "Đen · M", "Đen · L", "Be · L", "Be · S", "Be · M"]);
      expect(rowOf("Be · L")?.className).not.toContain("is-drag");
    });

    it("đang lưu: dòng không kéo được, thả không đổi thứ tự", () => {
      render(<Harness initial={six()} busy />);
      const from = rowOf("Be · L");
      const to = rowOf("Be · S");
      if (from === null || to === null) throw new Error("thiếu dòng");
      expect(from.getAttribute("draggable")).not.toBe("true");
      fireEvent.dragStart(from);
      fireEvent.dragOver(to);
      fireEvent.drop(to);
      expect(order()).toEqual(["Đen · S", "Đen · M", "Đen · L", "Be · S", "Be · M", "Be · L"]);
      expect(from.className).not.toContain("is-drag");
    });

    it("chỉ xem: không tay nắm, không menu, dòng không kéo được", () => {
      render(<Harness initial={six()} readOnly />);
      expect(screen.queryByRole("button", { name: /Kéo để dời|Thao tác của/u })).toBeNull();
      expect(rowOf("Đen · S")?.getAttribute("draggable")).not.toBe("true");
    });

    it("nhiều màu, size và tên rất dài: đủ nhóm, đủ nút với nhãn đầy đủ", async () => {
      const long = "Xanh rêu đậm pha ánh kim loại bạc kiểu cổ điển xưa";
      let d = six();
      for (const c of ["Đỏ", "Hồng", "Kem", "Xám", "Nâu", "Tím", "Vàng", "Trắng", long]) d = addOption(d, "color", c);
      for (const s of ["XL", "XXL", "3XL", "4XL", "Free size"]) d = addOption(d, "size", s);
      render(<Harness initial={d} />);
      expect(document.querySelectorAll(".v-group").length).toBe(11);
      expect(order().length).toBe(88);
      expect(screen.getByRole("button", { name: `Kéo để dời ${long} · Free size` })).toBeTruthy();
      expect((await menuItem(`${long} · Free size`, /^Đưa xuống/u)).getAttribute("aria-disabled")).toBe("true");
    });
  });
});
