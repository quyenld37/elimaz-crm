// @vitest-environment jsdom
// Bảng dùng chung (Task 716): đủ trạng thái (tải, trống, lỗi, 403) không vẽ dòng cũ, chọn cả trang, phân trang luôn hiện.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable, type Column, type DataTableProps } from "./data-table";

interface Row {
  id: string;
  name: string;
}
const ROWS: Row[] = [
  { id: "a", name: "Áo A" },
  { id: "b", name: "Áo B" },
];
const COLS: Column<Row>[] = [{ key: "name", header: "Tên", cell: (r) => r.name }];

function mount(over: Partial<DataTableProps<Row>> = {}) {
  return render(
    <DataTable
      columns={COLS}
      rows={ROWS}
      rowId={(r) => r.id}
      noun="đơn"
      pager={{ page: 0, pageSize: 50, hasNext: false, onPage: () => undefined, onPageSize: () => undefined }}
      {...over}
    />,
  );
}

afterEach(cleanup);

describe("DataTable: trạng thái", () => {
  it("sẵn sàng: vẽ dòng và thanh phân trang", () => {
    mount();
    expect(screen.getByText("Áo A")).toBeTruthy();
    expect(screen.getByText("1–2 đơn")).toBeTruthy();
  });

  it("trống: câu trống, phân trang vẫn hiện '0 đơn'", () => {
    mount({ rows: [], empty: { title: "Chưa có đơn chờ xác nhận" } });
    expect(screen.getByText("Chưa có đơn chờ xác nhận")).toBeTruthy();
    expect(screen.getByText("0 đơn")).toBeTruthy();
  });

  it("lỗi: không vẽ dòng cũ, có mã yêu cầu và nút thử lại; phân trang khóa ›", () => {
    const retry = vi.fn();
    mount({
      state: "error",
      requestId: "req-9",
      onRetry: retry,
      pager: { page: 0, pageSize: 50, hasNext: true, onPage: () => undefined, onPageSize: () => undefined },
    });
    expect(screen.queryByText("Áo A")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("req-9");
    fireEvent.click(screen.getByRole("button", { name: /Thử lại/ }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Trang sau" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Chưa có số liệu")).toBeTruthy();
    expect(screen.queryByText(/^0 /)).toBeNull();
  });

  it("403 và đang tải: không vẽ dòng cũ, không như danh sách trống", () => {
    mount({ state: "forbidden" });
    expect(screen.queryByText("Áo A")).toBeNull();
    expect(screen.getByText(/chưa có quyền xem/)).toBeTruthy();
    expect(screen.queryByText(/Chưa có đơn nào/)).toBeNull();
    cleanup();
    mount({ state: "loading" });
    expect(screen.queryByText("Áo A")).toBeNull();
    expect(screen.queryByText(/Chưa có đơn nào/)).toBeNull();
    expect(screen.getByRole("button", { name: "Trang trước" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("DataTable: chọn nhiều dòng", () => {
  it("chọn cả trang thêm mọi dòng trang này, giữ dòng đã chọn ở trang khác; bấm lại bỏ trang này", () => {
    const onChange = vi.fn();
    const { rerender } = mount({ selection: { selected: new Set(["z"]), onChange } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn cả trang này" }));
    expect([...(onChange.mock.lastCall?.[0] as Set<string>)].sort()).toEqual(["a", "b", "z"]);

    rerender(
      <DataTable
        columns={COLS}
        rows={ROWS}
        rowId={(r) => r.id}
        noun="đơn"
        selection={{ selected: new Set(["a", "b", "z"]), onChange }}
        pager={{ page: 0, pageSize: 50, hasNext: false, onPage: () => undefined, onPageSize: () => undefined }}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn cả trang này" }));
    expect([...(onChange.mock.lastCall?.[0] as Set<string>)]).toEqual(["z"]);
  });

  it("chọn một phần: ô chọn cả trang ở trạng thái nửa; trang trống thì khóa ô chọn cả trang", () => {
    mount({ selection: { selected: new Set(["a"]), onChange: () => undefined } });
    expect(screen.getByRole("checkbox", { name: "Chọn cả trang này" }).getAttribute("data-state")).toBe(
      "indeterminate",
    );
    cleanup();
    mount({ rows: [], selection: { selected: new Set(), onChange: () => undefined } });
    expect(screen.getByRole("checkbox", { name: "Chọn cả trang này" }).hasAttribute("disabled")).toBe(true);
  });

  it("bấm ô chọn một dòng đảo dòng đó", () => {
    const onChange = vi.fn();
    mount({ selection: { selected: new Set(["a"]), onChange }, rowLabel: (r) => `Chọn ${r.name}` });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn Áo A" }));
    expect([...(onChange.mock.lastCall?.[0] as Set<string>)]).toEqual([]);
  });
});

describe("DataTable: ghim cột khi cuộn ngang (chủ shop chọn 18/12)", () => {
  const WIDE: Column<Row>[] = [
    { key: "ma", header: "Mã", width: "w-32", pin: "left", cell: (r) => r.id },
    { key: "name", header: "Tên", width: "w-64", cell: (r) => r.name },
    { key: "act", header: "", width: "w-10", pin: "right", cell: () => "⋯" },
  ];
  const sel = { selected: new Set<string>(), onChange: () => undefined };
  const cells = (text: string) => screen.getAllByText(text).map((el) => el.closest("td,th")?.className ?? "");

  it("có ô chọn: ô chọn dính mép trái, cột ghim trái dính ngay sau ô chọn, cột ghim phải dính mép phải", () => {
    mount({ columns: WIDE, selection: sel });
    const head = screen.getByRole("checkbox", { name: "Chọn cả trang này" }).closest("th")?.className ?? "";
    expect(head).toMatch(/\bsticky\b.*\bleft-0\b/u);
    const firstCheck = screen.getByRole("checkbox", { name: "Chọn a" }).closest("td")?.className ?? "";
    expect(firstCheck).toMatch(/\bsticky\b/u);
    expect(cells("Mã")[0]).toMatch(/\bsticky\b.*\bleft-10\b/u);
    expect(cells("a")[0]).toMatch(/\bsticky\b.*\bleft-10\b/u);
    for (const c of cells("⋯")) expect(c).toMatch(/\bsticky\b.*\bright-0\b/u);
  });

  it("không ô chọn: cột ghim trái dính mép trái; cột không ghim không dính", () => {
    mount({ columns: WIDE });
    expect(cells("a")[0]).toMatch(/\bsticky\b.*\bleft-0\b/u);
    expect(cells("Áo A")[0]).not.toMatch(/\bsticky\b/u);
  });

  it("bảng không ghim (màn Đơn): ô chọn không dính", () => {
    mount({ selection: sel });
    const td = screen.getByRole("checkbox", { name: "Chọn a" }).closest("td")?.className ?? "";
    expect(td).not.toMatch(/\bsticky\b/u);
  });
});
