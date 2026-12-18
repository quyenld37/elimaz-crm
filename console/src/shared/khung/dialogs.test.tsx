// @vitest-environment jsdom
// Hộp thoại dùng chung (Task 717): hỏi trước khi bỏ chữ chưa lưu, hỏi cạnh nút, lý do bắt buộc, gõ xác nhận, xem trước
// đúng số lượng, kết quả từng phần.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { BulkPreview, BulkResult, ConfirmDialog, ConfirmPopover, FormDialog } from "./dialogs";

afterEach(cleanup);

function Supplier({ dirty, onSubmit }: { dirty: boolean; onSubmit: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <span>{open ? "mở" : "đóng"}</span>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Thêm nhà cung cấp"
        submitLabel="Thêm"
        dirty={dirty}
        onSubmit={onSubmit}
      >
        <input aria-label="Tên" />
      </FormDialog>
    </>
  );
}

describe("FormDialog", () => {
  it("không có chữ chưa lưu: Hủy đóng hộp ngay", () => {
    render(<Supplier dirty={false} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(screen.getByText("đóng")).toBeTruthy();
  });

  it("còn chữ chưa lưu: Hủy hỏi; Ở lại giữ hộp, Bỏ thay đổi đóng hộp", () => {
    render(<Supplier dirty onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(screen.getByText("Bỏ thay đổi chưa lưu?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ở lại" }));
    expect(screen.getByText("mở")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    fireEvent.click(screen.getByRole("button", { name: "Bỏ thay đổi" }));
    expect(screen.getByText("đóng")).toBeTruthy();
  });

  it("Enter trong ô và nút chính đều gửi; đang lưu thì không gửi, không đóng", () => {
    const onSubmit = vi.fn();
    render(<Supplier dirty={false} onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByLabelText("Tên"));
    fireEvent.click(screen.getByRole("button", { name: "Thêm" }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    cleanup();
    const busy = vi.fn();
    render(
      <FormDialog open onOpenChange={vi.fn()} title="T" submitLabel="Thêm" busy onSubmit={busy}>
        <input aria-label="Tên" />
      </FormDialog>,
    );
    fireEvent.submit(screen.getByLabelText("Tên"));
    expect(busy).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Hủy" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("ConfirmPopover", () => {
  it("mở cạnh nút, focus Không xóa; Xóa gọi onConfirm và đóng", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmPopover question="Xóa ghi chú này?" onConfirm={onConfirm}>
        <Button>Xóa ghi chú</Button>
      </ConfirmPopover>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Xóa ghi chú" }));
    expect(screen.getByRole("alertdialog", { name: "Xóa ghi chú này?" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Không xóa");
    fireEvent.click(screen.getByRole("button", { name: "Xóa" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Không xóa: đóng, không gọi onConfirm", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmPopover question="Xóa?" onConfirm={onConfirm} defaultOpen>
        <Button>Xóa ghi chú</Button>
      </ConfirmPopover>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Không xóa" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("ConfirmDialog", () => {
  it("lý do bắt buộc: chưa nhập thì khóa; nhập rồi gửi lý do đã cắt khoảng trắng", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Hủy đơn?"
        confirmLabel="Hủy đơn"
        reason={{ label: "Lý do hủy", required: true }}
        onConfirm={onConfirm}
      />,
    );
    const btn = screen.getByRole("button", { name: "Hủy đơn" });
    expect(btn.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Lý do hủy"), { target: { value: "   " } });
    expect(btn.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Lý do hủy"), { target: { value: "  Khách đổi ý " } });
    fireEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledWith("Khách đổi ý");
  });

  it("gõ xác nhận: chỉ mở khi gõ đúng mã; gõ sai báo Chưa khớp; focus ở nút Không", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Xóa sản phẩm SP-2401?"
        confirmLabel="Xóa sản phẩm"
        cancelLabel="Không xóa"
        typeToConfirm="SP-2401"
        onConfirm={onConfirm}
      />,
    );
    expect(document.activeElement?.textContent).toBe("Không xóa");
    const btn = screen.getByRole("button", { name: "Xóa sản phẩm" });
    const box = screen.getByLabelText(/để xác nhận/u);
    fireEvent.change(box, { target: { value: "SP-240" } });
    expect(screen.getByText("Chưa khớp.")).toBeTruthy();
    expect(btn.hasAttribute("disabled")).toBe(true);
    fireEvent.change(box, { target: { value: "SP-2401" } });
    fireEvent.click(btn);
    expect(onConfirm).toHaveBeenCalledWith("");
  });
});

describe("ConfirmDialog mở lại", () => {
  function Reopen() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <Button
          onClick={() => {
            setOpen(true);
          }}
        >
          Mở lại
        </Button>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title="Xóa SP-2401?"
          confirmLabel="Xóa sản phẩm"
          reason={{ label: "Lý do" }}
          typeToConfirm="SP-2401"
          onConfirm={() => {
            setOpen(false);
          }}
        />
      </>
    );
  }

  it("xác nhận xong, bên gọi đóng hộp, mở lại: ô lý do và ô gõ xác nhận trống, nút khóa", () => {
    render(<Reopen />);
    fireEvent.change(screen.getByLabelText("Lý do"), { target: { value: "trùng mã" } });
    fireEvent.change(screen.getByLabelText(/để xác nhận/u), { target: { value: "SP-2401" } });
    fireEvent.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mở lại" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Lý do").value).toBe("");
    expect(screen.getByLabelText<HTMLInputElement>(/để xác nhận/u).value).toBe("");
    expect(screen.getByRole("button", { name: "Xóa sản phẩm" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("BulkPreview", () => {
  const changes = [
    { id: "a", code: "SP-1", name: "Áo", before: "100.000 ₫", after: "90.000 ₫" },
    { id: "b", code: "SP-2", before: "200.000 ₫", after: "180.000 ₫" },
  ];
  it("câu tóm tắt và nút ghi đúng số sẽ đổi; mục bỏ qua kèm lý do", () => {
    const onConfirm = vi.fn();
    render(
      <BulkPreview
        open
        onOpenChange={vi.fn()}
        title="Giảm giá"
        noun="sản phẩm"
        beforeLabel="Giá cũ"
        afterLabel="Giá mới"
        changes={changes}
        skipped={[{ id: "c", code: "SP-3", reason: "Đã ngừng bán." }]}
        confirmLabel="Đổi giá"
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText("Sẽ đổi 2 sản phẩm · bỏ qua 1 sản phẩm.")).toBeTruthy();
    expect(screen.getByText("Đã ngừng bán.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đổi giá 2 sản phẩm" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("không mục nào đổi được: nút khóa", () => {
    render(
      <BulkPreview
        open
        onOpenChange={vi.fn()}
        title="Giảm giá"
        noun="sản phẩm"
        beforeLabel="Giá cũ"
        afterLabel="Giá mới"
        changes={[]}
        confirmLabel="Đổi giá"
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Đổi giá 0 sản phẩm" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("BulkResult", () => {
  it("tóm tắt xong / chưa làm được / chưa rõ; bấm mã mở mục; × đóng", () => {
    const onOpen = vi.fn();
    const onClose = vi.fn();
    render(
      <BulkResult
        done="Đã xác nhận"
        noun="đơn"
        doneCount={17}
        failed={[{ id: "o4", code: "DH-4", reason: "Khách đã hủy." }]}
        pending={[{ id: "o9", code: "DH-9" }]}
        onOpen={onOpen}
        onClose={onClose}
      />,
    );
    expect(screen.getByText("Đã xác nhận 17 đơn. 1 đơn chưa làm được. 1 đơn chưa rõ kết quả.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "DH-4" }));
    fireEvent.click(screen.getByRole("button", { name: "DH-9" }));
    expect(onOpen.mock.calls).toEqual([["o4"], ["o9"]]);
    act(() => {
      screen.getByRole("button", { name: "Đóng" }).click();
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("làm được hết: chỉ câu tóm tắt, không danh sách", () => {
    render(<BulkResult done="Đã xác nhận" noun="đơn" doneCount={20} failed={[]} onClose={vi.fn()} />);
    expect(screen.getByText("Đã xác nhận 20 đơn.")).toBeTruthy();
    expect(screen.queryByText(/Chưa làm được/u)).toBeNull();
  });
});
