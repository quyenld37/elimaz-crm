// @vitest-environment jsdom
// Sửa, xóa phiếu đã ghi sổ (KHO-5): gửi đúng lời gọi, và mỗi lỗi của máy chủ thì người dùng thấy gì.
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHIEU, khoGia } from "../../../qa/fakeKho.ts";
import { bodyOf, meReply, renderScreens, reply } from "../../app/screenTestkit";
import { screens } from "./route";
import { stubScreen } from "./screenStubs";

const KHO = [
  "inventory.read",
  "catalog.read",
  "catalog.cost.read",
  "inventory.documents.create",
  "inventory.documents.post",
  "inventory.documents.read",
  "inventory.documents.detail",
  "inventory.supplier_documents.update",
  "inventory.documents.delete",
  "inventory.move_lines.update",
];
const phieu = PHIEU.find((p) => p.source === "supplier" && p.direction === "in" && p.lines.length < 5);
if (phieu === undefined) throw new Error("dữ liệu giả thiếu phiếu nhập lập tay");
const sku = () => {
  const r = khoGia("GET", new URL(`http://gia/api/v1/inventory/moves/${encodeURIComponent(phieu.key)}`));
  return (r?.body as { lines: { variantId: string; sku: string }[] }).lines[0];
};

beforeEach(stubScreen);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Dựng màn; lệnh sửa, xóa trả `error`. Trả danh sách lệnh ghi đã nhận. */
function open(path: string, error: Record<string, unknown>) {
  const sent: { method: string; path: string; key: string | null; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      if (url.pathname === "/api/v1/me")
        return meReply(KHO.map((permission) => ({ permission, scope: { type: "all" as const, id: "" } })));
      if (req.method !== "GET") {
        const key = req.headers.get("Idempotency-Key");
        sent.push({ method: req.method, path: url.pathname, key, body: await bodyOf(req) });
        return reply(error, 409);
      }
      const r = khoGia(req.method, url);
      return r === undefined ? reply([]) : reply(r.body, r.status);
    }),
  );
  renderScreens(screens, path);
  return sent;
}

async function edit(error: Record<string, unknown>) {
  const sent = open(`/kho/phieu?sua=${encodeURIComponent(phieu?.key ?? "")}`, error);
  fireEvent.click(await screen.findByRole("button", { name: "Lưu" }));
  return sent;
}

async function remove(error: Record<string, unknown>) {
  const sent = open(`/kho/phieu?kieu=supplier&id=${phieu?.code ?? ""}`, error);
  fireEvent.keyDown(await screen.findByRole("button", { name: `Thao tác với ${phieu?.code ?? ""}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: /Xóa/u }));
  // Nút Xóa bật khi đã đọc xong phiếu.
  await screen.findByText("Tổng SL");
  fireEvent.click(screen.getByRole("button", { name: /^Xóa$/u }));
  return sent;
}

const NOT_EDITABLE = /Phiếu này không sửa, xóa được/u;
const reload = () => screen.queryByRole("button", { name: "Tải lại" });

describe.each([
  ["sửa", edit, "PUT", "posted"],
  ["xóa", remove, "POST", "delete"],
] as const)("%s phiếu đã ghi sổ", (_, act, method, tail) => {
  it("document_not_editable: báo lý do, có nút Tải lại", async () => {
    const sent = await act({ error: "document_not_editable" });
    expect((await screen.findAllByText(NOT_EDITABLE)).length).toBeGreaterThan(0);
    expect(reload()).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.method).toBe(method);
    expect(sent[0]?.path).toBe(`/api/v1/inventory/documents/${phieu.documentId ?? ""}/${tail}`);
    expect(sent[0]?.key).toBeTruthy();
    expect(sent[0]?.body.version).toBe(phieu.version);
  });

  it("version_conflict: có nút Tải lại", async () => {
    await act({ error: "version_conflict" });
    expect(await screen.findByRole("button", { name: "Tải lại" })).toBeTruthy();
  });

  it("insufficient_stock: nói mã nào thiếu, không đòi tải lại", async () => {
    const line = sku();
    await act({ error: "insufficient_stock", variantId: line?.variantId, available: 0 });
    expect((await screen.findAllByText(new RegExp(`${line?.sku ?? "?"}(:| thiếu)`, "u"))).length).toBeGreaterThan(0);
    expect(reload()).toBeNull();
  });
});
