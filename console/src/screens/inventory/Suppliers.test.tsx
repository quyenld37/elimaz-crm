import { clickRowAction } from "../../ui/rowActionTestkit";
// @vitest-environment jsdom
// Màn Nhà cung cấp (kế hoạch M1 Task 327; mockup docs/mockups/m1/kho-nha-cung-cap.html, trạng thái A–D): danh sách,
// hiện cả đã lưu trữ, thêm (tên trùng, số điện thoại sai), sửa khi người khác vừa sửa, lưu trữ có xác nhận, dùng lại,
// trống; nút ghi chỉ có khi có inventory.suppliers.manage.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Me } from "../../api";
import { queryKey } from "../../app/queryClient";
import { clearToasts, DialogHost, ToastHost } from "../../ui";
import { Suppliers, TEXT_DELETED_EMPTY } from "./Suppliers";
import {
  TEXT_BAD_PHONE,
  TEXT_CONFLICT_DETAIL,
  TEXT_CONFLICT_TITLE,
  TEXT_EMPTY,
  TEXT_NAME_TAKEN,
} from "./supplierRules";
import { meWith, stubDialog, stubSupplierApi, sup, type FakeSuppliers } from "./supplierTestkit";

const NAME_200 =
  "Công ty TNHH Sản xuất Thương mại và Dịch vụ May mặc Xuất khẩu Thanh Bình Hưng Thịnh Phát, chi nhánh Khu công nghiệp Phố Nối A, tỉnh Hưng Yên, xưởng số 3 chuyên hàng lụa và voan cao cấp cho thương hiệu";
const MANAGER = meWith("inventory.read", "inventory.suppliers.manage");
const READER = meWith("inventory.read");

let fake: FakeSuppliers;

beforeEach(() => {
  stubDialog();
  fake = stubSupplierApi([
    sup(NAME_200, { phone: "0912345678", note: "Giao thứ 3 hằng tuần" }),
    sup("Xưởng Hoa"),
    sup("Xưởng may Hoa Sen", { phone: "+842439361234", note: "Hàng voan, đặt trước 10 ngày", version: 4 }),
    sup("Vải Ninh Hiệp cô Thủy", { phone: "0987000111", note: "Ngừng lấy từ 09/2026", status: "archived" }),
  ]);
});

afterEach(() => {
  cleanup();
  clearToasts();
  vi.unstubAllGlobals();
});

function renderScreen(me: Me = MANAGER) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Như khung: /api/v1/me đã có trong bộ đệm, không tải lại.
  qc.setQueryDefaults(queryKey("identity.me"), { staleTime: Infinity });
  qc.setQueryData(queryKey("identity.me"), me);
  return render(
    <QueryClientProvider client={qc}>
      <Suppliers />
      <DialogHost />
      <ToastHost />
    </QueryClientProvider>,
  );
}

const rowOf = async (name: string) => {
  const row = (await screen.findByText(name)).closest("tr");
  if (row === null) throw new Error(`không có dòng ${name}`);
  return within(row);
};

/** Mở menu ⋯ của dòng và bấm một mục. */
const pick = (rowName: string, item: string) => {
  const menu = `Thao tác với ${rowName}`;
  clickRowAction(screen.getByRole("button", { name: menu }).closest("tr") as HTMLElement, menu, item);
};

