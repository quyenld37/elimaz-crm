// @vitest-environment jsdom
// Danh sách phiếu kho (kế hoạch M1 Task 328; mockup docs/mockups/m1/kho-phieu.html trạng thái A): cột theo API, lọc
// gửi đúng tham số, phiếu hủy mờ, nút "Tạo phiếu" chỉ khi có quyền soạn.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentEdit } from "./DocumentEdit";
import { DocumentList } from "./DocumentList";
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

const ui = { list: <DocumentList />, edit: <DocumentEdit /> };

describe("DocumentList", () => {
  it("hiện mã, loại, nhà cung cấp, trạng thái, giờ tạo; phiếu hủy mờ; không nhà cung cấp là —", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    const link = await screen.findByRole("link", { name: "PN-000123" });
    expect(link.getAttribute("href")).toBe(`/kho/phieu/${DOC_IMPORT}`);
    const imp = link.closest("tr");
    if (imp === null) throw new Error("không có dòng");
    expect(within(imp).getByText("Nhập hàng")).toBeTruthy();
    expect(within(imp).getByText(LONG)).toBeTruthy();
    expect(within(imp).getByText("Đã ghi sổ")).toBeTruthy();
    expect(within(imp).getByText("14:30 18/11")).toBeTruthy();
    const exp = screen.getByRole("link", { name: "PX-000045" }).closest("tr");
    if (exp === null) throw new Error("không có dòng");
    expect(within(exp).getByText("Xuất khác")).toBeTruthy();
    expect(within(exp).getByText("—")).toBeTruthy();
    expect(within(exp).getByText("Nháp")).toBeTruthy();
    const adj = screen.getByRole("link", { name: "DC-000003" }).closest("tr");
    expect(adj?.className).toContain("is-muted");
    expect((await screen.findByRole("link", { name: "Tạo phiếu nhập" })).getAttribute("href")).toBe(
      "/kho/phieu/moi?kind=import",
    );
    // S9: cột Kho (Số dòng chưa có vì danh sách API không kèm dòng).
    expect(within(imp).getByText("Kho chính")).toBeTruthy();
  });

  it("S8: ▾ chọn 4 loại khác, bấm một loại mở phiếu mới loại đó", async () => {
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo loại phiếu khác" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual([
      "Tạo xuất khác",
      "Tạo chuyển hàng lỗi",
      "Tạo xuất hàng lỗi",
      "Tạo điều chỉnh",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Tạo xuất khác" }));
    expect(await screen.findByRole("heading", { name: "Phiếu xuất mới" })).toBeTruthy();
  });

  it("danh sách trống có nút tạo phiếu nhập; trống do lọc có Bỏ mọi bộ lọc", async () => {
    fake.docs.clear();
    renderDocs(grantsOf("inventory.documents.create"), "/kho/phieu", ui);
    expect(await screen.findByText("Chưa có phiếu kho nào")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Tạo phiếu nhập" }).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole("combobox", { name: "Loại phiếu" }), { target: { value: "adjust" } });
    expect(await screen.findByText("Không có kết quả nào khớp")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ mọi bộ lọc" }));
    expect(await screen.findByText("Chưa có phiếu kho nào")).toBeTruthy();
  });

  it("lọc trạng thái, loại gửi status, kind; không quyền soạn thì không có nút Tạo phiếu", async () => {
    renderDocs(grantsOf(), "/kho/phieu", ui);
    await screen.findByRole("link", { name: "PN-000123" });
    expect(screen.queryByRole("link", { name: "Tạo phiếu nhập" })).toBeNull();
    fireEvent.change(screen.getByRole("combobox", { name: "Trạng thái phiếu" }), { target: { value: "draft" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Loại phiếu" }), { target: { value: "import" } });
    await waitFor(() => {
      const last = fake.listCalls.at(-1);
      expect(last?.get("status")).toBe("draft");
      expect(last?.get("kind")).toBe("import");
    });
    expect(fake.listCalls[0]?.has("status")).toBe(false);
  });

  // E-01: nút Tạo phiếu chỉ khi có quyền soạn ở ít nhất một kho đang dùng mà người xem thấy.
  it("quyền soạn ở một kho thấy được → có Tạo phiếu; chỉ ở kho không thấy (hay ngừng dùng) → không", async () => {
    fake.warehouses = kit.TWO_WAREHOUSES;
    renderDocs([...grantsOf(), kit.grantAt("inventory.documents.create", kit.W2)], "/kho/phieu", ui);
    expect(await screen.findByRole("link", { name: "Tạo phiếu nhập" })).toBeTruthy();
    cleanup();
    fake.warehouses = [...kit.WAREHOUSES, { id: kit.W2, code: "SUB", name: "Kho phụ", status: "closed" }];
    renderDocs([...grantsOf(), kit.grantAt("inventory.documents.create", kit.W2)], "/kho/phieu", ui);
    await screen.findByRole("link", { name: "PN-000123" });
    await screen.findByRole("option", { name: "Kho · Kho phụ" });
    expect(screen.queryByRole("link", { name: "Tạo phiếu nhập" })).toBeNull();
  });
});
