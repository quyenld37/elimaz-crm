// @vitest-environment jsdom
// Lưu phiếu kho dở dang: bấm Lưu lại đi tiếp đúng phiếu đó, không lập phiếu thứ hai; bỏ thì hủy phiếu.
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../../api";
import { useSaveDoc } from "./useSaveDoc";

vi.mock("../../api", () => ({
  createStockDocument: vi.fn(),
  replaceStockDocumentLines: vi.fn(),
  postStockDocument: vi.fn(),
  getStockDocument: vi.fn(),
  cancelStockDocument: vi.fn(),
}));

const ok = (data: unknown) => Promise.resolve({ data, request: new Request("http://x"), response: new Response() });
const fail = (status: number, error: string) =>
  Promise.resolve({
    data: undefined,
    error: { error, request_id: "r1" },
    request: new Request("http://x"),
    response: new Response(null, { status }),
  });
const doc = (version: number, status = "draft") => ({ id: "d1", code: "PN1", version, status, lines: [] });
const HEAD = { warehouseId: "w1", kind: "import" as const, note: "", party: "other" as const };
const LINES = [{ variantId: "v1", quantity: 3 }];

const calls = (fn: unknown) =>
  vi.mocked(fn as (o: { headers: Record<string, string>; body: unknown }) => unknown).mock.calls.map((c) => c[0]);
const key = (fn: unknown, i: number) => calls(fn)[i]?.headers["Idempotency-Key"];

/* eslint-disable @typescript-eslint/no-explicit-any */
const answer = (fn: unknown, ...replies: Promise<any>[]) => {
  for (const r of replies) vi.mocked(fn as () => any).mockReturnValueOnce(r);
};

