// @vitest-environment jsdom
// Chi tiết bảng kê và Chốt (mockup docs/mockups/m3/doi-soat-cod.html trạng thái C, D; HV31; TI02, TI05, TI06, TI07).
// Kế hoạch M3 Task 137, Step 1: nhóm "Ngoài hệ thống" ghi "Không tính vào số liệu"; tổng tiền theo nhóm 9 chữ số không
// tràn; chốt 409 → "Bảng kê vừa được người khác chốt hoặc đổi — tải lại" và không đổi số đã hiện.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDialogs } from "../../ui";
import { backCloses, closeDetail, expectOnList, openedDetail } from "../../ui/detailDialogTestkit";
import { onRealtimeChanged } from "../../app/queryClient";
import {
  EXTERNAL_LINE,
  KE,
  MISMATCH_LINES,
  ORDER,
  S_FAILED,
  S_MATCHED,
  S_PARSING,
  TOTALS_C,
  grantsOf,
  installFake,
  line,
  renderAt,
  statement,
  stubDialog,
  type Fake,
} from "./codTestkit";

let fake: Fake;
beforeEach(() => {
  stubDialog();
  fake = installFake();
  fake.details.set(S_MATCHED, {
    statement: statement(),
    totals: TOTALS_C,
    lines: [...MISMATCH_LINES, EXTERNAL_LINE, line({ lineNo: 1, matchStatus: "matched", diffAmount: 0 })],
  });
});
afterEach(() => {
  clearDialogs();
  cleanup();
  vi.unstubAllGlobals();
});

const open = async () => {
  const r = renderAt(`/cod/statements/${S_MATCHED}`);
  await screen.findByRole("heading", { name: "Viettel Post — Kho chính · 08/11–14/11" });
  await screen.findByText(/ trên \d+ dòng$|^Nhóm này không có dòng nào\.$/);
  return r;
};
/** Bấm "Chốt bảng kê…" rồi xác nhận ở hộp hỏi lại (B9). */
const chot = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Chốt bảng kê…" }));
  const ask = await screen.findByRole("alertdialog", { name: /^Chốt bảng kê/ });
  fireEvent.click(within(ask).getByRole("button", { name: "Chốt bảng kê" }));
};
const group = (name: RegExp) => screen.getByRole("tab", { name });

