// @vitest-environment jsdom
// Lưu dở dang (plan việc 2): đã có sản phẩm mà phiếu tồn đầu lỗi thì bấm lại chỉ làm tiếp, không tạo sản phẩm lần hai;
// mỗi yêu cầu ghi mang Idempotency-Key, gửi lại giữ nguyên khóa.
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import { addOption, emptyDraft, setRow } from "./editRules";
import { fail, ok } from "./productsTestkit";
import { useSaveProduct, type SaveInput } from "./useSaveProduct";

vi.mock("../../api", () => ({
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  updateVariant: vi.fn(),
  attachProductImage: vi.fn(),
  createStockDocument: vi.fn(),
  replaceStockDocumentLines: vi.fn(),
  postStockDocument: vi.fn(),
}));

const PRODUCT = {
  id: "p1",
  code: "A1",
  name: "Áo",
  description: "",
  article: [],
  status: "draft",
  version: 1,
  unit: "Chiếc",
  barcode: "",
  createdAt: "2026-12-01T00:00:00Z",
  images: [],
  variants: [
    {
      id: "v1",
      sku: "A1-DEN-S",
      barcode: "2000000001",
      color: "Đen",
      size: "S",
      price: 100,
      costPrice: 50,
      status: "active",
      version: 1,
    },
  ],
};

function input(): SaveInput {
  let d = { ...emptyDraft(), code: "A1", name: "Áo" };
  d = addOption(addOption(d, "color", "Đen"), "size", "S");
  d = setRow(d, "new:Đen|S", { price: "100", costPrice: "50", opening: "3" });
  return { draft: d, images: [], warehouseId: "w1", supplierId: "", canCost: true };
}

/** Khóa Idempotency-Key của từng lần gọi. */
const keys = (fn: unknown) =>
  vi
    .mocked(fn as (o: { headers: Record<string, string> }) => unknown)
    .mock.calls.map((c) => c[0].headers["Idempotency-Key"]);

const doc = (version: number) => ({ id: "d1", version });

describe("useSaveProduct", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.createProduct).mockImplementation(() => ok(PRODUCT, 201) as never);
  });

  it.each(["document", "lines", "post"] as const)("lỗi ở bước %s: lưu lại chỉ làm tiếp, giữ khóa", async (bad) => {
    let broken = true;
    const reply = (step: string, version: number) => () =>
      (step === bad && broken ? fail(500, "internal") : ok(doc(version))) as never;
    vi.mocked(api.createStockDocument).mockImplementation(reply("document", 1));
    vi.mocked(api.replaceStockDocumentLines).mockImplementation(reply("lines", 2));
    vi.mocked(api.postStockDocument).mockImplementation(reply("post", 3));
    const { result } = renderHook(() => useSaveProduct());

    const first = await act(() => result.current.save(input()));
    expect(first).toMatchObject({ ok: false, fail: { step: bad } });
    expect(result.current.progress.productId).toBe("p1");

    broken = false;
    const second = await act(() => result.current.save({ ...input(), draft: first.draft }));
    expect(second.ok).toBe(true);
    expect(api.createProduct).toHaveBeenCalledTimes(1);
    expect(keys(api.createProduct)[0]).toBeTruthy();
    const fn = {
      document: api.createStockDocument,
      lines: api.replaceStockDocumentLines,
      post: api.postStockDocument,
    }[bad];
    const [a, b] = keys(fn);
    expect(a).toBeTruthy();
    expect(b).toBe(a);
    for (const other of [api.createStockDocument, api.replaceStockDocumentLines, api.postStockDocument])
      expect(vi.mocked(other).mock.calls.length).toBe(other === fn ? 2 : 1);
    expect(vi.mocked(api.replaceStockDocumentLines).mock.calls[0]?.[0]).toMatchObject({
      body: { version: 1, lines: [{ variantId: "v1", quantity: 3, unitCost: 50 }] },
    });
  });

  // Máy chủ tăng version của sản phẩm ở mỗi lần sửa sản phẩm con (Writer.UpdateVariant); gửi số cũ ở bước ảnh thì bị báo
  // nhầm "Người khác vừa sửa".
  it("sửa sản phẩm con rồi gắn ảnh trong một lần lưu: ảnh mang version mới của sản phẩm", async () => {
    const saved = { ...PRODUCT.variants[0], weightGrams: 300, version: 2 };
    vi.mocked(api.updateVariant).mockImplementation(() => ok(saved) as never);
    vi.mocked(api.attachProductImage).mockImplementation(
      () => ok({ ...PRODUCT, version: 3, images: [{ id: "i1", fileId: "f1" }], variants: [saved] }) as never,
    );
    const { result } = renderHook(() => useSaveProduct());

    const draft = setRow(input().draft, "new:Đen|S", { weight: "300", opening: "" });
    const images = [{ key: "a", fileId: "f1", color: "" }];
    const res = await act(() => result.current.save({ ...input(), draft, images }));

    expect(res.ok).toBe(true);
    expect(api.updateVariant).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.attachProductImage).mock.calls[0]?.[0]).toMatchObject({ body: { productVersion: 2 } });
  });

  describe("chọn Đang bán", () => {
    const withImage = () => {
      vi.mocked(api.attachProductImage).mockImplementation(
        () => ok({ ...PRODUCT, version: 2, images: [{ id: "i1", fileId: "f1" }] }) as never,
      );
      const base = input();
      const draft = { ...setRow(base.draft, "new:Đen|S", { opening: "" }), status: "active" as const };
      return { ...base, draft, images: [{ key: "a", fileId: "f1", color: "" }] };
    };

    it("tạo ở Mới, gắn ảnh xong mới đổi sang Đang bán", async () => {
      vi.mocked(api.updateProduct).mockImplementation(() => ok({ ...PRODUCT, status: "active", version: 3 }) as never);
      const { result } = renderHook(() => useSaveProduct());
      const res = await act(() => result.current.save(withImage()));

      expect(res).toMatchObject({ ok: true, saved: "active" });
      expect(vi.mocked(api.createProduct).mock.calls[0]?.[0]).toMatchObject({ body: { status: "draft" } });
      expect(vi.mocked(api.updateProduct).mock.calls[0]?.[0]).toMatchObject({ body: { status: "active", version: 2 } });
      const at = (fn: unknown) => vi.mocked(fn as () => void).mock.invocationCallOrder[0] ?? 0;
      expect(at(api.updateProduct)).toBeGreaterThan(at(api.attachProductImage));
    });

    it("máy chủ báo còn thiếu: phần khác đã lưu, sản phẩm ở Mới, lưu lại chỉ gửi bước đổi trạng thái", async () => {
      vi.mocked(api.updateProduct).mockImplementation(() => fail(422, "not_ready_for_shelf"));
      const { result } = renderHook(() => useSaveProduct());
      const sent = withImage();
      const res = await act(() => result.current.save(sent));
      expect(res).toMatchObject({ ok: false, fail: { step: "launch" }, saved: "draft" });

      await act(() => result.current.save({ ...sent, draft: res.draft, images: res.images }));
      expect(api.createProduct).toHaveBeenCalledTimes(1);
      expect(api.attachProductImage).toHaveBeenCalledTimes(1);
      expect(api.updateProduct).toHaveBeenCalledTimes(2);
    });
  });
});
