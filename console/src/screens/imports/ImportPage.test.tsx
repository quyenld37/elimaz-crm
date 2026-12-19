// @vitest-environment jsdom
// Màn Nhập Excel (Task 641; Task 723 dựng lại bằng khung và shadcn, cùng logic và câu chữ): thanh bước của ui, mọi kết quả kiểm cùng một khuôn
// (tên tệp + chip + nút), bảng lỗi 3 cột, 4 ô số của tệp hợp lệ, hỏi trước khi áp dụng, tệp đã nhập, không quyền tải.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import type { CatalogImport, Grant, Me } from "../../api";
import { queryKey } from "../../app/queryClient";
import { ImportPage, TEXT_NO_UPLOAD_RIGHT } from "./ImportPage";

const ID = "0195f3b2-0000-7000-8000-00000000f001";
const OLD = "0195f3b2-0000-7000-8000-00000000f000";

let imports: Record<string, CatalogImport>;
let applies: unknown[];

const base: CatalogImport = {
  id: ID,
  fileId: "f1",
  status: "ready",
  summary: { models: 200, create: 312, update: 640, unchanged: 110 },
  errors: [],
  version: 3,
  createdAt: "2026-11-28T14:40:00Z",
};

beforeEach(() => {
  applies = [];
  imports = { [ID]: base };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      const json = (b: unknown, status = 200) =>
        new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
      const m = /^\/api\/v1\/catalog\/imports\/([^/]+)(\/apply)?$/.exec(url.pathname);
      if (m?.[2] !== undefined) {
        applies.push({
          id: m[1],
          key: req.headers.get("Idempotency-Key"),
          body: JSON.parse(await req.text()) as unknown,
        });
        const cur = imports[m[1] ?? ""];
        return json({ ...cur, status: "applied" });
      }
      if (m !== null) return json(imports[m[1] ?? ""]);
      return json({ error: "not_implemented", request_id: "t" }, 501);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const grants = (...perms: string[]): Grant[] =>
  ["catalog.import", ...perms].map((permission) => ({ permission, scope: { type: "all", id: "" } }));

function renderAt(search: string, g: Grant[] = grants("files.upload")) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const me: Me = { userId: "u1", email: "lan@elimaz.vn", grants: g };
  qc.setQueryData(queryKey("identity.me"), me);
  const router = createMemoryRouter([{ path: "/nhap-excel", element: <ImportPage /> }], {
    initialEntries: [`/nhap-excel${search}`],
  });
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const LONG = "san-pham-thang-12-ban-cuoi-cung-da-sua-lan-3-cua-chi-lan.xlsx";

describe("ImportPage", () => {
  it("chưa chọn tệp: thanh bước ở bước 1, hai thẻ Tải tệp mẫu và Chọn tệp, ô thả tệp .xlsx", async () => {
    renderAt("");
    const steps = await screen.findByRole("list", { name: "Các bước nhập" });
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map((li) => li.textContent.replace(/\(.*\)/, "").trim()),
    ).toEqual(["1Tải tệp mẫu", "2Chọn tệp", "3Kiểm", "4Áp dụng"]);
    expect(within(steps).getAllByRole("listitem")[0]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("button", { name: "Tải tệp mẫu (.xlsx)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chọn tệp .xlsx đã điền" })).toBeTruthy();
    expect(screen.getByText(/Tối đa 20.000 dòng/)).toBeTruthy();
  });

  it("thiếu quyền tải tệp: câu báo thay ô chọn tệp", async () => {
    renderAt("", grants());
    expect(await screen.findByText(TEXT_NO_UPLOAD_RIGHT)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Chọn tệp .xlsx đã điền" })).toBeNull();
  });

  it("tệp sai loại bị từ chối ngay: hộp lỗi, không gửi lên", async () => {
    renderAt("");
    const input = await screen.findByLabelText("Chọn tệp Excel");
    fireEvent.change(input, { target: { files: [new File(["x"], "ds.csv", { type: "text/csv" })] } });
    expect(await screen.findByText(/Tệp không phải Excel \(\.xlsx\)/)).toBeTruthy();
  });

  it("tệp 37 lỗi: tên tệp dài + chip + nút Chọn tệp đã sửa, hộp báo chưa ghi gì, bảng Dòng/Cột/Lỗi", async () => {
    imports[ID] = {
      ...base,
      status: "invalid",
      summary: { models: 0, create: 0, update: 0, unchanged: 0, errors: 37 },
      errors: [
        { code: "x", row: 0, column: "Giá bán", message: 'Thiếu cột bắt buộc "Giá bán"' },
        { code: "x", row: 14, column: "SKU", message: "SKU trùng với dòng 9" },
        { code: "x", row: 402, column: "", message: "Tên mẫu tối đa 200 ký tự" },
      ],
    };
    renderAt(`?id=${ID}&tep=${LONG}`);
    expect(await screen.findByText(LONG)).toBeTruthy();
    expect(screen.getByText("37 lỗi")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chọn tệp đã sửa" })).toBeTruthy();
    expect(screen.getByText("Chưa ghi gì: tệp có 37 lỗi.")).toBeTruthy();
    const table = screen.getByRole("table", { name: "Lỗi theo dòng" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Dòng", "Cột", "Lỗi"]);
    expect(within(table).getByText("Cả tệp")).toBeTruthy();
    expect(within(table).getByText("Cả dòng")).toBeTruthy();
    expect(screen.getByText("Đang hiện 3 lỗi đầu trong 37 lỗi.")).toBeTruthy();
    // Bước 3 đang làm: hai bước đầu có dấu ✓.
    const steps = screen.getByRole("list", { name: "Các bước nhập" });
    expect(within(steps).getAllByRole("listitem")[2]?.getAttribute("aria-current")).toBe("step");
  });

  it("tệp hợp lệ: 4 ô số, Áp dụng… hỏi lại rồi gửi version đã đọc", async () => {
    renderAt(`?id=${ID}&tep=san-pham-thang-12.xlsx`);
    const tiles = await screen.findByRole("group", { name: "Kết quả kiểm" });
    expect(
      within(tiles)
        .getAllByText(/^\d+$/)
        .map((n) => n.textContent),
    ).toEqual(["200", "312", "640", "110"]);
    expect(screen.getByText("Hợp lệ")).toBeTruthy();
    expect(screen.getByText(/hoặc đủ 1\.062 biến thể, hoặc không gì cả/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng…" }));
    const dlg = await screen.findByRole("alertdialog", { name: "Áp dụng tệp nhập?" });
    expect(within(dlg).getByText(/Giá đổi của mẫu đang bán hiện trên web ngay sau đó/)).toBeTruthy();
    expect(applies).toHaveLength(0);
    fireEvent.click(within(dlg).getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => {
      expect(applies).toHaveLength(1);
    });
    expect(applies[0]).toMatchObject({ id: ID, body: { version: 3 } });
    expect(await screen.findByText("Đã nhập xong.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Xem danh sách sản phẩm" }).getAttribute("href")).toBe("/san-pham");
  });

  it("tệp đã nhập trước đây: hộp thông tin kèm giờ của lần nhập cũ, nút Chọn tệp khác", async () => {
    imports[ID] = { ...base, status: "duplicate", duplicateOf: OLD };
    imports[OLD] = { ...base, id: OLD, status: "applied" };
    renderAt(`?id=${ID}&tep=a.xlsx`);
    expect(await screen.findByText("Đã nhập trước đây")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chọn tệp khác" })).toBeTruthy();
    expect(await screen.findByText(/^Tệp này đã nhập lúc \d\d:\d\d \d\d\/\d\d\.$/)).toBeTruthy();
  });

  it("áp dụng không được: một lỗi thì nói dòng và lý do, Chọn tệp đã sửa", async () => {
    imports[ID] = {
      ...base,
      status: "failed",
      errors: [{ code: "x", row: 14, column: "SKU", message: "SKU đã dùng cho mẫu khác." }],
    };
    renderAt(`?id=${ID}&tep=a.xlsx`);
    expect(await screen.findByText("Không ghi được, không có gì thay đổi.")).toBeTruthy();
    expect(screen.getByText("Dòng 14: SKU đã dùng cho mẫu khác. Sửa tệp rồi tải lên lại.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Chọn tệp đã sửa" })).toBeTruthy();
  });

  it("không mở được bản nhập: hộp lỗi có Thử lại", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json({ error: "internal", request_id: "r" }, { status: 500 }))),
    );
    renderAt(`?id=${ID}`);
    expect(await screen.findByText("Không mở được bản nhập.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
  });
});
