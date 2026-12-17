// @vitest-environment jsdom
// Pager, BulkBar, PageHeader, Tabs, FilterBar, SaveBar, Steps (Task 569, mockup bộ component mục 4 và 8).
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BulkBar } from "./BulkBar";
import { FilterBar } from "./FilterBar";
import { PageHeader } from "./PageHeader";
import { Pager, pageWindow } from "./Pager";
import { ActionBar, SaveBar } from "./SaveBar";
import { RemovableChip } from "./Display";
import { Steps } from "./Steps";
import { Tabs } from "./Tabs";
import { changeValue } from "./selectTestkit";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("pageWindow", () => {
  it("ít trang thì hiện hết; nhiều trang thì rút gọn bằng …", () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(1, 24)).toEqual([1, 2, 3, "…", 24]);
    expect(pageWindow(12, 24)).toEqual([1, "…", 11, 12, 13, "…", 24]);
    expect(pageWindow(24, 24)).toEqual([1, "…", 22, 23, 24]);
    expect(pageWindow(4, 8)).toEqual([1, 2, 3, 4, 5, "…", 8]);
  });
});

describe("Pager", () => {
  it("trang hiện tại có aria-current; bấm số, ‹ ›; hai đầu thì ‹ hoặc › khóa", () => {
    const onPage = vi.fn();
    render(<Pager page={1} pageCount={24} onPage={onPage} />);
    expect(screen.getByRole("button", { name: "Trang 1" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Trang trước" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Trang 3" }));
    expect(onPage).toHaveBeenLastCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(onPage).toHaveBeenLastCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: "Trang 24" }));
    expect(onPage).toHaveBeenLastCalledWith(24);
  });
  it("đổi số dòng mỗi trang; chỉ một trang và không có cỡ trang thì không vẽ gì", () => {
    const onSize = vi.fn();
    const { container, rerender } = render(
      <Pager
        page={1}
        pageCount={3}
        onPage={() => undefined}
        pageSize={50}
        pageSizes={[20, 50, 100]}
        onPageSize={onSize}
      />,
    );
    changeValue(screen.getByLabelText("Số dòng mỗi trang"), "100");
    expect(onSize).toHaveBeenCalledWith(100);
    rerender(<Pager page={1} pageCount={1} onPage={() => undefined} />);
    expect(container.firstChild).toBeNull();
  });
  it("khóa khi `disabled` (đang tải lại)", () => {
    render(<Pager page={2} pageCount={5} onPage={() => undefined} disabled />);
    for (const b of screen.getAllByRole<HTMLButtonElement>("button")) expect(b.disabled).toBe(true);
  });
});

