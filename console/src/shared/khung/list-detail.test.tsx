// @vitest-environment jsdom
// Khung danh sách – chi tiết (Task 716): ?mo= trên địa chỉ, ↑ ↓ đổi dòng, Esc đóng, hỏi Lưu · Bỏ · Ở lại khi còn thay đổi.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListDetail, NEW_ID, RowOpen, useOpenParam } from "./list-detail";

interface Row {
  id: string;
  name: string;
}
const ROWS: Row[] = [
  { id: "a", name: "Đơn A" },
  { id: "b", name: "Đơn B" },
  { id: "c", name: "Đơn C" },
];

function Where() {
  return <output data-testid="dia-chi">{useLocation().search}</output>;
}
const search = () => screen.getByTestId("dia-chi").textContent;

function Screen({ dirty = false, onSave }: { dirty?: boolean; onSave?: () => Promise<boolean> }) {
  const [openId, setOpen] = useOpenParam();
  return (
    <>
      <Where />
      <ListDetail
        rows={ROWS}
        rowId={(r) => r.id}
        openId={openId}
        onOpen={setOpen}
        noun="Đơn"
        wide={
          <ul>
            {ROWS.map((r) => (
              <RowOpen key={r.id} id={r.id}>
                <li>
                  {r.name} <button type="button">Gọi {r.name}</button>
                </li>
              </RowOpen>
            ))}
          </ul>
        }
        compactHead={<h2>Danh sách gọn</h2>}
        compactRow={(r) => <span>gọn {r.name}</span>}
        detail={(id, row) => (
          <div>
            <p>Chi tiết {id}</p>
            <p>{row === undefined ? "không có trên trang" : "có trên trang"}</p>
            <textarea aria-label="Ghi chú" />
          </div>
        )}
        create={<p>Form thêm mới</p>}
        dirty={dirty}
        onSave={onSave}
      />
    </>
  );
}

function mount(url: string, props: Parameters<typeof Screen>[0] = {}) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Screen {...props} />
    </MemoryRouter>,
  );
}

const key = (k: string, target: Window | Element = window) => {
  act(() => {
    fireEvent.keyDown(target, { key: k });
  });
};

afterEach(cleanup);

