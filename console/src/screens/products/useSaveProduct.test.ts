// @vitest-environment jsdom
// Lưu dở dang (plan việc 2): đã có sản phẩm mà phiếu tồn đầu lỗi thì bấm lại chỉ làm tiếp, không tạo sản phẩm lần hai;
// mỗi yêu cầu ghi mang Idempotency-Key, gửi lại giữ nguyên khóa.
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import { client } from "../../api/client.gen";
import { addOption, emptyDraft, setRow } from "./editRules";
import { fail, ok } from "./productsTestkit";
import { useSaveProduct, type SaveInput } from "./useSaveProduct";

vi.mock("../../api", () => ({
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
  let post = vi.spyOn(client, "post");
  beforeEach(() => {
    vi.clearAllMocks();
    post = vi.spyOn(client, "post");
    post.mockImplementation(() => ok(PRODUCT, 201));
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
    expect(post).toHaveBeenCalledTimes(1);
    expect(keys(post)[0]).toBeTruthy();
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
});
