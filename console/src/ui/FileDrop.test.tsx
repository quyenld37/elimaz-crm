// @vitest-environment jsdom
// Tải ảnh, tệp (Task 567; mockup mục 2 "Tải ảnh, tệp"). Việc tải thật là của màn gọi; ô chỉ nhận, kiểm, hiển thị.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FileDrop, ImageUpload, type UploadItem } from "./FileDrop";

afterEach(cleanup);

const MB = 1024 * 1024;
function file(name: string, type: string, size = 1000): File {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

describe("FileDrop", () => {
  it("extensions: nhận .csv dù trình duyệt để trống loại; vẫn từ chối đuôi lạ", () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Tệp" accept={["text/csv"]} extensions={[".csv"]} maxBytes={10 * MB} onFiles={onFiles} />);
    const input = screen.getByLabelText("Tệp");
    fireEvent.change(input, { target: { files: [new File(["a"], "BK.CSV", { type: "" })] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { files: [new File(["a"], "BK.exe", { type: "" })] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain("BK.exe");
  });

  it("nhắc loại và dung lượng; bấm chọn tệp qua ô input ẩn có nhãn", () => {
    render(<FileDrop label="Ảnh sản phẩm" accept={["image/jpeg", "image/png"]} maxBytes={10 * MB} onFiles={vi.fn()} />);
    expect(screen.getByText(/tối đa 10 MB/u)).toBeTruthy();
    expect(screen.getByLabelText("Ảnh sản phẩm", { selector: "input" }).getAttribute("type")).toBe("file");
  });

  it("chọn tệp hợp lệ: gọi onFiles; tệp quá dung lượng hoặc sai loại bị loại kèm lý do cụ thể", () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    render(
      <FileDrop
        label="Ảnh"
        accept={["image/jpeg", "image/png", "image/webp"]}
        maxBytes={10 * MB}
        multiple
        onFiles={onFiles}
        onReject={onReject}
      />,
    );
    const input = screen.getByLabelText("Ảnh", { selector: "input" });
    const ok = file("a.jpg", "image/jpeg");
    const big = file("b.png", "image/png", 11 * MB);
    const bad = file("c.gif", "image/gif");
    fireEvent.change(input, { target: { files: [ok, big, bad] } });
    expect(onFiles).toHaveBeenCalledWith([ok]);
    expect(onReject).toHaveBeenCalledWith([
      { file: big, reason: "Quá 10 MB" },
      { file: bad, reason: "Chỉ nhận JPG, PNG, WebP" },
    ]);
    expect(screen.getByText("b.png: Quá 10 MB")).toBeTruthy();
  });

  it("không multiple: chỉ nhận tệp đầu", () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Tệp" accept={["image/png"]} maxBytes={MB} onFiles={onFiles} />);
    const a = file("a.png", "image/png");
    const b = file("b.png", "image/png");
    fireEvent.change(screen.getByLabelText("Tệp", { selector: "input" }), { target: { files: [a, b] } });
    expect(onFiles).toHaveBeenCalledWith([a]);
    expect(screen.getByText("b.png: Chỉ nhận một tệp mỗi lần")).toBeTruthy();
  });

  it("kéo thả: thả vào vùng nhận tệp; đang kéo đổi trạng thái; khóa thì bỏ qua", () => {
    const onFiles = vi.fn();
    const { rerender } = render(<FileDrop label="Ảnh" accept={["image/png"]} maxBytes={MB} onFiles={onFiles} />);
    const zone = screen.getByTestId("file-drop-zone");
    fireEvent.dragOver(zone);
    expect(zone.className).toContain("ui-drop-over");
    const f = file("a.png", "image/png");
    fireEvent.drop(zone, { dataTransfer: { files: [f] } });
    expect(onFiles).toHaveBeenCalledWith([f]);
    expect(zone.className).not.toContain("ui-drop-over");
    rerender(<FileDrop label="Ảnh" accept={["image/png"]} maxBytes={MB} disabled onFiles={onFiles} />);
    fireEvent.drop(screen.getByTestId("file-drop-zone"), { dataTransfer: { files: [f] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
  });

  it("chọn lại cùng một tệp vẫn nhận (xóa giá trị input sau mỗi lần)", () => {
    render(<FileDrop label="Ảnh" accept={["image/png"]} maxBytes={MB} onFiles={vi.fn()} />);
    const input = screen.getByLabelText<HTMLInputElement>("Ảnh", { selector: "input" });
    fireEvent.change(input, { target: { files: [file("a.png", "image/png")] } });
    expect(input.value).toBe("");
  });
});

const ITEMS: UploadItem[] = [
  { id: "1", name: "front.jpg", url: "/a.jpg" },
  { id: "2", name: "back.jpg", url: "/b.jpg", progress: 0.6 },
  { id: "3", name: "big.png", error: "Quá 10 MB" },
];

describe("ImageUpload", () => {
  it("ảnh đầu là ảnh bìa; ảnh đang tải có thanh tiến độ; ảnh lỗi nói lý do", () => {
    render(<ImageUpload label="Ảnh" items={ITEMS} onFiles={vi.fn()} onRemove={vi.fn()} onMove={vi.fn()} />);
    expect(screen.getAllByText("Ảnh bìa")).toHaveLength(1);
    const bar = screen.getByRole("progressbar", { name: "Đang tải back.jpg" });
    expect(bar.getAttribute("aria-valuenow")).toBe("60");
    expect(screen.getByText("Quá 10 MB")).toBeTruthy();
  });

  it("✕ gọi onRemove với id; tên nút nói rõ ảnh nào", () => {
    const onRemove = vi.fn();
    render(<ImageUpload label="Ảnh" items={ITEMS} onFiles={vi.fn()} onRemove={onRemove} onMove={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Xóa ảnh back.jpg" }));
    expect(onRemove).toHaveBeenCalledWith("2");
  });

  it("đổi thứ tự bằng nút (bàn phím được): đưa lên trước, ảnh đầu không có nút lên, ảnh cuối không có nút xuống", () => {
    const onMove = vi.fn();
    render(<ImageUpload label="Ảnh" items={ITEMS} onFiles={vi.fn()} onRemove={vi.fn()} onMove={onMove} />);
    expect(screen.queryByRole("button", { name: "Đưa front.jpg lên trước" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Đưa big.png ra sau" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Đưa back.jpg lên trước" }));
    expect(onMove).toHaveBeenCalledWith("2", 0);
    fireEvent.click(screen.getByRole("button", { name: "Đưa front.jpg ra sau" }));
    expect(onMove).toHaveBeenCalledWith("1", 1);
  });

  it("kéo thả để đổi thứ tự (Task 634): thả ảnh lên vị trí ảnh khác gọi onMove; thả lên chính nó hay kéo tệp từ máy thì không", () => {
    const onMove = vi.fn();
    render(<ImageUpload label="Ảnh" items={ITEMS} onFiles={vi.fn()} onRemove={vi.fn()} onMove={onMove} />);
    const thumbs = screen.getAllByRole("listitem");
    const [first, , third] = thumbs;
    if (first === undefined || third === undefined) throw new Error("thiếu ảnh");
    expect(third.getAttribute("draggable")).toBe("true");
    const dt = () => ({ dataTransfer: { setData: vi.fn(), effectAllowed: "" } });
    fireEvent.dragStart(third, dt());
    fireEvent.dragOver(first);
    fireEvent.drop(first);
    expect(onMove).toHaveBeenCalledWith("3", 0);
    fireEvent.dragEnd(third);
    onMove.mockClear();
    fireEvent.dragStart(first, dt());
    fireEvent.drop(first);
    fireEvent.dragEnd(first);
    expect(onMove).not.toHaveBeenCalled();
    // Kéo tệp từ máy (không bắt đầu kéo từ một ảnh trong danh sách) thả lên ảnh: không đổi chỗ.
    fireEvent.drop(third);
    expect(onMove).not.toHaveBeenCalled();
  });

  it("thả nhiều hơn chỗ còn lại: chỉ nhận đủ chỗ, phần dư bị từ chối kèm lý do", () => {
    const onFiles = vi.fn();
    render(
      <ImageUpload
        label="Ảnh"
        items={ITEMS.slice(0, 2)}
        max={3}
        onFiles={onFiles}
        onRemove={vi.fn()}
        onMove={vi.fn()}
      />,
    );
    const a = file("a.jpg", "image/jpeg");
    const b = file("b.jpg", "image/jpeg");
    const c = file("c.jpg", "image/jpeg");
    fireEvent.change(screen.getByLabelText("Ảnh", { selector: "input" }), { target: { files: [a, b, c] } });
    expect(onFiles).toHaveBeenCalledWith([a]);
    expect(screen.getByText("b.jpg: Chỉ còn chỗ cho 1 ảnh")).toBeTruthy();
    expect(screen.getByText("c.jpg: Chỉ còn chỗ cho 1 ảnh")).toBeTruthy();
  });

  it("đủ số ảnh tối đa thì khóa vùng thả và nói lý do", () => {
    render(<ImageUpload label="Ảnh" items={ITEMS} max={3} onFiles={vi.fn()} onRemove={vi.fn()} onMove={vi.fn()} />);
    expect(screen.getByText("Đã đủ 3 ảnh. Xóa bớt để thêm ảnh khác.")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Ảnh", { selector: "input" }).disabled).toBe(true);
  });
});