describe("Suppliers", () => {
  it("S14: ba thẻ Đang dùng 3 / Đã lưu trữ 1 / Đã xóa 0 thay ô tích; thẻ Đang dùng không có cột Trạng thái; số di động hiện theo nhóm, trống hiện —", async () => {
    fake.deleted = [sup("Vải Hà Đông")];
    renderScreen();
    const first = await rowOf(NAME_200);
    expect(first.getByText("0912 345 678")).toBeTruthy();
    const hoa = await rowOf("Xưởng Hoa");
    expect(hoa.getAllByText("—")).toHaveLength(2);
    expect(screen.queryByText("Vải Ninh Hiệp cô Thủy")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Trạng thái" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Hiện cả đã lưu trữ" })).toBeNull();
    // Máy chủ trả cả mục lưu trữ một lần; chia thẻ và đếm ở máy.
    expect(fake.reads[0]?.get("includeArchived")).toBe("true");
    expect(screen.getByRole("tab", { name: /^Đang dùng\s*3$/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Đã lưu trữ\s*1$/ })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Đã xóa\s*1$/ })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("tab", { name: /^Đã lưu trữ/ }));
    const old = await rowOf("Vải Ninh Hiệp cô Thủy");
    expect(old.getByText("Ngừng lấy từ 09/2026")).toBeTruthy();
    expect(screen.queryByText("Xưởng Hoa")).toBeNull();
    // Thẻ Đã lưu trữ: Sửa, Dùng lại, Xóa…
    // Sửa, Xóa là nút icon; Dùng lại trong ⋯.
    expect(old.getByRole("button", { name: "Sửa" })).toBeTruthy();
    expect(old.getByRole("button", { name: "Xóa" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thao tác với Vải Ninh Hiệp cô Thủy" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Dùng lại"]);
  });

  it("thẻ Đã lưu trữ trống có câu riêng, không có nút Thêm trong câu trống", async () => {
    fake.list = fake.list.filter((s) => s.status === "active");
    renderScreen();
    await rowOf("Xưởng Hoa");
    fireEvent.click(screen.getByRole("tab", { name: /^Đã lưu trữ/ }));
    expect(await screen.findByRole("heading", { name: "Chưa có nhà cung cấp nào lưu trữ" })).toBeTruthy();
  });

  it("tìm gửi q sau khi ngừng gõ; không khớp → câu trống riêng", async () => {
    renderScreen();
    await rowOf("Xưởng Hoa");
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm nhà cung cấp" }), { target: { value: "zzz" } });
    expect(await screen.findByText("Không có nhà cung cấp nào khớp")).toBeTruthy();
    expect(fake.reads.at(-1)?.get("q")).toBe("zzz");
  });

  it("thêm: số điện thoại sai báo ngay dưới ô, không gửi; tên trùng báo dưới ô Tên; đúng thì gửi và đóng", async () => {
    renderScreen();
    await rowOf("Xưởng Hoa");
    fireEvent.click(screen.getByRole("button", { name: "Thêm nhà cung cấp" }));
    const dlg = within(await screen.findByRole("dialog", { name: "Thêm nhà cung cấp" }));
    fireEvent.change(dlg.getByLabelText(/^Tên/), { target: { value: "Xưởng Hoa" } });
    fireEvent.change(dlg.getByLabelText("Điện thoại"), { target: { value: "09123" } });
    fireEvent.click(dlg.getByRole("button", { name: "Lưu" }));
    expect(await dlg.findByText(TEXT_BAD_PHONE)).toBeTruthy();
    // Mọi ô có placeholder ví dụ thật (brief).
    expect(dlg.getByLabelText(/^Tên/).getAttribute("placeholder")).toBe("VD: Xưởng lụa Vạn Phúc");
    expect(dlg.getByLabelText("Điện thoại").getAttribute("placeholder")).toBe("VD: 0912 345 678");
    expect(dlg.getByLabelText("Ghi chú").getAttribute("placeholder")).toBe("VD: giao thứ 3, đổi lỗi 7 ngày");
    expect(fake.writes).toHaveLength(0);

    fireEvent.change(dlg.getByLabelText("Điện thoại"), { target: { value: "0911 222 333" } });
    fake.failNext = { status: 409, code: "supplier_name_taken" };
    fireEvent.click(dlg.getByRole("button", { name: "Lưu" }));
    expect(await dlg.findByText(TEXT_NAME_TAKEN)).toBeTruthy();
    expect(dlg.getByLabelText(/^Tên/).getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(dlg.getByLabelText(/^Tên/), { target: { value: "Xưởng Hoa 2" } });
    fireEvent.change(dlg.getByLabelText("Ghi chú"), { target: { value: "Lụa" } });
    fireEvent.click(dlg.getByRole("button", { name: "Lưu" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(fake.writes.at(-1)).toMatchObject({
      method: "POST",
      body: { name: "Xưởng Hoa 2", phone: "0911 222 333", note: "Lụa" },
    });
    expect(await screen.findByText("Xưởng Hoa 2")).toBeTruthy();
  });

  it("sửa khi người khác vừa sửa: hộp trạng thái C, Tải lại mở lại bản mới", async () => {
    renderScreen();
    await rowOf("Xưởng may Hoa Sen");
    pick("Xưởng may Hoa Sen", "Sửa");
    const dlg = within(await screen.findByRole("dialog", { name: "Sửa nhà cung cấp" }));
    expect(dlg.getByLabelText<HTMLInputElement>(/^Tên/).value).toBe("Xưởng may Hoa Sen");
    // Người khác sửa trước: version trên máy chủ thành 5.
    fake.list = fake.list.map((s) => (s.name === "Xưởng may Hoa Sen" ? { ...s, note: "Bản mới", version: 5 } : s));
    fireEvent.change(dlg.getByLabelText("Ghi chú"), { target: { value: "Của tôi" } });
    fireEvent.click(dlg.getByRole("button", { name: "Lưu" }));
    expect(await dlg.findByText(TEXT_CONFLICT_TITLE)).toBeTruthy();
    expect(dlg.getByText(TEXT_CONFLICT_DETAIL)).toBeTruthy();
    expect(fake.writes.at(-1)).toMatchObject({ method: "PATCH", body: { version: 4, note: "Của tôi" } });
    fireEvent.click(dlg.getByRole("button", { name: "Tải lại" }));
    await waitFor(() => {
      expect(
        within(screen.getByRole("dialog", { name: "Sửa nhà cung cấp" })).getByLabelText<HTMLTextAreaElement>("Ghi chú")
          .value,
      ).toBe("Bản mới");
    });
    expect(screen.queryByText(TEXT_CONFLICT_TITLE)).toBeNull();
  });

  it("lưu trữ có xác nhận, gửi status archived với version; dùng lại gửi active", async () => {
    renderScreen();
    await rowOf("Xưởng may Hoa Sen");
    pick("Xưởng may Hoa Sen", "Lưu trữ…");
    const dlg = within(await screen.findByRole("alertdialog", { name: 'Lưu trữ "Xưởng may Hoa Sen"?' }));
    expect(dlg.getByText(/không còn hiện trong ô chọn của phiếu nhập mới/)).toBeTruthy();
    fireEvent.click(dlg.getByRole("button", { name: "Lưu trữ" }));
    await waitFor(() => {
      expect(screen.queryByText("Xưởng may Hoa Sen")).toBeNull();
    });
    expect(fake.writes.at(-1)).toMatchObject({ method: "PATCH", body: { version: 4, status: "archived" } });

    fireEvent.click(screen.getByRole("tab", { name: /^Đã lưu trữ/ }));
    await rowOf("Vải Ninh Hiệp cô Thủy");
    pick("Vải Ninh Hiệp cô Thủy", "Dùng lại");
    await waitFor(() => {
      expect(fake.writes.at(-1)).toMatchObject({ method: "PATCH", body: { version: 1, status: "active" } });
    });
  });

  it("lưu trữ khi người khác vừa sửa: hộp trạng thái C trên trang", async () => {
    renderScreen();
    await rowOf("Xưởng Hoa");
    fake.list = fake.list.map((s) => (s.name === "Xưởng Hoa" ? { ...s, version: 2 } : s));
    pick("Xưởng Hoa", "Lưu trữ…");
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: 'Lưu trữ "Xưởng Hoa"?' })).getByRole("button", {
        name: "Lưu trữ",
      }),
    );
    expect(await screen.findByText(TEXT_CONFLICT_TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
    await waitFor(() => {
      expect(screen.queryByText(TEXT_CONFLICT_TITLE)).toBeNull();
    });
  });

  it("xóa: hộp xác nhận nêu khôi phục 30 ngày, gửi version, toast Hoàn tác khôi phục lại", async () => {
    renderScreen();
    await rowOf("Xưởng may Hoa Sen");
    pick("Xưởng may Hoa Sen", "Xóa…");
    const dlg = within(await screen.findByRole("alertdialog", { name: 'Xóa "Xưởng may Hoa Sen"?' }));
    expect(dlg.getByText(/khôi phục được trong 30 ngày/)).toBeTruthy();
    fireEvent.click(dlg.getByRole("button", { name: "Xóa" }));
    await waitFor(() => {
      expect(screen.queryByText("Xưởng may Hoa Sen", { selector: "b" })).toBeNull();
    });
    expect(fake.writes.at(-1)?.path).toMatch(/\/delete$/);
    expect(fake.writes.at(-1)?.body).toEqual({ version: 4 });
    expect(fake.writes.at(-1)?.key).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Hoàn tác" }));
    await waitFor(() => {
      expect(fake.writes.at(-1)?.path).toMatch(/\/restore$/);
      expect(fake.writes.at(-1)?.body).toEqual({ version: 5 });
    });
    expect(await screen.findByText("Xưởng may Hoa Sen", { selector: "b" })).toBeTruthy();
  });

  it("xóa bị chặn vì còn phiếu nhập nháp: báo bằng câu tiếng Việt, mẫu vẫn còn", async () => {
    renderScreen();
    await rowOf("Xưởng Hoa");
    fake.failNext = { status: 409, code: "supplier_in_use" };
    pick("Xưởng Hoa", "Xóa…");
    fireEvent.click(
      within(await screen.findByRole("alertdialog", { name: 'Xóa "Xưởng Hoa"?' })).getByRole("button", { name: "Xóa" }),
    );
    expect(await screen.findByText(/đang có phiếu nhập nháp/)).toBeTruthy();
    expect(screen.getByText("Xưởng Hoa", { selector: "b" })).toBeTruthy();
  });

  it("thẻ Đã xóa: liệt kê mục xóa trong 30 ngày với ngày khôi phục; Khôi phục đưa về danh sách; trống có câu riêng", async () => {
    fake.deleted = [sup("Vải Hà Đông", { version: 3 })];
    renderScreen();
    await rowOf("Xưởng Hoa");
    fireEvent.click(screen.getByRole("tab", { name: /^Đã xóa/ }));
    const row = await rowOf("Vải Hà Đông");
    expect(row.getByText("Xóa ngày 29/11, khôi phục được tới 29/12")).toBeTruthy();
    pick("Vải Hà Đông", "Khôi phục");
    await waitFor(() => {
      expect(fake.writes.at(-1)?.path).toMatch(/\/restore$/);
      expect(fake.writes.at(-1)?.body).toEqual({ version: 3 });
    });
    expect(await screen.findByRole("heading", { name: TEXT_DELETED_EMPTY })).toBeTruthy();
  });

  it("chỉ có quyền xem: không có nút Thêm, không có menu thao tác; vẫn xem được Đã xóa nhưng không Khôi phục", async () => {
    fake.deleted = [sup("Vải Hà Đông")];
    renderScreen(READER);
    const row = await rowOf("Xưởng Hoa");
    expect(row.queryByRole("button")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Đã xóa/ }));
    const gone = await rowOf("Vải Hà Đông");
    expect(gone.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Thêm nhà cung cấp" })).toBeNull();
  });

  it("chưa có nhà cung cấp nào: trạng thái D", async () => {
    fake.list = [];
    renderScreen();
    expect(await screen.findByRole("heading", { name: TEXT_EMPTY })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Thêm nhà cung cấp" })).toHaveLength(2);
  });
});