describe("BulkBar", () => {
  it('điện thoại (sửa 12/12): nút chính thứ 3 trở đi và việc ít dùng nằm trong menu "Thêm việc"', () => {
    vi.useRealTimers();
    const run = vi.fn();
    render(
      <BulkBar
        count={5}
        noun="đơn"
        actions={[
          { label: "Gửi SPX", onClick: vi.fn() },
          { label: "In nhãn", onClick: vi.fn() },
          { label: "Đã đóng gói", count: 2, onClick: run },
          { label: "In phiếu nhặt", more: true, onClick: vi.fn() },
        ]}
        onClear={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Thêm việc cho 5 đơn" }));
    expect(screen.getByRole("menuitem", { name: "In phiếu nhặt" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Đã đóng gói 2/5" }));
    expect(run).toHaveBeenCalled();
  });
  it("không chọn gì thì không hiện; có chọn thì nói số lượng, chạy thao tác, bỏ chọn", () => {
    const run = vi.fn();
    const clear = vi.fn();
    const { rerender } = render(<BulkBar count={0} noun="mẫu" actions={[]} onClear={clear} />);
    expect(screen.queryByRole("region")).toBeNull();
    rerender(<BulkBar count={2} noun="mẫu" actions={[{ label: "Ngừng bán", onClick: run }]} onClear={clear} />);
    expect(screen.getByRole("region", { name: "Thao tác hàng loạt" })).toBeTruthy();
    expect(screen.getByText("2 mẫu đã chọn")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ngừng bán" }));
    expect(run).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ chọn" }));
    expect(clear).toHaveBeenCalled();
  });
  it("ca 1 (ux-1212): chỉ hiện nút làm được; nút có số mục làm được ghi k/n; không còn chữ xám dưới nút", () => {
    const { container } = render(
      <BulkBar
        count={4}
        noun="đơn"
        actions={[
          { label: "Xác nhận", count: 2, onClick: () => undefined },
          { label: "Giao cho…", onClick: () => undefined },
          { label: "In nhãn", count: 0, onClick: () => undefined },
          { label: "Đã đóng gói", count: 4, onClick: () => undefined },
        ]}
        onClear={() => undefined}
      />,
    );
    const bar = screen.getByRole("region", { name: "Thao tác hàng loạt" });
    expect(within(bar).getByRole("button", { name: "Xác nhận 2/4" })).toBeTruthy();
    expect(within(bar).getByRole("button", { name: "Giao cho…" })).toBeTruthy();
    // 0 mục làm được: không hiện; làm được cả nhóm: không ghi 4/4.
    expect(within(bar).queryByRole("button", { name: /In nhãn/ })).toBeNull();
    expect(within(bar).getByRole("button", { name: "Đã đóng gói" })).toBeTruthy();
    expect(container.querySelector(".ui-btn-why")).toBeNull();
  });
  it("ca 9: nút ít dùng (more) nằm trong ⋯; không có nút more thì không có ⋯", () => {
    const pick = vi.fn();
    const { rerender } = render(
      <BulkBar
        count={5}
        noun="đơn"
        actions={[
          { label: "In nhãn", count: 3, onClick: () => undefined },
          { label: "In phiếu nhặt", count: 3, more: true, onClick: pick },
        ]}
        onClear={() => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: /^In phiếu nhặt/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác khác cho 5 đơn" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "In phiếu nhặt 3/5" }));
    expect(pick).toHaveBeenCalled();
    rerender(
      <BulkBar
        count={5}
        noun="đơn"
        actions={[{ label: "In nhãn", count: 3, onClick: () => undefined }]}
        onClear={() => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: "Thao tác khác cho 5 đơn" })).toBeNull();
  });
  it("ca 17: điện thoại hai dòng (dòng 1 số đã chọn + Bỏ chọn, dòng 2 nút); có khoảng đệm để thanh không che dòng cuối", () => {
    const { container } = render(
      <BulkBar
        count={2}
        noun="vận đơn"
        actions={[{ label: "In nhãn", onClick: () => undefined }]}
        onClear={() => undefined}
      />,
    );
    const top = container.querySelector(".ui-bulk-top");
    expect(top?.textContent).toContain("2 vận đơn đã chọn");
    expect(within(top as HTMLElement).getByRole("button", { name: "Bỏ chọn" })).toBeTruthy();
    expect(container.querySelector(".ui-bulk-acts")?.textContent).toContain("In nhãn");
    expect(container.querySelector(".ui-bulk-pad")?.getAttribute("aria-hidden")).toBe("true");
  });
  it("đang chạy: khóa mọi nút kể cả Bỏ chọn và ⋯", () => {
    render(
      <BulkBar
        count={3}
        noun="đơn"
        busy
        actions={[
          { label: "Xác nhận", onClick: () => undefined },
          { label: "In phiếu nhặt", more: true, onClick: () => undefined },
        ]}
        onClear={() => undefined}
      />,
    );
    for (const b of screen.getAllByRole<HTMLButtonElement>("button")) expect(b.disabled).toBe(true);
  });
});

describe("PageHeader", () => {
  it("tiêu đề h1, đường dẫn (mục cuối không là liên kết), chỗ nút bên phải", () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Nhà cung cấp"
          crumbs={[{ label: "Kho", to: "/kho" }, { label: "Nhà cung cấp" }]}
          actions={<button type="button">Thêm nhà cung cấp</button>}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Nhà cung cấp" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kho" }).getAttribute("href")).toBe("/kho");
    const last = screen.getByText("Nhà cung cấp", { selector: "[aria-current]" });
    expect(last.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("button", { name: "Thêm nhà cung cấp" })).toBeTruthy();
  });

  it("ux-0312: có ô #top-crumb của khung thì đường dẫn lên thanh trên, không nằm trong trang; chip và dòng mô tả", () => {
    const slot = document.createElement("div");
    slot.id = "top-crumb";
    document.body.append(slot);
    try {
      render(
        <MemoryRouter>
          <PageHeader
            title="DH24120317"
            crumbs={[{ label: "Đơn hàng", to: "/don" }, { label: "DH24120317" }]}
            status={<span className="ui-chip ui-chip-danger">Chờ duyệt giảm giá</span>}
            meta="Tạo 14:05 · 03/12 bởi Lan"
          />
        </MemoryRouter>,
      );
      const crumbs = screen.getByRole("navigation", { name: "Đường dẫn" });
      expect(slot.contains(crumbs)).toBe(true);
      expect(screen.getByRole("banner").contains(crumbs)).toBe(false);
      expect(screen.getByText("Chờ duyệt giảm giá").closest(".ui-ph-title")).not.toBeNull();
      expect(screen.getByText("Tạo 14:05 · 03/12 bởi Lan").className).toContain("ui-ph-meta");
    } finally {
      cleanup();
      slot.remove();
    }
  });
});

describe("Tabs", () => {
  const tabs = [
    { key: "use", label: "Đang dùng", count: 24 },
    { key: "off", label: "Đã ngừng", count: 3 },
    { key: "x", label: "Khóa", disabled: true },
  ];
  it("thẻ đang chọn có aria-selected, kèm số đếm; bấm đổi", () => {
    const onChange = vi.fn();
    render(<Tabs label="Trạng thái" tabs={tabs} value="use" onChange={onChange} />);
    expect(screen.getByRole("tab", { name: /Đang dùng/u }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: /Đã ngừng/u }).getAttribute("aria-selected")).toBe("false");
    expect(screen.getByText("24")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Đã ngừng/u }));
    expect(onChange).toHaveBeenCalledWith("off");
  });
  it("phím ← → Home End chuyển thẻ (bỏ qua thẻ khóa); chỉ thẻ đang chọn nằm trong thứ tự Tab", () => {
    const onChange = vi.fn();
    render(<Tabs label="Trạng thái" tabs={tabs} value="use" onChange={onChange} />);
    const first = screen.getByRole("tab", { name: /Đang dùng/u });
    expect(first.tabIndex).toBe(0);
    expect(screen.getByRole("tab", { name: /Đã ngừng/u }).tabIndex).toBe(-1);
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("off");
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("off"); // vòng về thẻ dùng được cuối
    fireEvent.keyDown(first, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("off");
    fireEvent.keyDown(screen.getByRole("tab", { name: /Đã ngừng/u }), { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("use");
  });
});

describe("FilterBar", () => {
  it("khe extra (ô chọn kỳ) nằm cùng hàng với ô tìm và nút Lọc", () => {
    render(
      <FilterBar
        search={{ label: "Tìm đơn", onSearch: () => undefined }}
        onToggleFilters={() => undefined}
        extra={<button type="button">7 ngày qua</button>}
      />,
    );
    const btn = screen.getByRole("button", { name: "7 ngày qua" });
    const row = btn.closest(".ui-fb-row");
    expect(row).not.toBeNull();
    expect(btn.closest(".ui-fb-extra")).not.toBeNull();
    expect(row?.contains(screen.getByRole("button", { name: "Bộ lọc" }))).toBe(true);
    expect(row?.contains(screen.getByRole("searchbox", { name: "Tìm đơn" }))).toBe(true);
  });
  it("ô tìm gọi onSearch sau khi ngừng gõ; nút Lọc kèm số bộ lọc, báo mở/đóng", () => {
    const onSearch = vi.fn();
    const toggle = vi.fn();
    render(
      <FilterBar
        search={{ label: "Tìm nhà cung cấp", placeholder: "Tên, mã, SĐT", onSearch }}
        filterCount={1}
        filtersOpen={false}
        onToggleFilters={toggle}
      />,
    );
    changeValue(screen.getByRole("searchbox", { name: "Tìm nhà cung cấp" }), "hoàng");
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onSearch).toHaveBeenCalledWith("hoàng");
    const btn = screen.getByRole("button", { name: "Bộ lọc · 1" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(toggle).toHaveBeenCalled();
  });
  it("mỗi bộ lọc đang áp là một thẻ có × bỏ riêng; có từ hai thẻ thì có 'Bỏ mọi bộ lọc'", () => {
    const remove = vi.fn();
    const clear = vi.fn();
    const { rerender } = render(
      <FilterBar
        search={{ label: "Tìm", onSearch: () => undefined }}
        chips={[{ key: "debt", label: "Có công nợ" }]}
        onRemoveChip={remove}
        onClearAll={clear}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc Có công nợ" }));
    expect(remove).toHaveBeenCalledWith("debt");
    expect(screen.queryByRole("button", { name: "Bỏ mọi bộ lọc" })).toBeNull();
    rerender(
      <FilterBar
        search={{ label: "Tìm", onSearch: () => undefined }}
        chips={[
          { key: "debt", label: "Có công nợ" },
          { key: "st", label: "Đang dùng" },
        ]}
        onRemoveChip={remove}
        onClearAll={clear}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bỏ mọi bộ lọc" }));
    expect(clear).toHaveBeenCalled();
  });
  it("khung lọc (panel) chỉ hiện khi mở", () => {
    const { rerender } = render(
      <FilterBar
        search={{ label: "Tìm", onSearch: () => undefined }}
        filtersOpen={false}
        onToggleFilters={() => undefined}
        panel={<p>Khung lọc</p>}
      />,
    );
    expect(screen.queryByText("Khung lọc")).toBeNull();
    rerender(
      <FilterBar
        search={{ label: "Tìm", onSearch: () => undefined }}
        filtersOpen
        onToggleFilters={() => undefined}
        panel={<p>Khung lọc</p>}
      />,
    );
    expect(screen.getByText("Khung lọc")).toBeTruthy();
  });
});

describe("SaveBar", () => {
  it("có thay đổi: nói số thay đổi, có Bỏ thay đổi và Lưu", () => {
    const save = vi.fn();
    const discard = vi.fn();
    render(<SaveBar dirty dirtyCount={3} onSave={save} onDiscard={discard} />);
    expect(screen.getByText("3 thay đổi chưa lưu")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    fireEvent.click(screen.getByRole("button", { name: "Bỏ thay đổi" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(discard).toHaveBeenCalledTimes(1);
  });
  it("chưa có thay đổi: nút Lưu khóa, báo 'Đã lưu lúc 14:32', không có Bỏ thay đổi", () => {
    render(
      <SaveBar
        dirty={false}
        savedAt={new Date(2026, 10, 29, 14, 32)}
        onSave={() => undefined}
        onDiscard={() => undefined}
      />,
    );
    expect(screen.getByText("Đã lưu lúc 14:32")).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Lưu" }).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Bỏ thay đổi" })).toBeNull();
  });
  it("đang lưu: nút quay, khóa cả Bỏ thay đổi, nhãn lưu đổi", () => {
    render(
      <SaveBar
        dirty
        saving
        saveLabel="Thêm mẫu"
        savingLabel="Đang thêm…"
        onSave={() => undefined}
        onDiscard={() => undefined}
      />,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Thêm mẫu/u }).disabled).toBe(true);
    expect(screen.getAllByText("Đang thêm…").length).toBeGreaterThan(0);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Bỏ thay đổi" }).disabled).toBe(true);
  });
  it("Ctrl+S và ⌘S lưu một lần, chặn hộp Lưu trang của trình duyệt; không chạy khi không có thay đổi hay đang lưu", () => {
    const save = vi.fn();
    const { rerender } = render(<SaveBar dirty onSave={save} />);
    const press = (init: KeyboardEventInit) =>
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", cancelable: true, ...init }));
    expect(press({ ctrlKey: true })).toBe(false);
    expect(press({ metaKey: true })).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
    expect(press({})).toBe(true); // không giữ Ctrl: là chữ s thường
    expect(save).toHaveBeenCalledTimes(2);
    rerender(<SaveBar dirty saving onSave={save} />);
    press({ ctrlKey: true });
    rerender(<SaveBar dirty={false} onSave={save} />);
    expect(press({ ctrlKey: true })).toBe(false); // vẫn chặn hộp của trình duyệt
    expect(save).toHaveBeenCalledTimes(2);
  });
  it("gỡ khỏi trang thì thôi nghe phím; lý do khóa Lưu hiện cạnh nút", () => {
    const save = vi.fn();
    const { unmount } = render(<SaveBar dirty blockedReason="2 ô cần sửa" onSave={save} />);
    expect(screen.getByText("2 ô cần sửa")).toBeTruthy();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true }));
    expect(save).not.toHaveBeenCalled(); // đang bị khóa lý do
    unmount();
    expect(document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true }))).toBe(
      true,
    );
  });
});

