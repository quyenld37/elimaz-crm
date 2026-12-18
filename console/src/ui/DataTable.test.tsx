// @vitest-environment jsdom
// Bảng dữ liệu (Task 569, mockup bộ component mục 4): sắp xếp, chọn nhiều, ⋯ mỗi dòng, tải thêm, đủ trạng thái.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable, type DataColumn, type DataTableProps } from "./DataTable";
import { changeValue, isChecked, isMixed } from "./selectTestkit";

afterEach(() => {
  cleanup();
  localStorage.clear(); // số dòng/trang được nhớ trong trình duyệt
});

interface Row {
  id: string;
  name: string;
  price: number;
}
const ROWS: Row[] = [
  { id: "a", name: "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa", price: 350000 },
  { id: "b", name: "Áo sơ mi lụa", price: 289000 },
  { id: "c", name: "Quần âu", price: 320000 },
];
const COLS: DataColumn<Row>[] = [
  { key: "name", header: "Mẫu", cell: (r) => r.name, truncate: true },
  { key: "price", header: "Giá bán", cell: (r) => String(r.price), align: "right", sortable: true, footer: "Tổng" },
];

function Harness(p: Partial<DataTableProps<Row>> & { initial?: string[] }) {
  const { initial, ...rest } = p;
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set(initial ?? []));
  return (
    <DataTable<Row>
      caption="Danh sách mẫu"
      columns={COLS}
      rows={ROWS}
      rowKey={(r) => r.id}
      selection={{ selected: sel, onChange: setSel, rowLabel: (r) => `Chọn ${r.name}` }}
      {...rest}
    />
  );
}

describe("DataTable: dòng", () => {
  it("rowClass nhận is-open / is-err / is-muted (luật nền nằm ở DataTable)", () => {
    render(
      <Harness
        initial={[]}
        rowClass={(r) => (r.id === "a" ? "is-open" : r.id === "b" ? "is-err" : r.id === "c" ? "is-muted" : undefined)}
      />,
    );
    const rows = screen.getAllByRole("row");
    // Dòng là TableRow của shadcn (Task 704): có lớp gốc của shadcn, thêm lớp do màn gắn.
    const marks = (i: number) => Array.from(rows[i]?.classList ?? []).filter((c) => /^(is-|ui-dt-)/u.test(c));
    expect(marks(1)).toEqual(["is-open"]);
    expect(marks(2)).toEqual(["is-err"]);
    expect(marks(3)).toEqual(["is-muted"]);
  });

  it("rowClass thêm lớp cho đúng dòng, giữ lớp chọn", () => {
    render(<Harness initial={["a"]} rowClass={(r) => (r.id === "a" || r.id === "b" ? "ui-dt-flash" : undefined)} />);
    const rows = screen.getAllByRole("row");
    expect(rows[1]?.className).toContain("ui-dt-flash");
    expect(rows[1]?.className).toContain("ui-dt-sel");
    const marks = (i: number) => Array.from(rows[i]?.classList ?? []).filter((c) => /^(is-|ui-dt-)/u.test(c));
    expect(marks(2)).toEqual(["ui-dt-flash"]);
    expect(marks(3)).toEqual([]);
  });
});