describe("ListDetail: mở, đổi, đóng", () => {
  it("vào màn là bảng rộng; bấm dòng mở chi tiết, ghi ?mo= lên địa chỉ", () => {
    mount("/don?tab=cho");
    expect(screen.queryByText(/Chi tiết/)).toBeNull();
    fireEvent.click(screen.getByText(/^Đơn B/));
    expect(screen.getByText("Chi tiết b")).toBeTruthy();
    expect(screen.getByText("Đơn 2 / 3")).toBeTruthy();
    expect(search()).toBe("?tab=cho&mo=b");
  });

  it("bấm nút trong dòng không mở dòng", () => {
    mount("/don");
    fireEvent.click(screen.getByRole("button", { name: "Gọi Đơn A" }));
    expect(screen.queryByText(/Chi tiết/)).toBeNull();
  });

  it("link có ?mo= mở thẳng chi tiết (F5, gửi link); dòng không có trên trang vẫn mở", () => {
    mount("/don?mo=x9");
    expect(screen.getByText("Chi tiết x9")).toBeTruthy();
    expect(screen.getByText("không có trên trang")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dòng sau" })).toBeNull();
  });

  it("↓ ↑ đổi dòng, dừng ở hai đầu; Esc về bảng rộng, bỏ ?mo= giữ bộ lọc", () => {
    mount("/don?tab=cho&mo=a");
    key("ArrowUp");
    expect(screen.getByText("Chi tiết a")).toBeTruthy();
    key("ArrowDown");
    key("ArrowDown");
    key("ArrowDown");
    expect(screen.getByText("Chi tiết c")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dòng sau" }).hasAttribute("disabled")).toBe(true);
    key("ArrowUp");
    expect(screen.getByText("Chi tiết b")).toBeTruthy();
    key("Escape");
    expect(screen.queryByText(/Chi tiết/)).toBeNull();
    expect(search()).toBe("?tab=cho");
  });

  it("đang gõ trong ô: ↑ ↓ Esc không đổi dòng", () => {
    mount("/don?mo=b");
    const box = screen.getByLabelText("Ghi chú");
    key("ArrowDown", box);
    key("Escape", box);
    expect(screen.getByText("Chi tiết b")).toBeTruthy();
  });

  it("mở từ bảng rồi đóng: quay lại bước lịch sử trước (nút Back của máy không mở lại)", async () => {
    mount("/don?tab=cho");
    fireEvent.click(screen.getByText(/^Đơn A/));
    key("ArrowDown");
    expect(search()).toBe("?tab=cho&mo=b");
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await waitFor(() => {
      expect(search()).toBe("?tab=cho");
    });
  });

  it("?mo=moi mở form thêm mới ở khung phải", () => {
    mount(`/don?mo=${NEW_ID}`);
    expect(screen.getByText("Form thêm mới")).toBeTruthy();
    expect(screen.getByText("Đơn mới")).toBeTruthy();
  });
});

describe("ListDetail: còn thay đổi chưa lưu", () => {
  it("đổi dòng thì hỏi; Ở lại giữ nguyên dòng", () => {
    mount("/don?mo=a", { dirty: true });
    fireEvent.click(screen.getByRole("button", { name: "Dòng sau" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    // Hộp thoại đang mở: phím ↓ không đổi dòng sau lưng hộp thoại.
    key("ArrowDown");
    fireEvent.click(screen.getByRole("button", { name: "Ở lại" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("Chi tiết a")).toBeTruthy();
  });

  it("Bỏ thay đổi thì đi tới dòng muốn tới; Esc khi còn thay đổi cũng hỏi", () => {
    mount("/don?mo=a", { dirty: true });
    key("Escape");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ thay đổi" }));
    expect(screen.queryByText(/Chi tiết/)).toBeNull();
  });

  it("Lưu được thì đi tiếp; lưu lỗi (false hoặc ném lỗi) thì ở lại dòng này", async () => {
    const ok = vi.fn(() => Promise.resolve(true));
    mount("/don?mo=a", { dirty: true, onSave: ok });
    fireEvent.click(screen.getByRole("button", { name: "Dòng sau" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
    await waitFor(() => {
      expect(screen.getByText("Chi tiết b")).toBeTruthy();
    });
    expect(ok).toHaveBeenCalledOnce();
    cleanup();

    for (const fail of [() => Promise.resolve(false), () => Promise.reject(new Error("mạng"))]) {
      mount("/don?mo=a", { dirty: true, onSave: fail });
      fireEvent.click(screen.getByRole("button", { name: "Dòng sau" }));
      fireEvent.click(screen.getByRole("button", { name: "Lưu" }));
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });
      expect(screen.getByText("Chi tiết a")).toBeTruthy();
      cleanup();
    }
  });

  it("không có onSave thì không có nút Lưu", () => {
    mount("/don?mo=a", { dirty: true });
    fireEvent.click(screen.getByRole("button", { name: "Dòng sau" }));
    expect(screen.queryByRole("button", { name: "Lưu" })).toBeNull();
  });
});

describe("ListDetail: điện thoại", () => {
  it("chi tiết phủ kín màn với ← Về danh sách; bảng rộng bên dưới bị khóa (inert)", () => {
    const real = Reflect.get(window, "matchMedia") as unknown;
    Reflect.set(window, "matchMedia", (query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
    try {
      const { container } = mount("/don?mo=b");
      expect(screen.getByRole("button", { name: "Về danh sách" })).toBeTruthy();
      expect(screen.queryByText("Danh sách gọn")).toBeNull();
      expect(container.querySelector("[inert]")?.textContent).toContain("Đơn A");
      fireEvent.click(screen.getByRole("button", { name: "Về danh sách" }));
      expect(screen.queryByText(/Chi tiết/)).toBeNull();
    } finally {
      Reflect.set(window, "matchMedia", real);
    }
  });
});