describe("useSaveDoc", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  const save = async (hook: { current: ReturnType<typeof useSaveDoc> }, lines = LINES, head = HEAD) => {
    let r: Awaited<ReturnType<ReturnType<typeof useSaveDoc>["save"]>> | undefined;
    await act(async () => {
      r = await hook.current.save(head, lines);
    });
    return r;
  };

  it("lỗi tạo phiếu chưa rõ kết quả: bấm lại dùng đúng khóa cũ, ô đầu phiếu khóa", async () => {
    answer(api.createStockDocument, fail(500, "internal"), ok(doc(1)));
    answer(api.replaceStockDocumentLines, ok(doc(2)));
    answer(api.postStockDocument, ok(doc(3, "posted")));
    const { result } = renderHook(() => useSaveDoc());
    expect((await save(result))?.ok).toBe(false);
    expect(result.current.headLocked).toBe(true);
    expect((await save(result))?.ok).toBe(true);
    expect(key(api.createStockDocument, 1)).toBe(key(api.createStockDocument, 0));
  });

  it("lỗi ghi sổ: bấm lại đọc phiếu rồi ghi tiếp, không tạo phiếu thứ hai", async () => {
    answer(api.createStockDocument, ok(doc(1)));
    answer(api.replaceStockDocumentLines, ok(doc(2)), ok(doc(3)));
    answer(api.postStockDocument, fail(500, "internal"), ok(doc(4, "posted")));
    answer(api.getStockDocument, ok(doc(2)));
    const { result } = renderHook(() => useSaveDoc());
    expect((await save(result))?.ok).toBe(false);
    const r = await save(result, [{ variantId: "v1", quantity: 5 }]);
    expect(r).toMatchObject({ ok: true, late: false });
    expect(api.createStockDocument).toHaveBeenCalledTimes(1);
    expect(calls(api.replaceStockDocumentLines)[1]?.body).toEqual({
      version: 2,
      lines: [{ variantId: "v1", quantity: 5 }],
    });
    expect(calls(api.postStockDocument)[1]?.body).toEqual({ version: 3 });
  });

  it("lần trước đã vào tồn rồi: không ghi lại, báo sửa sau đó chưa được ghi", async () => {
    answer(api.createStockDocument, ok(doc(1)));
    answer(api.replaceStockDocumentLines, ok(doc(2)));
    answer(api.postStockDocument, fail(500, "internal"));
    answer(api.getStockDocument, ok(doc(3, "posted")));
    const { result } = renderHook(() => useSaveDoc());
    await save(result);
    expect(await save(result, [{ variantId: "v1", quantity: 9 }])).toMatchObject({ ok: true, late: true });
    expect(api.replaceStockDocumentLines).toHaveBeenCalledTimes(1);
    expect(api.postStockDocument).toHaveBeenCalledTimes(1);
  });

  it("bỏ phiếu còn dở thì hủy đúng phiếu đó; chưa lập phiếu thì không gọi gì", async () => {
    const { result } = renderHook(() => useSaveDoc());
    act(() => {
      result.current.abandon();
    });
    expect(api.getStockDocument).not.toHaveBeenCalled();
    answer(api.createStockDocument, ok(doc(1)));
    answer(api.replaceStockDocumentLines, fail(422, "bad"));
    answer(api.getStockDocument, ok(doc(1)));
    answer(api.cancelStockDocument, ok(doc(2, "cancelled")));
    await save(result);
    await act(async () => {
      result.current.abandon();
      await Promise.resolve();
    });
    expect(calls(api.cancelStockDocument)[0]).toMatchObject({ path: { id: "d1" }, body: { version: 1 } });
  });

  const OTHER = { ...HEAD, warehouseId: "w2", note: "Hỏng" };
  const refused = async () => {
    answer(api.createStockDocument, ok(doc(1)));
    answer(api.replaceStockDocumentLines, ok(doc(2)));
    answer(api.postStockDocument, fail(409, "insufficient_stock"));
    const { result } = renderHook(() => useSaveDoc());
    expect((await save(result))?.ok).toBe(false);
    return result;
  };

  it("ghi sổ bị từ chối: đầu phiếu mở khóa; đổi đầu phiếu thì hủy phiếu nháp rồi lập phiếu mới", async () => {
    const result = await refused();
    expect(result.current.headLocked).toBe(false);
    answer(api.getStockDocument, ok(doc(2)));
    answer(api.cancelStockDocument, ok(doc(3, "cancelled")));
    answer(api.createStockDocument, ok({ ...doc(1), id: "d2" }));
    answer(api.replaceStockDocumentLines, ok({ ...doc(2), id: "d2" }));
    answer(api.postStockDocument, ok({ ...doc(3, "posted"), id: "d2" }));
    expect(await save(result, LINES, OTHER)).toMatchObject({ ok: true, late: false, doc: { id: "d2" } });
    expect(calls(api.cancelStockDocument)).toMatchObject([{ path: { id: "d1" }, body: { version: 2 } }]);
    expect(calls(api.createStockDocument)[1]?.body).toEqual(OTHER);
    expect(calls(api.postStockDocument)[1]).toMatchObject({ path: { id: "d2" } });
    expect(api.postStockDocument).toHaveBeenCalledTimes(2);
  });

  it("đầu phiếu không đổi: đi tiếp phiếu nháp cũ, không hủy", async () => {
    const result = await refused();
    answer(api.getStockDocument, ok(doc(2)));
    answer(api.replaceStockDocumentLines, ok(doc(3)));
    answer(api.postStockDocument, ok(doc(4, "posted")));
    expect((await save(result))?.ok).toBe(true);
    expect(api.cancelStockDocument).not.toHaveBeenCalled();
    expect(api.createStockDocument).toHaveBeenCalledTimes(1);
  });

  it("đổi đầu phiếu mà phiếu cũ đã vào tồn: không lập phiếu thứ hai", async () => {
    const result = await refused();
    answer(api.getStockDocument, ok(doc(3, "posted")));
    expect(await save(result, LINES, OTHER)).toMatchObject({ ok: true, late: true });
    expect(api.cancelStockDocument).not.toHaveBeenCalled();
    expect(api.createStockDocument).toHaveBeenCalledTimes(1);
  });

  it("hủy phiếu cũ chưa rõ kết quả: chưa lập phiếu mới; bấm lại đọc thấy đã hủy mới lập", async () => {
    const result = await refused();
    answer(api.getStockDocument, ok(doc(2)), ok(doc(2)), ok(doc(3, "cancelled")));
    answer(api.cancelStockDocument, fail(500, "internal"));
    expect((await save(result, LINES, OTHER))?.ok).toBe(false);
    expect(result.current.headLocked).toBe(true);
    expect(api.createStockDocument).toHaveBeenCalledTimes(1);
    answer(api.createStockDocument, ok({ ...doc(1), id: "d2" }));
    answer(api.replaceStockDocumentLines, ok(doc(2)));
    answer(api.postStockDocument, ok(doc(3, "posted")));
    // Lần đọc thứ hai còn thấy nháp thì hủy lại; ở đây máy chủ đã hủy xong.
    answer(api.cancelStockDocument, fail(409, "version_conflict"));
    expect((await save(result, LINES, OTHER))?.ok).toBe(false);
    expect(api.createStockDocument).toHaveBeenCalledTimes(1);
    expect((await save(result, LINES, OTHER))?.ok).toBe(true);
    expect(api.createStockDocument).toHaveBeenCalledTimes(2);
    expect(api.postStockDocument).toHaveBeenCalledTimes(2);
  });

  it("ghi sổ chưa rõ kết quả: đầu phiếu vẫn khóa", async () => {
    answer(api.createStockDocument, ok(doc(1)));
    answer(api.replaceStockDocumentLines, ok(doc(2)));
    answer(api.postStockDocument, fail(500, "internal"));
    const { result } = renderHook(() => useSaveDoc());
    await save(result);
    expect(result.current.headLocked).toBe(true);
  });

  it("bật công tắc cập nhật giá nhập: chỉ lệnh ghi sổ mang updateImportPrice", async () => {
    answer(api.createStockDocument, ok(doc(1)));
    answer(api.replaceStockDocumentLines, ok(doc(2)));
    answer(api.postStockDocument, ok(doc(3, "posted")));
    const { result } = renderHook(() => useSaveDoc());
    await act(async () => {
      await result.current.save(HEAD, LINES, true);
    });
    expect(calls(api.createStockDocument)[0]?.body).toEqual(HEAD);
    expect(calls(api.postStockDocument)[0]?.body).toEqual({ version: 2, updateImportPrice: true });
  });
});