describe("Steps", () => {
  it("bước xong có ✓, bước hiện tại aria-current=step, bước sau chỉ có số; trình đọc nghe trạng thái", () => {
    render(<Steps label="Tiến trình đơn" steps={["Tạo đơn", "Xác nhận", "Gửi hãng", "Giao xong"]} current={1} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]?.querySelector("svg")).not.toBeNull();
    expect(items[0]?.textContent).toContain("đã xong");
    expect(items[1]?.getAttribute("aria-current")).toBe("step");
    expect(items[1]?.textContent).toContain("2");
    expect(items[2]?.getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("list", { name: "Tiến trình đơn" })).toBeTruthy();
  });
  it("current ngoài khoảng: -1 là chưa bắt đầu, bằng số bước là xong hết", () => {
    const { rerender } = render(<Steps label="x" steps={["A", "B"]} current={-1} />);
    expect(
      screen
        .getAllByRole("listitem")
        .every((li) => li.getAttribute("aria-current") === null && li.querySelector("svg") === null),
    ).toBe(true);
    rerender(<Steps label="x" steps={["A", "B"]} current={2} />);
    expect(screen.getAllByRole("listitem").every((li) => li.querySelector("svg") !== null)).toBe(true);
  });
});

describe("SaveBar nhiều nút, ActionBar, RemovableChip (Task 603)", () => {
  it("extra nằm cạnh Lưu và vẫn bấm được; ActionBar đặt ghi chú và nút", () => {
    const preview = vi.fn();
    render(<SaveBar dirty onSave={() => undefined} extra={<button onClick={preview}>Xem trước giá</button>} />);
    fireEvent.click(screen.getByRole("button", { name: "Xem trước giá" }));
    expect(preview).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Lưu" })).toBeTruthy();
  });
  it("ActionBar: ghi chú và các nút", () => {
    render(
      <ActionBar note="Chọn hồ sơ giữ lại">
        <button>Không gộp</button>
      </ActionBar>,
    );
    expect(screen.getByText("Chọn hồ sơ giữ lại")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Thao tác" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Không gộp" })).toBeTruthy();
  });
  it("RemovableChip: bấm × gọi onRemove với tên đọc được; khóa thì không bấm được", () => {
    const rm = vi.fn();
    const { rerender } = render(
      <RemovableChip removeLabel="Bỏ nhãn VIP" onRemove={rm}>
        VIP
      </RemovableChip>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bỏ nhãn VIP" }));
    expect(rm).toHaveBeenCalledTimes(1);
    rerender(
      <RemovableChip removeLabel="Bỏ nhãn VIP" onRemove={rm} disabled>
        VIP
      </RemovableChip>,
    );
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Bỏ nhãn VIP" }).disabled).toBe(true);
  });
});
