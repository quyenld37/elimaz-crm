// @vitest-environment jsdom
// Khung làm việc bên phải (ux-1212 a-xac-nhan, b-gui-hang, c-dong-goi; yêu cầu 2026-12-12 ca 4, 7, 8, 17): ghim cạnh
// danh sách, ‹ › và "n/N trong <tab>", tự mở mục kế khi xong, khóa nút chính tới khi mục mới tải xong.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkActions, WorkPanel, WorkSplit, usePickQueue, useWorkQueue, type WorkQueue } from "./WorkPanel";
import { isChecked } from "./selectTestkit";

afterEach(cleanup);

describe("usePickQueue (Task 693: một chỗ bấm)", () => {
  const setup = () =>
    renderHook(() => {
      const work = useWorkQueue(["a", "b", "c"]);
      return { work, pick: usePickQueue(work) };
    });

  it("ca 7: mở một dòng → tích đúng dòng đó, khung mở, không có thanh chọn nhiều", () => {
    const { result } = setup();
    act(() => {
      result.current.pick.open("b");
    });
    expect(result.current.work.current).toBe("b");
    expect([...result.current.pick.selected]).toEqual(["b"]);
    expect(result.current.pick.many).toBe(0);
  });

  it("ca 8: tích thêm dòng thứ hai → khung đóng, thanh đếm 2; chọn tất → đếm đủ", () => {
    const { result } = setup();
    act(() => {
      result.current.pick.open("a");
    });
    act(() => {
      result.current.pick.change(new Set([...result.current.pick.selected, "c"]));
    });
    expect(result.current.work.current).toBeNull();
    expect(result.current.pick.many).toBe(2);
    act(() => {
      result.current.pick.change(new Set(["a", "b", "c"]));
    });
    expect(result.current.pick.many).toBe(3);
  });

  it("ca 9: bỏ tích còn 1 → mở lại khung cho đơn đó; bỏ hết → đóng tất cả", () => {
    const { result } = setup();
    act(() => {
      result.current.pick.change(new Set(["a", "c"]));
    });
    act(() => {
      result.current.pick.change((cur) => new Set([...cur].filter((x) => x !== "a")));
    });
    expect(result.current.work.current).toBe("c");
    expect(result.current.pick.many).toBe(0);
    expect([...result.current.pick.selected]).toEqual(["c"]);
    act(() => {
      result.current.pick.change(new Set());
    });
    expect(result.current.work.current).toBeNull();
    expect(result.current.pick.selected.size).toBe(0);
  });

  it("ca 7: đang chọn nhiều mà bấm mở một dòng → bỏ chọn nhiều, chỉ làm đơn đó", () => {
    const { result } = setup();
    act(() => {
      result.current.pick.change(new Set(["a", "b"]));
    });
    act(() => {
      result.current.pick.open("c");
    });
    expect(result.current.pick.many).toBe(0);
    expect(result.current.work.current).toBe("c");
    act(() => {
      result.current.pick.change(new Set(["a", "b"]));
    });
    act(() => {
      result.current.pick.clear();
    });
    expect(result.current.pick.many).toBe(0);
    expect(result.current.work.current).toBeNull();
  });
});

describe("useWorkQueue", () => {
  it("mở một mục: vị trí n/N đúng; ‹ › đi lùi, đi tới; hết đầu/cuối thì không đi", () => {
    const { result } = renderHook(() => useWorkQueue(["a", "b", "c"]));
    expect(result.current.current).toBeNull();
    act(() => {
      result.current.open("b");
    });
    expect(result.current.current).toBe("b");
    expect(result.current.index).toBe(1);
    expect(result.current.total).toBe(3);
    act(() => {
      result.current.next();
    });
    expect(result.current.current).toBe("c");
    expect(result.current.hasNext).toBe(false);
    act(() => {
      result.current.next();
    });
    expect(result.current.current).toBe("c");
    act(() => {
      result.current.prev();
    });
    act(() => {
      result.current.prev();
    });
    expect(result.current.current).toBe("a");
    expect(result.current.hasPrev).toBe(false);
    act(() => {
      result.current.close();
    });
    expect(result.current.current).toBeNull();
  });

  it("ca 7: xong bước chính, ô 'mở đơn kế tiếp' tích → sang mục kế; bỏ tích → ở lại mục vừa làm", () => {
    const { result } = renderHook(() => useWorkQueue(["a", "b", "c"]));
    expect(result.current.autoNext).toBe(true);
    act(() => {
      result.current.open("a");
    });
    act(() => {
      result.current.done();
    });
    expect(result.current.current).toBe("b");
    act(() => {
      result.current.setAutoNext(false);
    });
    act(() => {
      result.current.done();
    });
    expect(result.current.current).toBe("b");
  });

  it("mục đang mở rời danh sách (đã xong, hết thuộc tab): vẫn mở; › mở mục đã thế chỗ nó", () => {
    let ids = ["a", "b", "c"];
    const { result, rerender } = renderHook(() => useWorkQueue(ids));
    act(() => {
      result.current.open("b");
    });
    expect(result.current.nextId).toBe("c");
    ids = ["a", "c"];
    rerender();
    expect(result.current.current).toBe("b");
    expect(result.current.index).toBe(-1);
    expect(result.current.nextId).toBe("c");
    act(() => {
      result.current.next();
    });
    expect(result.current.current).toBe("c");
  });
});