describe("DataTable: dữ liệu", () => {
  it("vẽ bảng có tên, tiêu đề cột, mỗi dòng một hàng; cột số canh phải; tên dài cắt một dòng", () => {
    render(<Harness />);
    const table = screen.getByRole("table", { name: "Danh sách mẫu" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toContain("Giá bán");
    expect(within(table).getAllByRole("row")).toHaveLength(1 + 3 + 1); // đầu, 3 dòng, chân
    const price = screen.getByText("350000").closest("td");
    expect(price?.className).toContain("ui-dt-r");
    expect(screen.getByText(/Đầm suông/u, { selector: ".ui-dt-text" }).closest("td")?.className).toContain(
      "ui-dt-trunc",
    );
    expect(
      screen
        .getByText(/Đầm suông/u, { selector: ".ui-dt-text" })
        .closest("td")
        ?.getAttribute("title"),
    ).toContain("Đầm suông");
  });

  it("kiểu cột (Task 661): chữ mặc định kẹp 2 dòng, `truncate` một dòng, tiền, số, ngày không bọc, không cắt", () => {
    const cols: DataColumn<Row>[] = [
      { key: "a", header: "Tên", cell: (r) => r.name },
      { key: "b", header: "Ghi chú", cell: (r) => r.name, truncate: true },
      { key: "c", header: "Tiền", kind: "money", cell: (r) => String(r.price) },
      { key: "d", header: "Ngày", kind: "date", cell: () => "12/03/2026 14:30" },
      { key: "e", header: "SL", kind: "number", cell: (r) => r.id },
    ];
    render(<DataTable<Row> caption="Kiểu cột" columns={cols} rows={ROWS} rowKey={(r) => r.id} />);
    const row = within(screen.getByRole("table")).getAllByRole("row")[1];
    if (row === undefined) throw new Error("thiếu dòng");
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]?.querySelector(".ui-dt-text:not(.ui-dt-one)")).not.toBeNull();
    expect(cells[1]?.querySelector(".ui-dt-text.ui-dt-one")).not.toBeNull();
    for (const i of [2, 3, 4]) {
      expect(cells[i]?.className).toContain("ui-dt-fixed");
      expect(cells[i]?.querySelector(".ui-dt-text")).toBeNull();
    }
    expect(cells[2]?.className).toContain("ui-dt-r");
    expect(cells[3]?.className).not.toContain("ui-dt-r");
    // Chữ đủ vẫn nằm trong DOM (CSS chỉ cắt hiển thị), không phụ thuộc rê chuột.
    expect(cells[0]?.textContent).toContain("Đầm suông công sở");
    // Hai cột chữ chia nhau bề ngang, ba cột cố định.
    const table = screen.getByRole("table");
    expect(table.style.getPropertyValue("--dt-nt")).toBe("2");
    expect(table.style.getPropertyValue("--dt-nf")).toBe("3");
  });

  it("ô nhiều phần (nút, nhiều dòng) không bị kẹp dòng: chỉ giới hạn bề ngang", () => {
    const cols: DataColumn<Row>[] = [
      {
        key: "a",
        header: "Đơn",
        truncate: true,
        cell: (r) => (
          <span>
            <b>{r.id}</b> <button type="button">Gọi</button>
          </span>
        ),
      },
      { key: "b", header: "Tên", cell: (r) => <a href="/x">{r.name}</a> },
    ];
    render(<DataTable<Row> caption="Nhiều phần" columns={cols} rows={ROWS} rowKey={(r) => r.id} />);
    const row = within(screen.getByRole("table")).getAllByRole("row")[1];
    if (row === undefined) throw new Error("thiếu dòng");
    const cells = within(row).getAllByRole("cell");
    expect(cells[0]?.querySelector(".ui-dt-text.ui-dt-free")).not.toBeNull();
    expect(cells[0]?.className).not.toContain("ui-dt-trunc");
    // Liên kết chỉ bọc chuỗi là ô chữ: kẹp 2 dòng như chuỗi trơn.
    expect(cells[1]?.querySelector(".ui-dt-text:not(.ui-dt-free)")).not.toBeNull();
    expect(within(row).getByRole("button", { name: "Gọi" })).toBeTruthy();
  });

  it("chân bảng chỉ có khi có cột khai `footer`", () => {
    render(<Harness columns={[{ key: "name", header: "Mẫu", cell: (r) => r.name }]} />);
    expect(document.querySelector("tfoot")).toBeNull();
  });

  it("sắp xếp: tiêu đề cột sortable là nút, báo aria-sort, bấm gọi onSort với khóa cột", () => {
    const onSort = vi.fn();
    render(<Harness sort={{ key: "price", dir: "desc" }} onSort={onSort} />);
    expect(screen.getByRole("columnheader", { name: /Giá bán/u }).getAttribute("aria-sort")).toBe("descending");
    expect(screen.getByRole("columnheader", { name: "Mẫu" }).getAttribute("aria-sort")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Giá bán/u }));
    expect(onSort).toHaveBeenCalledWith("price");
    expect(screen.queryByRole("button", { name: "Mẫu" })).toBeNull();
  });
});

