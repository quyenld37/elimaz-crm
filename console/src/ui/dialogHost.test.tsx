// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DialogHost, ask, clearDialogs, confirm, confirmDelete } from "./dialogHost";

afterEach(() => {
  act(() => {
    clearDialogs();
  });
  cleanup();
});

describe("không có DialogHost", () => {
  it("mọi câu hỏi trả hủy ngay, không treo", async () => {
    expect(await confirm({ title: "?" })).toBe(false);
    expect(await confirmDelete({ title: "?" })).toBe(false);
    expect(await ask({ title: "?", actions: [{ value: "a", label: "A" }] })).toBeNull();
  });
});

describe("confirm", () => {
  it("bấm nút chính trả true, nút phụ trả false, Esc trả false", async () => {
    render(<DialogHost />);
    let p = confirm({ title: "Xác nhận 3 đơn?", confirmLabel: "Xác nhận 3 đơn", body: "Giữ hàng trong kho." });
    expect(await screen.findByRole("alertdialog", { name: "Xác nhận 3 đơn?" })).toBeTruthy();
    expect(screen.getByText("Giữ hàng trong kho.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận 3 đơn" }));
    expect(await p).toBe(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    p = confirm({ title: "Q?" });
    fireEvent.click(await screen.findByRole("button", { name: "Hủy" }));
    expect(await p).toBe(false);

    p = confirm({ title: "Q?" });
    await screen.findByRole("alertdialog");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await p).toBe(false);
  });
  it("mặc định focus vào nút chính", async () => {
    render(<DialogHost />);
    void confirm({ title: "Q?", confirmLabel: "Làm" });
    await screen.findByRole("alertdialog");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Làm" }));
  });
  it("hai câu hỏi cùng lúc xếp hàng, mỗi câu nhận đúng câu trả lời của nó", async () => {
    render(<DialogHost />);
    const a = confirm({ title: "Câu A" });
    const b = confirm({ title: "Câu B" });
    await screen.findByRole("alertdialog", { name: "Câu A" });
    expect(screen.queryByRole("alertdialog", { name: "Câu B" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
    expect(await a).toBe(true);
    await screen.findByRole("alertdialog", { name: "Câu B" });
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(await b).toBe(false);
  });
});

describe("confirmDelete", () => {
  it("focus vào 'Không xóa'; nút xóa màu nguy hiểm", async () => {
    render(<DialogHost />);
    const p = confirmDelete({ title: "Xóa mã THU10?" });
    await screen.findByRole("alertdialog");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Không xóa" }));
    expect(screen.getByRole("button", { name: "Xóa" }).className).toContain("ui-btn-danger");
    fireEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(await p).toBe(true);
  });
  it("typeToConfirm: nút xóa khóa tới khi gõ đúng (không phân biệt hoa thường, bỏ khoảng trắng thừa)", async () => {
    render(<DialogHost />);
    const p = confirmDelete({
      title: "Xóa vĩnh viễn 200 mã?",
      confirmLabel: "Xóa vĩnh viễn",
      typeToConfirm: "XOA 200 MA",
    });
    await screen.findByRole("alertdialog");
    const del = screen.getByRole<HTMLButtonElement>("button", { name: "Xóa vĩnh viễn" });
    const input = screen.getByRole<HTMLInputElement>("textbox", { name: /Gõ XOA 200 MA/u });
    expect(document.activeElement).toBe(input);
    expect(del.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "XOA 200" } });
    expect(del.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "  xoa  200 ma " } });
    expect(del.disabled).toBe(false);
    fireEvent.click(del);
    expect(await p).toBe(true);
  });
  it("hộp xóa dùng biểu tượng thùng rác, không phải dấu chấm than; ô gõ chữ là TextField của ui/", async () => {
    const { container } = render(<DialogHost />);
    const p = confirmDelete({ title: "Xóa vĩnh viễn?", typeToConfirm: "XOA" });
    await screen.findByRole("alertdialog");
    const ic = container.ownerDocument.querySelector(".ui-dlg-ic-danger");
    expect(ic?.textContent).not.toBe("!");
    expect(ic?.querySelector("svg.ui-trash")).not.toBeNull();
    expect(container.ownerDocument.querySelector(".ui-fld .ui-ctl")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Không xóa" }));
    expect(await p).toBe(false);
  });
  it("typeToConfirm: chưa gõ mà bấm Không xóa trả false", async () => {
    render(<DialogHost />);
    const p = confirmDelete({ title: "Xóa?", typeToConfirm: "XOA" });
    fireEvent.click(await screen.findByRole("button", { name: "Không xóa" }));
    expect(await p).toBe(false);
  });
});