function Panel(p: { ready?: boolean; onMain?: () => void; ids?: string[] }) {
  const q = useWorkQueue(p.ids ?? ["a", "b", "c"]);
  return (
    <WorkSplit
      open={q.current !== null}
      panel={
        q.current !== null && (
          <WorkPanel title={`Đơn ${q.current}`} queue={q} where="Xác nhận">
            <p>Thân {q.current}</p>
            <WorkActions locked={p.ready === false}>
              <button type="button" onClick={p.onMain}>
                Xác nhận đơn
              </button>
            </WorkActions>
          </WorkPanel>
        )
      }
    >
      <button
        type="button"
        onClick={() => {
          q.open("b");
        }}
      >
        Mở b
      </button>
    </WorkSplit>
  );
}

describe("WorkPanel", () => {
  it("ca 4: khung ghim cạnh danh sách (không phải hộp phủ), có tên; ‹ › và 'n/N trong <tab>'; ‹ Danh sách đóng khung", () => {
    const { container } = render(<Panel />);
    expect(container.querySelector(".ui-work-split")?.classList.contains("is-open")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Mở b" }));
    const aside = screen.getByRole("complementary", { name: "Đơn b" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(container.querySelector(".ui-work-split")?.classList.contains("is-open")).toBe(true);
    expect(aside.textContent).toContain("2/3 trong Xác nhận");
    fireEvent.click(screen.getByRole("button", { name: "Đơn kế tiếp" }));
    expect(screen.getByRole("complementary", { name: "Đơn c" }).textContent).toContain("3/3 trong Xác nhận");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Đơn kế tiếp" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Đơn trước" }));
    expect(screen.getByText("Thân b")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "‹ Danh sách" }));
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("× và Esc đóng khung; Esc khi hộp thoại đang mở thì không đóng", () => {
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Mở b" }));
    fireEvent.click(screen.getByRole("button", { name: "Đóng khung" }));
    expect(screen.queryByRole("complementary")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mở b" }));
    const dlg = document.createElement("dialog");
    dlg.setAttribute("open", "");
    document.body.append(dlg);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("complementary", { name: "Đơn b" })).toBeTruthy();
    dlg.remove();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("sang mục kế bằng ›: con trỏ bàn phím về tiêu đề khung (không rơi ra trang)", () => {
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Mở b" }));
    fireEvent.click(screen.getByRole("button", { name: "Đơn kế tiếp" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Đơn c" }));
  });

  it("mục đã rời danh sách: đầu khung ghi 'Đã rời <tab>'", () => {
    const f = () => undefined;
    const q: WorkQueue = {
      current: "x",
      index: -1,
      total: 3,
      hasPrev: true,
      hasNext: true,
      nextId: "y",
      open: f,
      close: f,
      prev: f,
      next: f,
      autoNext: true,
      setAutoNext: f,
      done: f,
    };
    render(
      <WorkPanel title="Đơn x" queue={q} where="Xác nhận">
        <p>Thân</p>
      </WorkPanel>,
    );
    expect(screen.getByRole("complementary", { name: "Đơn x" }).textContent).toContain("Đã rời Xác nhận");
  });

  it("ca 7: ô 'Xong thì mở đơn kế tiếp' mặc định tích, bỏ tích được", () => {
    render(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Mở b" }));
    const box = screen.getByRole("checkbox", { name: "Xong thì mở đơn kế tiếp" });
    expect(isChecked(box)).toBe(true);
    fireEvent.click(box);
    expect(isChecked(box)).toBe(false);
  });

  it("ca 8, 17: hàng nút chính khóa tới khi mục mới tải xong; hàng nút dính đáy khung (lớp ui-work-acts)", () => {
    const main = vi.fn();
    const { rerender } = render(<Panel ready={false} onMain={main} />);
    fireEvent.click(screen.getByRole("button", { name: "Mở b" }));
    const btn = screen.getByRole("button", { name: "Xác nhận đơn" });
    expect(btn.closest(".ui-work-acts")).not.toBeNull();
    expect(btn.matches(":disabled")).toBe(true);
    rerender(<Panel ready onMain={main} />);
    expect(btn.matches(":disabled")).toBe(false);
    fireEvent.click(btn);
    expect(main).toHaveBeenCalledTimes(1);
  });
});