describe("DataTable: chọn nhiều", () => {
  it("chọn từng dòng; ô đầu bảng ở trạng thái 'một phần' rồi 'tất cả'; bỏ chọn tất cả", () => {
    render(<Harness />);
    const all = () => screen.getByRole("checkbox", { name: "Chọn tất cả" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn Áo sơ mi lụa" }));
    expect(isMixed(all())).toBe(true);
    expect(isChecked(all())).toBe(false);
    fireEvent.click(all());
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").every((c) => isChecked(c))).toBe(true);
    expect(isMixed(all())).toBe(false);
    fireEvent.click(all());
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").every((c) => !isChecked(c))).toBe(true);
  });

  it("dòng đã chọn tô nền; mục đã chọn không còn trong trang không làm ô đầu bảng sai", () => {
    render(<Harness initial={["a", "zz"]} />);
    expect(screen.getByRole("checkbox", { name: /Chọn Đầm suông/u }).closest("tr")?.className).toContain("ui-dt-sel");
    expect(isMixed(screen.getByRole("checkbox", { name: "Chọn tất cả" }))).toBe(true);
  });

  it("chọn tất cả giữ nguyên các mục đã chọn ở trang khác (chỉ thêm/bỏ các dòng đang hiện)", () => {
    const onChange = vi.fn();
    render(
      <DataTable<Row>
        caption="x"
        columns={COLS}
        rows={ROWS}
        rowKey={(r) => r.id}
        selection={{ selected: new Set(["old"]), onChange, rowLabel: (r) => r.name }}
      />,
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả" }));
    expect([...(onChange.mock.calls[0] as [Set<string>])[0]].sort()).toEqual(["a", "b", "c", "old"]);
  });
});

describe("DataTable: thao tác mỗi dòng", () => {
  it("nút ⋯ có tên theo dòng, mở menu, chạy mục chọn", () => {
    const edit = vi.fn();
    render(
      <Harness
        rowActions={(r) => [
          {
            label: "Sửa",
            onSelect: () => {
              edit(r.id);
            },
          },
        ]}
        actionsLabel={(r) => `Thao tác ${r.name}`}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Thao tác Quần âu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sửa" }));
    expect(edit).toHaveBeenCalledWith("c");
  });
});

describe("DataTable: trạng thái", () => {
  it("đang tải lần đầu: khung xương đúng số cột (có cột chọn), không hiện bảng rỗng, trình đọc nghe câu đang tải", () => {
    render(<Harness rows={undefined} loading loadingLabel="Đang tải mẫu" />);
    expect(screen.getByRole("status").textContent).toContain("Đang tải mẫu");
    expect(document.querySelectorAll(".ui-dt-skrow")).toHaveLength(3);
    expect(document.querySelector(".ui-dt-skrow")?.children).toHaveLength(3); // chọn + 2 cột
    expect(screen.queryByText(/Không có/u)).toBeNull();
  });

  it("tải lại khi đã có dữ liệu: giữ bảng cũ, có thanh chạy, khóa chọn, sắp xếp, ⋯, tải thêm", () => {
    const onSort = vi.fn();
    render(
      <Harness
        refreshing
        onSort={onSort}
        rowActions={() => [{ label: "Sửa", onSelect: () => undefined }]}
        more={{ shown: 3, total: 9, hasMore: true, noun: "mẫu", onMore: () => undefined }}
      />,
    );
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector(".ui-dt-bar")).not.toBeNull();
    expect(screen.getByText("Quần âu")).toBeTruthy();
    for (const c of screen.getAllByRole<HTMLInputElement>("checkbox")) expect(c.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Giá bán/u }).disabled).toBe(true);
    for (const b of screen.getAllByRole<HTMLButtonElement>("button", { name: /Thao tác/u }))
      expect(b.disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang sau" }).disabled).toBe(true);
  });

  it("đổi tab, lọc (danh sách mới chưa về): giữ dòng cũ, mờ và khóa, không nháy sang khung xương; về thì thay", () => {
    const { rerender } = render(<Harness />);
    rerender(<Harness rows={undefined} loading loadingLabel="Đang tải mẫu" />);
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Quần âu")).toBeTruthy();
    expect(document.querySelector(".ui-dt-skrow")).toBeNull();
    rerender(<Harness rows={ROWS.slice(0, 1)} />);
    expect(screen.getByRole("table").getAttribute("aria-busy")).toBeNull();
    expect(screen.queryByText("Quần âu")).toBeNull();
  });

  it("danh sách cũ rỗng, đang tải danh sách mới: khung xương, không hiện câu trống của danh sách mới", () => {
    const { rerender } = render(<Harness rows={[]} empty={{ title: "Chưa có mẫu nào" }} />);
    rerender(<Harness rows={undefined} loading empty={{ title: "Chưa có mẫu nào" }} />);
    expect(screen.queryByText("Chưa có mẫu nào")).toBeNull();
    expect(document.querySelector(".ui-dt-skrow")).not.toBeNull();
  });

  it("đổi sang bảng có cột khác khi chưa có dữ liệu: khung xương, không vẽ dòng cũ bằng cột mới", () => {
    const { rerender } = render(<Harness />);
    rerender(<Harness rows={undefined} loading columns={COLS.slice(0, 1)} />);
    expect(screen.queryByText("Quần âu")).toBeNull();
    expect(document.querySelector(".ui-dt-skrow")).not.toBeNull();
  });

  it("lỗi rồi tải lại: khung xương, không hiện lại dòng của lần trước lỗi", () => {
    const { rerender } = render(<Harness />);
    rerender(<Harness rows={undefined} error={new Error("x")} />);
    rerender(<Harness rows={undefined} loading />);
    expect(screen.queryByText("Quần âu")).toBeNull();
    expect(document.querySelector(".ui-dt-skrow")).not.toBeNull();
  });

  it("trống thật: hiện EmptyState của màn, không vẽ bảng", () => {
    render(<Harness rows={[]} empty={{ title: "Chưa có mẫu nào", text: "Thêm mẫu đầu tiên." }} />);
    expect(screen.getByText("Chưa có mẫu nào")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("trống do lọc: nói không khớp, có nút bỏ mọi bộ lọc", () => {
    const clear = vi.fn();
    render(<Harness rows={[]} filtered onClearFilters={clear} filteredText='Đang lọc: "Hết hàng".' />);
    expect(screen.getByText("Không có kết quả nào khớp")).toBeTruthy();
    expect(screen.getByText('Đang lọc: "Hết hàng".')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ mọi bộ lọc" }));
    expect(clear).toHaveBeenCalled();
  });

  it("lỗi: hiện ErrorState có nút Thử lại, không giả làm bảng rỗng", () => {
    const retry = vi.fn();
    render(<Harness rows={undefined} error={new Error("boom")} onRetry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: /Thử lại/u }));
    expect(retry).toHaveBeenCalled();
    expect(screen.queryByText(/Không có/u)).toBeNull();
  });
});

describe("DataTable: phân trang", () => {
  const many = (n: number): Row[] =>
    Array.from({ length: n }, (_, i) => ({ id: `r${String(i)}`, name: `Mẫu ${String(i + 1)}`, price: i }));

  it("120 dòng đã tải: 50 dòng/trang, '1–50 / 120 mẫu'; Trang sau → 51–100; 20 dòng/trang → 20 dòng và về trang 1", () => {
    render(<Harness rows={many(120)} more={{ shown: 120, hasMore: false, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByText("1–50 / 120 mẫu")).toBeTruthy();
    expect(screen.getAllByRole("row").length - 2).toBe(50); // trừ dòng đầu và dòng Tổng
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(screen.getByText("51–100 / 120 mẫu")).toBeTruthy();
    expect(screen.getByText("Mẫu 51")).toBeTruthy();
    changeValue(screen.getByRole("combobox", { name: "Số dòng mỗi trang" }), "20");
    expect(screen.getByText("1–20 / 120 mẫu")).toBeTruthy();
    expect(screen.getAllByRole("row").length - 2).toBe(20);
  });

  it("biết tổng: '1–3 trên 9 mẫu', 1 trang; Trang trước khóa ở trang đầu", () => {
    render(<Harness more={{ shown: 3, total: 9, hasMore: true, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByText("1–3 trên 9 mẫu")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang trước" }).disabled).toBe(true);
  });

  it("còn trang trên máy chủ mà chưa đủ dòng cho trang đang mở: tự gọi onMore một lần; không biết tổng thì ghi 'còn nữa'", () => {
    const more = vi.fn();
    render(<Harness rows={many(50)} more={{ shown: 50, hasMore: true, noun: "mẫu", onMore: more }} />);
    expect(screen.getByText("1–50 · còn nữa")).toBeTruthy();
    expect(more).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(more).toHaveBeenCalledTimes(1);
  });

  it("đang tải trang sau: khóa mọi nút phân trang", () => {
    render(<Harness more={{ shown: 3, hasMore: true, loading: true, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang sau" }).disabled).toBe(true);
  });

  it("hết thật (hasMore false): ghi '1–3 / 3 mẫu', Trang sau khóa", () => {
    render(<Harness more={{ shown: 3, hasMore: false, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByText("1–3 / 3 mẫu")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang sau" }).disabled).toBe(true);
  });
});

describe("DataTable: cuộn ảo", () => {
  it("1.200 dòng: chỉ dựng phần đang thấy; hai dòng đệm giữ chiều cao; chưa cuộn thì chưa gọi onNearEnd", () => {
    const many: Row[] = Array.from({ length: 1200 }, (_, i) => ({
      id: `r${String(i)}`,
      name: `Mẫu ${String(i)}`,
      price: i,
    }));
    const near = vi.fn();
    render(
      <DataTable<Row>
        caption="Dài"
        columns={COLS}
        rows={many}
        rowKey={(r) => r.id}
        virtual={{ rowHeight: 41, onNearEnd: near }}
      />,
    );
    const n = screen.getAllByRole("row").length;
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThan(100);
    expect(screen.getByText("Mẫu 0")).toBeTruthy();
    expect(screen.queryByText("Mẫu 1199")).toBeNull();
    expect(near).not.toHaveBeenCalled();
  });

  it("bảng ảo cuộn theo cửa sổ: khung không tự cuộn dọc (không có giới hạn 70vh)", () => {
    const many: Row[] = Array.from({ length: 300 }, (_, i) => ({
      id: `r${String(i)}`,
      name: `Mẫu ${String(i)}`,
      price: i,
    }));
    const { container } = render(
      <DataTable<Row> caption="Dài" columns={COLS} rows={many} rowKey={(r) => r.id} virtual={{ rowHeight: 41 }} />,
    );
    expect(container.querySelector(".ui-dt-scroll")?.classList.contains("ui-dt-scroll-win")).toBe(true);
  });

  it("bảng thường giữ khung cuộn riêng", () => {
    const two: Row[] = [
      { id: "a", name: "Mẫu A", price: 1 },
      { id: "b", name: "Mẫu B", price: 2 },
    ];
    const { container } = render(<DataTable<Row> caption="Ngắn" columns={COLS} rows={two} rowKey={(r) => r.id} />);
    expect(container.querySelector(".ui-dt-scroll")).not.toBeNull();
    expect(container.querySelector(".ui-dt-scroll-win")).toBeNull();
  });

  it("rowDrag: dòng có data-key, kéo được và nhận sự kiện thả", () => {
    const onDrop = vi.fn();
    const two: Row[] = [
      { id: "a", name: "Mẫu A", price: 1 },
      { id: "b", name: "Mẫu B", price: 2 },
    ];
    render(
      <DataTable<Row>
        caption="Kéo"
        columns={COLS}
        rows={two}
        rowKey={(r) => r.id}
        rowDrag={(r) => ({
          dataKey: r.id,
          draggable: true,
          onDragOver: (e) => {
            e.preventDefault();
          },
          onDrop,
        })}
      />,
    );
    const tr = screen.getByText("Mẫu B").closest("tr");
    expect(tr?.getAttribute("data-key")).toBe("b");
    expect(tr?.getAttribute("draggable")).toBe("true");
    if (tr === null) throw new Error("không có dòng");
    fireEvent.drop(tr);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });
});

describe("DataTable: onRowClick (Task 646)", () => {
  it("bấm dòng mở chi tiết; không bắt khi bấm ô chọn, nút ⋯, liên kết trong dòng", () => {
    const open = vi.fn();
    const linkCols: DataColumn<Row>[] = [
      ...COLS,
      { key: "go", header: "Mở", cell: (r) => <a href={`#${r.id}`}>Xem {r.id}</a> },
    ];
    render(
      <Harness columns={linkCols} onRowClick={open} rowActions={() => [{ label: "Sửa", onSelect: () => undefined }]} />,
    );
    const row = screen.getAllByRole("row")[2];
    if (row === undefined) throw new Error("thiếu dòng");
    expect(row.className).toContain("ui-dt-click");
    fireEvent.click(within(row).getByText("Áo sơ mi lụa"));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenLastCalledWith(ROWS[1]);
    fireEvent.click(within(row).getByRole("checkbox"));
    fireEvent.click(within(row).getByRole("button", { name: "Thao tác" }));
    fireEvent.click(within(row).getByRole("link"));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("bàn phím: dòng nhận Tab, Enter mở; Enter trên nút trong dòng không mở dòng", () => {
    const open = vi.fn();
    render(<Harness onRowClick={open} rowActions={() => [{ label: "Sửa", onSelect: () => undefined }]} />);
    const row = screen.getAllByRole("row")[1];
    if (row === undefined) throw new Error("thiếu dòng");
    expect(row.tabIndex).toBe(0);
    fireEvent.keyDown(row, { key: "Enter" });
    expect(open).toHaveBeenCalledWith(ROWS[0]);
    fireEvent.keyDown(within(row).getByRole("button", { name: "Thao tác" }), { key: "Enter" });
    fireEvent.keyDown(row, { key: "a" });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("không khai onRowClick: dòng không nhận Tab, không lớp bấm; đang tải lại thì không mở", () => {
    const open = vi.fn();
    const { rerender } = render(<Harness />);
    const first = screen.getAllByRole("row")[1];
    expect(first?.getAttribute("tabindex")).toBeNull();
    expect(first?.className ?? "").not.toContain("ui-dt-click");
    rerender(<Harness onRowClick={open} refreshing />);
    const row = screen.getAllByRole("row")[1];
    if (row === undefined) throw new Error("thiếu dòng");
    fireEvent.click(within(row).getByText("350000"));
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "Enter" });
    expect(open).not.toHaveBeenCalled();
  });

  it("đang bôi đen chữ trong dòng thì không mở", () => {
    const open = vi.fn();
    render(<Harness onRowClick={open} />);
    const row = screen.getAllByRole("row")[3];
    if (row === undefined) throw new Error("thiếu dòng");
    const spy = vi.spyOn(window, "getSelection").mockReturnValue({
      isCollapsed: false,
      toString: () => "Quần",
    } as unknown as Selection);
    fireEvent.click(row);
    spy.mockRestore();
    expect(open).not.toHaveBeenCalled();
  });
});

describe("DataTable: nhấn lâu để chọn nhiều trên điện thoại (D5, Task 646)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function press(el: Element, type = "touch") {
    fireEvent.pointerDown(el, { pointerType: type, clientX: 10, clientY: 10 });
  }

  it("giữ 500 ms một dòng: dòng được chọn, click sau đó không mở chi tiết", () => {
    vi.useFakeTimers();
    const open = vi.fn();
    render(<Harness initial={[]} onRowClick={open} />);
    const row = screen.getAllByRole("row")[2];
    if (row === undefined) throw new Error("thiếu dòng");
    press(row);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    expect(open).not.toHaveBeenCalled();
    expect(isChecked(within(row).getByRole("checkbox"))).toBe(true);
  });

  it("đang có dòng chọn: chạm một dòng là bật/tắt chọn, không mở chi tiết; chuột vẫn mở", () => {
    const open = vi.fn();
    render(<Harness initial={["a"]} onRowClick={open} />);
    const row = screen.getAllByRole("row")[2];
    if (row === undefined) throw new Error("thiếu dòng");
    press(row);
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    expect(isChecked(within(row).getByRole("checkbox"))).toBe(true);
    expect(open).not.toHaveBeenCalled();
    press(row);
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    expect(isChecked(within(row).getByRole("checkbox"))).toBe(false);
    press(row, "mouse");
    fireEvent.pointerUp(row, { pointerType: "mouse" });
    fireEvent.click(row);
    expect(open).toHaveBeenCalledWith(ROWS[1]);
  });

  it("chuột giữ lâu, nhả sớm, kéo ngón tay, đang tải lại: không chọn", () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness initial={[]} />);
    const row = () => {
      const r = screen.getAllByRole("row")[1];
      if (r === undefined) throw new Error("thiếu dòng");
      return r;
    };
    const checked = () => isChecked(within(row()).getByRole("checkbox"));
    press(row(), "mouse");
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(checked()).toBe(false);
    press(row());
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.pointerUp(row(), { pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(checked()).toBe(false);
    press(row());
    fireEvent.pointerMove(row(), { pointerType: "touch", clientX: 10, clientY: 40 });
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(checked()).toBe(false);
    rerender(<Harness initial={[]} refreshing />);
    press(row());
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(checked()).toBe(false);
  });

  it("bảng không có chọn nhiều: nhấn lâu không làm gì, click sau đó vẫn mở", () => {
    vi.useFakeTimers();
    const open = vi.fn();
    render(<DataTable<Row> caption="Mẫu" columns={COLS} rows={ROWS} rowKey={(r) => r.id} onRowClick={open} />);
    const row = screen.getAllByRole("row")[1];
    if (row === undefined) throw new Error("thiếu dòng");
    press(row);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.pointerUp(row, { pointerType: "touch" });
    fireEvent.click(row);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("thẻ trên điện thoại (ux-0312)", () => {
  it("mặc định: cột chữ đầu là tiêu đề thẻ, cột khác là dòng nhãn · giá trị; bảng có lớp ui-dt-cards", () => {
    render(<DataTable<Row> caption="Mẫu" columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
    const table = screen.getByRole("table", { name: "Mẫu" });
    expect(table.className).toContain("ui-dt-cards");
    const cells = within(table).getAllByRole("row")[1]?.querySelectorAll("td") ?? [];
    expect([...cells].map((c) => c.dataset.ph)).toEqual(["title", "row"]);
    expect(cells[1]?.dataset.label).toBe("Giá bán");
  });
  it("cột khai `phone` theo khai; không cột nào khác thành tiêu đề", () => {
    const cols: DataColumn<Row>[] = [
      { key: "price", header: "Giá bán", cell: (r) => String(r.price), kind: "money", phone: "value" },
      { key: "name", header: "Mẫu", cell: (r) => r.name, phone: "meta" },
      { key: "id", header: "Mã", cell: (r) => r.id, phone: "title" },
    ];
    render(<DataTable<Row> caption="Mẫu" columns={cols} rows={ROWS} rowKey={(r) => r.id} />);
    const cells = within(screen.getByRole("table")).getAllByRole("row")[1]?.querySelectorAll("td") ?? [];
    expect([...cells].map((c) => c.dataset.ph)).toEqual(["value", "meta", "title"]);
  });
  it("dòng tổng (footer) có vai trò thẻ: cột tiêu đề là tiêu đề, cột có tổng là dòng nhãn · giá trị, cột trống ẩn", () => {
    const cols: DataColumn<Row>[] = [
      { key: "name", header: "Mẫu", cell: (r) => r.name, footer: "Tổng" },
      { key: "id", header: "Mã", cell: (r) => r.id },
      { key: "price", header: "Giá bán", cell: (r) => String(r.price), kind: "money", footer: "300" },
    ];
    render(<DataTable<Row> caption="Mẫu" columns={cols} rows={ROWS} rowKey={(r) => r.id} />);
    const foot = screen.getByRole("table").querySelector("tfoot tr");
    const cells = [...(foot?.querySelectorAll("td") ?? [])];
    expect(cells.map((c) => c.dataset.ph)).toEqual(["title", "hide", "row"]);
    expect(cells.map((c) => c.dataset.label)).toEqual([undefined, "Mã", "Giá bán"]);
    expect(cells[2]?.textContent).toBe("300");
  });
  it("bảng ảo giữ dạng bảng (dòng cao cố định), không thành thẻ", () => {
    render(
      <DataTable<Row> caption="Mẫu" columns={COLS} rows={ROWS} rowKey={(r) => r.id} virtual={{ rowHeight: 48 }} />,
    );
    expect(screen.getByRole("table").className).not.toContain("ui-dt-cards");
  });
});

describe("cột grow (lượt 2 design-critic)", () => {
  it("cột khai grow có lớp ui-dt-grow ở tiêu đề và ô", () => {
    const cols: DataColumn<Row>[] = [
      { key: "name", header: "Mẫu", cell: (r) => r.name, grow: true, truncate: true },
      { key: "price", header: "Giá bán", cell: (r) => String(r.price), kind: "money" },
    ];
    render(<DataTable<Row> caption="Mẫu" columns={cols} rows={ROWS} rowKey={(r) => r.id} />);
    expect(screen.getByRole("columnheader", { name: "Mẫu" }).className).toContain("ui-dt-grow");
    const cell = within(screen.getByRole("table")).getAllByRole("row")[1]?.querySelector("td");
    expect(cell?.className).toContain("ui-dt-grow");
  });
});
