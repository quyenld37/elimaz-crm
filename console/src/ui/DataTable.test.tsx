// @vitest-environment jsdom
// Bảng dữ liệu (Task 569, mockup bộ component mục 4): sắp xếp, chọn nhiều, ⋯ mỗi dòng, tải thêm, đủ trạng thái.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable, type DataColumn, type DataTableProps } from "./DataTable";

afterEach(cleanup);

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
  it("rowClass nhận is-open / is-err / is-muted (luật nền nằm ở ui.css)", () => {
    render(
      <Harness
        initial={[]}
        rowClass={(r) => (r.id === "a" ? "is-open" : r.id === "b" ? "is-err" : r.id === "c" ? "is-muted" : undefined)}
      />,
    );
    const rows = screen.getAllByRole("row");
    expect(rows[1]?.className).toBe("is-open");
    expect(rows[2]?.className).toBe("is-err");
    expect(rows[3]?.className).toBe("is-muted");
  });

  it("rowClass thêm lớp cho đúng dòng, giữ lớp chọn", () => {
    render(<Harness initial={["a"]} rowClass={(r) => (r.id === "a" || r.id === "b" ? "ui-dt-flash" : undefined)} />);
    const rows = screen.getAllByRole("row");
    expect(rows[1]?.className).toContain("ui-dt-flash");
    expect(rows[1]?.className).toContain("ui-dt-sel");
    expect(rows[2]?.className).toBe("ui-dt-flash");
    expect(rows[3]?.className).toBe("");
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
    expect(screen.getByText(/Đầm suông/u, { selector: "td" }).closest("td")?.className).toContain("ui-dt-trunc");
    expect(
      screen
        .getByText(/Đầm suông/u, { selector: "td" })
        .closest("td")
        ?.getAttribute("title"),
    ).toContain("Đầm suông");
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
    const all = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Chọn tất cả" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn Áo sơ mi lụa" }));
    expect(all().indeterminate).toBe(true);
    expect(all().checked).toBe(false);
    fireEvent.click(all());
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").every((c) => c.checked)).toBe(true);
    expect(all().indeterminate).toBe(false);
    fireEvent.click(all());
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").every((c) => !c.checked)).toBe(true);
  });

  it("dòng đã chọn tô nền; mục đã chọn không còn trong trang không làm ô đầu bảng sai", () => {
    render(<Harness initial={["a", "zz"]} />);
    expect(screen.getByRole("checkbox", { name: /Chọn Đầm suông/u }).closest("tr")?.className).toContain("ui-dt-sel");
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Chọn tất cả" }).indeterminate).toBe(true);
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
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Tải thêm/u }).disabled).toBe(true);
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

describe("DataTable: tải thêm", () => {
  it("hiện 'Đang xem 3 / 9 mẫu' và nút 'Tải thêm 6' theo bước; bấm gọi onMore", () => {
    const more = vi.fn();
    render(<Harness more={{ shown: 3, total: 9, hasMore: true, step: 50, noun: "mẫu", onMore: more }} />);
    expect(screen.getByText("Đang xem 3 / 9 mẫu")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tải thêm 6" }));
    expect(more).toHaveBeenCalled();
  });

  it("không biết tổng: còn trang tiếp thì không nói 'hết'; hết thật mới ẩn nút", () => {
    const { rerender } = render(<Harness more={{ shown: 3, hasMore: true, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByText("Đang xem 3 mẫu, còn nữa")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tải thêm" })).toBeTruthy();
    rerender(<Harness more={{ shown: 3, hasMore: false, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByText("Đã xem hết 3 mẫu")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Tải thêm/u })).toBeNull();
  });

  it("đang tải thêm: nút quay, không bấm lại được", () => {
    render(<Harness more={{ shown: 3, hasMore: true, loading: true, noun: "mẫu", onMore: () => undefined }} />);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Tải thêm/u }).disabled).toBe(true);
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