describe("Chi tiết bảng kê", () => {
  it("đầu bảng kê, năm nhóm có số dòng và tổng tiền (9 chữ số trong ô .money), Ngoài hệ thống ghi Không tính vào số liệu", async () => {
    await open();
    expect(screen.getByText(/206 dòng · tổng khai trên tệp/)).toBeTruthy();
    expect(screen.getByText(/nhập 16:05 21\/11 bởi Mai Thị Kế/)).toBeTruthy();
    const names = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual([
      "Khớp · 196 dòng · 123.456.789 ₫",
      "Lệch tiền · 3 dòng · 2.140.000 ₫",
      "Ngoài hệ thống · 4 dòng · 1.610.000 ₫",
      "Trùng · 1 dòng · 690.000 ₫",
      "Chỉ phí · 2 dòng · 0 ₫",
    ]);
  });

  it("mở sẵn nhóm Lệch tiền: dòng, mã vận đơn, đơn (liên kết), hãng thu, CRM chờ, lệch có dấu, phí hãng âm", async () => {
    await open();
    expect(group(/^Lệch tiền/).getAttribute("aria-selected")).toBe("true");
    const t = screen.getByRole("table");
    const body = within(t).getAllByRole("row").slice(1);
    expect(body).toHaveLength(3);
    const first = body[0];
    if (first === undefined) throw new Error("thiếu dòng");
    expect(within(first).getByText("Dòng 12")).toBeTruthy();
    expect(within(first).getByRole("link", { name: "DH0001101" }).getAttribute("href")).toBe(`/don/${ORDER}`);
    expect(within(first).getByText("−90.000 ₫").className).toContain("err-text");
    expect(within(first).getByText("−32.000 ₫")).toBeTruthy();
    expect(within(body[2] ?? first).getByText("+100.000 ₫").className).not.toContain("err-text");
    expect(fake.detailCalls.at(-1)?.get("matchStatus")).toBe("amount_mismatch");
    expect(screen.getByText("Lệch tiền tính bằng hãng thu − CRM chờ")).toBeTruthy();
  });

  it("bấm nhóm Ngoài hệ thống: bảng riêng có ghi chú không tính vào số liệu", async () => {
    await open();
    fireEvent.click(group(/^Ngoài hệ thống/));
    await screen.findByText(/Không có vận đơn này trong CRM \(đơn Nhanh cũ\) · không tính vào số liệu/);
    expect(fake.detailCalls.at(-1)?.get("matchStatus")).toBe("external");
    expect(group(/^Ngoài hệ thống/).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Không tính vào số liệu").tagName).toBe("P");
  });

  it("thanh Chốt: câu theo tổng của máy chủ; chốt gửi version đang xem, khóa chống trùng; xong hiện Đã chốt kèm cảnh báo", async () => {
    fake.replies.push({
      status: 200,
      body: {
        statement: statement({ status: "confirmed", confirmedAt: "2026-11-21T09:22:00Z", confirmedBy: KE, version: 5 }),
        warnings: ["Tổng thực nhận của các dòng ghi tiền (127884789) khác tổng khai trên tệp (127896789)"],
      },
    });
    await open();
    const bar = document.querySelector<HTMLElement>(".confirm-bar");
    if (bar === null) throw new Error("không có thanh Chốt");
    expect(bar.textContent).toContain(
      'Ghi tiền về shop cho 196 dòng khớp và 3 dòng lệch theo số hãng thu; phần thiếu 100.000 ₫ vẫn mở và vào "Lệch đối soát". Tách phí hãng 6.240.000 ₫. Dòng ngoài hệ thống, trùng không ghi.',
    );
    fireEvent.click(within(bar).getByRole("button", { name: "Chốt bảng kê…" }));
    // B9: hộp hỏi lại có tóm tắt số tiền; chưa xác nhận thì chưa gửi gì.
    const ask = await screen.findByRole("alertdialog", { name: /^Chốt bảng kê Viettel Post/ });
    expect(ask.textContent).toContain("196 dòng khớp");
    expect(fake.writes.filter((x) => x.path.endsWith("/confirm"))).toHaveLength(0);
    fireEvent.click(within(ask).getByRole("button", { name: "Chốt bảng kê" }));
    expect(await screen.findByText("Đã chốt")).toBeTruthy();
    const w = fake.writes.find((x) => x.path === `/api/v1/cod-statements/${S_MATCHED}/confirm`);
    expect(w?.body).toEqual({ version: 4 });
    expect(w?.key).toMatch(/^[0-9a-f-]{36}$/);
    const ok = screen.getByText("Đã chốt").closest(".ui-notice");
    expect(ok?.textContent).toContain("16:22 · 21/11 bởi Mai Thị Kế");
    expect(ok?.textContent).toContain("khác tổng khai trên tệp (127896789)");
    expect(screen.queryByRole("button", { name: "Chốt bảng kê…" })).toBeNull();
  });

  it("B9: hộp hỏi lại, bấm Quay lại thì không chốt", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Chốt bảng kê…" }));
    const ask = await screen.findByRole("alertdialog", { name: /^Chốt bảng kê/ });
    fireEvent.click(within(ask).getByRole("button", { name: "Quay lại" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });
    expect(fake.writes.filter((x) => x.path.endsWith("/confirm"))).toHaveLength(0);
  });

  it("TI07: chốt 409 statement_changed → câu tải lại, số đang hiện không đổi dù báo hiệu đến; Tải lại mới đọc bản mới", async () => {
    fake.replies.push({ status: 409, body: { error: "statement_changed", request_id: "t" } });
    const { qc } = await open();
    await chot();
    const box = await screen.findByText("Bảng kê vừa được người khác chốt hoặc đổi — tải lại.");
    expect(box.closest(".ui-notice")?.textContent).toMatch(
      /Chưa ghi gì từ lần bấm của bạn\. Số trên màn là bản bạn đang xem lúc \d\d:\d\d\./,
    );
    // Người khác đã chốt: máy chủ giờ trả bảng kê confirmed và tổng khác; báo hiệu đến.
    fake.details.set(S_MATCHED, {
      statement: statement({ status: "confirmed", confirmedAt: "2026-11-21T09:21:00Z", confirmedBy: KE, version: 5 }),
      totals: [{ matchStatus: "matched", count: 199, codAmount: 999_999_999, feeAmount: 0, shortAmount: 0 }],
      lines: [],
    });
    onRealtimeChanged(qc, { topic: "cod_statement.changed", entity: { type: "cod_statement", id: S_MATCHED } });
    await new Promise((r) => setTimeout(r, 30));
    expect(group(/^Khớp/).textContent).toContain("123.456.789 ₫");
    expect(screen.queryByRole("tab", { name: /999\.999\.999 ₫/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Chốt bảng kê…" }).hasAttribute("disabled")).toBe(true);
    // Đang giữ bản cũ: bấm nhóm khác không đổi bảng (không hiện dòng nhóm cũ dưới tên nhóm mới).
    fireEvent.click(group(/^Ngoài hệ thống/));
    expect(group(/^Lệch tiền/).getAttribute("aria-selected")).toBe("true");
    expect(group(/^Ngoài hệ thống/).hasAttribute("disabled")).toBe(true);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Trang sau" })).toBeNull(); // đang giữ bản cũ: không phân trang
    fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
    expect(await screen.findByRole("tab", { name: /999\.999\.999 ₫/ })).toBeTruthy();
    expect(screen.queryByText("Bảng kê vừa được người khác chốt hoặc đổi — tải lại.")).toBeNull();
  });

  it("không có quyền chốt: không có thanh Chốt; bảng kê đã chốt: hiện Đã chốt, không có nút", async () => {
    fake.grants = grantsOf();
    await open();
    expect(screen.queryByRole("button", { name: "Chốt bảng kê…" })).toBeNull();
    cleanup();
    fake.grants = grantsOf("cash.statements.confirm");
    fake.details.set(S_MATCHED, {
      statement: statement({ status: "confirmed", confirmedAt: "2026-11-21T09:22:00Z", confirmedBy: KE }),
      totals: TOTALS_C,
      lines: [],
    });
    await open();
    expect(screen.getByText("Đã chốt 21/11")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Chốt bảng kê…" })).toBeNull();
  });

  it("đang phân tích: thanh chạy, chưa có nhóm; nhiều trang: tự lấy trang kế theo con trỏ cho đủ một trang", async () => {
    fake.details.set(S_PARSING, {
      statement: statement({ id: S_PARSING, status: "parsing", periodFrom: undefined, periodTo: undefined }),
      totals: [],
      lines: [],
    });
    renderAt(`/cod/statements/${S_PARSING}`);
    expect(await screen.findByText("Đang phân tích")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    cleanup();
    const d = fake.details.get(S_MATCHED);
    if (d !== undefined) d.nextCursor = "140";
    await open();
    // Trang đầu (50 dòng/trang) chưa đủ dòng mà máy chủ còn trang: tự lấy trang kế bằng con trỏ.
    await waitFor(() => {
      expect(fake.detailCalls.at(-1)?.get("cursor")).toBe("140");
    });
  });

  it("lỗi trang đầu (đầu bảng kê 500): hộp lỗi có Thử lại, không vẽ như bảng kê rỗng; Thử lại đọc được", async () => {
    fake.failReads.push(/^\/api\/v1\/cod-statements\/[^/]+$/);
    renderAt(`/cod/statements/${S_MATCHED}`);
    const box = await screen.findByRole("alert");
    expect(box.textContent).toContain("Không tải được dữ liệu");
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: "Chốt bảng kê…" })).toBeNull();
    fake.failReads.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("heading", { name: "Viettel Post — Kho chính · 08/11–14/11" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lỗi trang dòng đầu tiên của nhóm (đầu bảng kê đọc được): lỗi ngay trong bảng có Thử lại; vẫn thấy các nhóm", async () => {
    fake.failLines = true;
    renderAt(`/cod/statements/${S_MATCHED}`);
    await screen.findByRole("heading", { name: "Viettel Post — Kho chính · 08/11–14/11" });
    const err = await screen.findByRole("alert");
    expect(err.textContent).toContain("Không tải được");
    expect(screen.getAllByRole("tab").length).toBeGreaterThan(0);
    expect(screen.queryByText("Nhóm này không có dòng nào.")).toBeNull();
    fake.failLines = false;
    fireEvent.click(within(err).getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText("1–3 trên 3 dòng")).toBeTruthy();
  });

  it("chốt bị 403: báo lỗi, không hiện Đã chốt, nút Chốt dùng lại được, một lần gửi", async () => {
    fake.replies.push({ status: 403, body: { error: "forbidden", request_id: "t" } });
    await open();
    await chot();
    await waitFor(() => {
      expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    });
    expect(screen.queryByText("Đã chốt")).toBeNull();
    expect(screen.queryByText("Bảng kê vừa được người khác chốt hoặc đổi — tải lại.")).toBeNull();
    const btn = screen.getByRole("button", { name: "Chốt bảng kê…" });
    expect(btn.hasAttribute("disabled")).toBe(false);
    expect(fake.writes.filter((w) => w.path.endsWith("/confirm"))).toHaveLength(1);
  });

  it("chốt một lần: chỉ một yêu cầu chốt được gửi", async () => {
    fake.replies.push({
      status: 200,
      body: {
        statement: statement({ status: "confirmed", confirmedAt: "2026-11-21T09:22:00Z", confirmedBy: KE, version: 5 }),
        warnings: [],
      },
    });
    await open();
    await chot();
    expect(await screen.findByText("Đã chốt")).toBeTruthy();
    expect(fake.writes.filter((w) => w.path.endsWith("/confirm"))).toHaveLength(1);
  });

  it("bảng kê lỗi đọc tệp (parse_failed): hộp Tệp lỗi kèm cách sửa; không nhóm dòng, không nút Chốt", async () => {
    fake.details.set(S_FAILED, {
      statement: statement({
        id: S_FAILED,
        status: "parse_failed",
        lineCount: 0,
        periodFrom: undefined,
        periodTo: undefined,
        declaredTotal: undefined,
        parseError: { code: "missing_column", column: "tien_cod" },
      }),
      totals: [],
      lines: [],
    });
    renderAt(`/cod/statements/${S_FAILED}`);
    const box = (await screen.findByText(/^Tệp lỗi: /)).closest(".ui-notice");
    expect(box?.textContent).toContain("Kiểm lại định dạng đã chọn hoặc dùng mẫu chung ELIMAZ.");
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: "Chốt bảng kê…" })).toBeNull();
  });
});

// Task 714 (chủ shop chốt 17/12): bảng kê mở trong hộp ngay trên danh sách (?bk=<id>); ✕, Quay lại về đúng danh sách;
// vào thẳng địa chỉ mở lại đúng hộp; đổi nhóm dòng trong hộp không đụng ?bk=; link cũ /cod/statements/:id vẫn là trang.
describe("Bảng kê COD mở trên danh sách (Task 714)", () => {
  it("bấm Xem và chốt mở hộp ?bk=<id>; ✕ đóng, về danh sách", async () => {
    const { router } = renderAt("/cod/statements");
    fireEvent.click(await screen.findByRole("link", { name: "Xem và chốt" }));
    const dlg = await openedDetail("Bảng kê COD", "Viettel Post — Kho chính · 08/11–14/11");
    expectOnList(router, dlg, "/cod/statements", `?bk=${S_MATCHED}`);
    await closeDetail(dlg);
    expect(router.state.location.search).toBe("");
  });

  it("Quay lại của trình duyệt khi hộp mở: đóng hộp, vẫn ở danh sách", async () => {
    const { router } = renderAt("/cod/statements");
    fireEvent.click(await screen.findByRole("link", { name: "Xem và chốt" }));
    await screen.findByRole("dialog", { name: "Bảng kê COD" });
    await backCloses(router);
    expect(router.state.location.pathname).toBe("/cod/statements");
  });

  it("vào thẳng ?bk=<id> mở đúng hộp; đổi nhóm dòng trong hộp giữ ?bk=", async () => {
    const { router } = renderAt(`/cod/statements?bk=${S_MATCHED}`);
    const dlg = await openedDetail("Bảng kê COD", "Viettel Post — Kho chính · 08/11–14/11");
    const tabs = within(dlg).getAllByRole("tab");
    const other = tabs.find((t) => t.getAttribute("aria-selected") !== "true");
    if (other === undefined) throw new Error("thiếu nhóm dòng thứ hai");
    fireEvent.click(other);
    await waitFor(() => {
      expect(other.getAttribute("aria-selected")).toBe("true");
    });
    expect(router.state.location.search).toBe(`?bk=${S_MATCHED}`);
    expect(screen.getByRole("dialog", { name: "Bảng kê COD" })).toBeTruthy();
  });

  it("link cũ /cod/statements/:id vẫn là trang riêng, không có hộp", async () => {
    renderAt(`/cod/statements/${S_MATCHED}`);
    expect(
      await screen.findByRole("heading", { name: "Viettel Post — Kho chính · 08/11–14/11", level: 1 }),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
