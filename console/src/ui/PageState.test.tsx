// @vitest-environment jsdom
// Trạng thái cả trang (Task 562): khung xương chỉ hiện sau 0,3 giây; trống có nút; lỗi có Thử lại và mã lỗi; 403, 404,
// mất mạng; PageState nối truy vấn; reduced-motion tắt chuyển động ở CSS.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "../app/errors";
import { Spinner } from "./Button";
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingState,
  NotFoundState,
  OfflineBanner,
  PageState,
  SKELETON_DELAY_MS,
  type PageQuery,
} from "./PageState";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LoadingState", () => {
  it("dưới 0,3 giây không hiện gì (tránh nháy)", () => {
    render(<LoadingState active label="Đang tải tồn kho" />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS - 1);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("đủ 0,3 giây thì hiện khung xương có nhãn cho trình đọc màn hình", () => {
    render(<LoadingState active label="Đang tải tồn kho" />);
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS);
    });
    const s = screen.getByRole("status");
    expect(s.getAttribute("aria-busy")).toBe("true");
    expect(s.textContent).toContain("Đang tải tồn kho");
  });

  it("xong trước 0,3 giây thì không hiện; hiện rồi xong thì biến mất", () => {
    const { rerender } = render(<LoadingState active label="x" />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    rerender(<LoadingState active={false} label="x" />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<LoadingState active label="x" />);
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS);
    });
    expect(screen.getByRole("status")).toBeTruthy();
    rerender(<LoadingState active={false} label="x" />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it.each([
    ["table", 3, 4, ".ui-sk", 12],
    ["cards", 2, 4, ".ui-sk-card", 2],
    ["lines", 5, 4, ".ui-sk", 5],
  ] as const)("kiểu %s vẽ đúng số khối", (kind, rows, cols, selector, blocks) => {
    const { container } = render(<LoadingState active kind={kind} rows={rows} cols={cols} label="x" delayMs={0} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(container.querySelectorAll(selector).length).toBe(blocks);
  });

  it("reduced-motion tắt chuyển động của khung xương và vòng quay (lớp motion-reduce:animate-none, Task 704)", () => {
    const { container } = render(<LoadingState active kind="lines" rows={1} label="x" delayMs={0} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(container.querySelector(".ui-sk")?.className).toContain("motion-reduce:animate-none");
    const spin = render(<Spinner />).container.querySelector(".ui-spin");
    expect(spin?.getAttribute("class")).toContain("motion-reduce:animate-none");
  });
});

describe("EmptyState", () => {
  it("có câu và nút việc chính; bấm gọi onClick; nút phụ là nút thứ hai", () => {
    const onClick = vi.fn();
    const onImport = vi.fn();
    render(
      <EmptyState
        title="Chưa có nhà cung cấp"
        text="Thêm nhà cung cấp để ghi phiếu nhập."
        action={{ label: "+ Thêm nhà cung cấp", onClick }}
        secondary={{ label: "Nhập Excel", onClick: onImport }}
      />,
    );
    expect(screen.getByRole("heading", { name: "Chưa có nhà cung cấp" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Thêm nhà cung cấp" }));
    fireEvent.click(screen.getByRole("button", { name: "Nhập Excel" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onImport).toHaveBeenCalledTimes(1);
  });
  it("action có `to` là liên kết; không action thì không có nút", () => {
    const { rerender } = render(
      <MemoryRouter>
        <EmptyState title="Trống" action={{ label: "Đi", to: "/kenh" }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Đi" }).getAttribute("href")).toBe("/kenh");
    rerender(
      <MemoryRouter>
        <EmptyState title="Trống" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("ErrorState", () => {
  it("có message sẵn (Task 601): hiện câu đó, không cần lỗi, Thử lại gọi onRetry", () => {
    const onRetry = vi.fn();
    render(<ErrorState message="Báo cáo nặng, thử lại sau." title="Không tải được báo cáo." onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("Báo cáo nặng, thử lại sau.");
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("câu tiếng Việt từ mã lỗi, mã yêu cầu để gửi kỹ thuật, Thử lại gọi lại", () => {
    const onRetry = vi.fn();
    const err = new ApiError({ status: 503, code: "retry_later", requestId: "7f3a2c", details: {} });
    render(<ErrorState error={err} onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("Hệ thống đang bận");
    expect(screen.getByText(/Mã lỗi: 7f3a2c/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it("đang thử lại: khóa nút, bấm không gọi", () => {
    const onRetry = vi.fn();
    render(<ErrorState error={new NetworkError()} onRetry={onRetry} retrying />);
    const b = screen.getByRole("button");
    expect((b as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(b);
    expect(onRetry).not.toHaveBeenCalled();
  });
  it("không có mã yêu cầu thì không in dòng Mã lỗi; không onRetry thì không nút", () => {
    render(<ErrorState error={new Error("x")} />);
    expect(screen.queryByText(/Mã lỗi/u)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Forbidden, NotFound, Offline", () => {
  it("không có quyền: nói quyền nào", () => {
    render(<ForbiddenState what="xem báo cáo doanh số" permissionName="Báo cáo bán hàng" />);
    expect(screen.getByRole("heading").textContent).toBe("Bạn chưa có quyền xem báo cáo doanh số");
    expect(screen.getByText(/"Báo cáo bán hàng"/u)).toBeTruthy();
  });
  it("không tìm thấy: có đường về", () => {
    render(
      <MemoryRouter>
        <NotFoundState title="Không có đơn DH0009999" back={{ label: "Về danh sách đơn", to: "/don" }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Về danh sách đơn" }).getAttribute("href")).toBe("/don");
  });
  it("băng mất mạng hiện khi offline, tắt khi có lại", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    render(<OfflineBanner />);
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status").textContent).toContain("Mất kết nối");
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
    online.mockRestore();
  });
});

function q<T>(over: Partial<PageQuery<T>>): PageQuery<T> {
  return {
    data: undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    error: null,
    refetch: vi.fn(),
    ...over,
  };
}
const gate = (query: PageQuery<number[]>) => (
  <MemoryRouter>
    <PageState
      query={query}
      label="Đang tải kho"
      what="xem tồn kho"
      isEmpty={(d) => d.length === 0}
      empty={{ title: "Chưa có tồn", action: { label: "Nhập kho", onClick: vi.fn() } }}
      notFound={{ title: "Không có kho này", back: { label: "Về kho", to: "/kho" } }}
    >
      {(d) => <p>có {d.length} dòng</p>}
    </PageState>
  </MemoryRouter>
);

describe("PageState", () => {
  it("đang tải: khung xương sau 0,3 giây, chưa hiện nội dung", () => {
    render(gate(q({ isPending: true })));
    act(() => {
      vi.advanceTimersByTime(SKELETON_DELAY_MS);
    });
    expect(screen.getByRole("status").textContent).toContain("Đang tải kho");
  });
  it("có dữ liệu: gọi children; dữ liệu rỗng: ô trống chứ không phải bảng rỗng", () => {
    const { rerender } = render(gate(q({ data: [1, 2] })));
    expect(screen.getByText("có 2 dòng")).toBeTruthy();
    rerender(gate(q({ data: [] })));
    expect(screen.getByRole("heading", { name: "Chưa có tồn" })).toBeTruthy();
    expect(screen.queryByText(/có 0 dòng/u)).toBeNull();
  });
  it("403 → không có quyền; 404 → không tìm thấy; mạng → Mất kết nối; lỗi khác → Thử lại gọi refetch", () => {
    const refetch = vi.fn();
    const mk = (status: number, code: string) =>
      q<number[]>({ isError: true, error: new ApiError({ status, code, requestId: "r1", details: {} }), refetch });
    const { rerender } = render(gate(mk(403, "forbidden")));
    expect(screen.getByRole("heading").textContent).toBe("Bạn chưa có quyền xem tồn kho");
    rerender(gate(mk(404, "not_found")));
    expect(screen.getByRole("heading", { name: "Không có kho này" })).toBeTruthy();
    rerender(gate(q({ isError: true, error: new NetworkError(), refetch })));
    expect(screen.getByRole("heading", { name: "Mất kết nối máy chủ" })).toBeTruthy();
    rerender(gate(mk(500, "internal")));
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Mã lỗi: r1/u)).toBeTruthy();
  });
  it("lỗi tải lại khi đã có dữ liệu cũ: giữ dữ liệu, báo lỗi phía trên, không vẽ như rỗng", () => {
    render(gate(q({ data: [1], isError: true, error: new NetworkError() })));
    expect(screen.getByText("có 1 dòng")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Chưa làm mới được");
  });
  it("dữ liệu cũ đang rỗng mà tải lại lỗi: vẫn báo lỗi, không chỉ vẽ ô trống", () => {
    render(gate(q({ data: [], isError: true, error: new NetworkError() })));
    expect(screen.getByRole("alert").textContent).toContain("Chưa làm mới được");
    expect(screen.getByRole("heading", { name: "Chưa có tồn" })).toBeTruthy();
  });
  it("lỗi không thành khung xương: isPending và isError cùng lúc chỉ hiện lỗi", () => {
    render(gate(q({ isPending: true, isError: true, error: new NetworkError() })));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
