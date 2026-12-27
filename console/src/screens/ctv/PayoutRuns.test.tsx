// @vitest-environment jsdom
// Trả tiền CTV: bấm hai lần, rớt mạng, máy chủ bận đều chỉ ra một lần ghi; số trên màn là số máy chủ trả; số tài khoản
// trong tệp xuất không nằm lại đâu. Máy chủ là bản giả của dev:gia.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CTV_ROWS, ctvGia } from "../../../qa/fakeCtv";
import { ME } from "../../../qa/fakeKyChi";
import type { PayoutRun, PayoutRunDetail } from "../../api";
import { emptyWrites, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { endedMonths } from "./payoutRules";
import { screens } from "./route";

const PERMS = [
  "affiliate.read",
  "affiliate.payout.prepare",
  "affiliate.payout.approve",
  "affiliate.payout_profile.read",
];
let step = 0;
let fake: WriteQueue & { attempts: { path: string; key: string | null }[]; dropNext: number };

/** Gọi thẳng máy chủ giả, để dựng tình huống. */
function call(method: string, path: string, body: Record<string, unknown> = {}, thu = "") {
  const url = new URL(`http://gia/api/v1${path}`);
  const a = ctvGia(method, url, body, `dung-${String(++step)}`, `http://gia/ctv/ky-chi?thu=${thu}`);
  if (a === undefined) throw new Error(path);
  return a;
}
const runsNow = () => (call("GET", "/affiliate-payout-runs").body as { items: PayoutRun[] }).items;
const detailOf = (id: string) => call("GET", `/affiliate-payout-runs/${id}`).body as PayoutRunDetail;
const runOf = (ok: (r: PayoutRun) => boolean) => {
  const r = runsNow().find(ok);
  if (r === undefined) throw new Error("dữ liệu giả thiếu kỳ cần");
  return r;
};
/** Kỳ thật đã duyệt, còn khoản chờ chuyển. */
function approvedRun(): PayoutRunDetail {
  const open = runsNow().find((r) => r.kind === "real" && r.status === "approved");
  if (open !== undefined) return detailOf(open.id);
  const draft = runsNow().find((r) => r.kind === "real" && r.status === "draft");
  if (draft !== undefined)
    return call("POST", `/affiliate-payout-runs/${draft.id}/approve`, { version: draft.version }, "mot-nguoi")
      .body as PayoutRunDetail;
  const last = endedMonths(Date.now())[0];
  const { run } = call("POST", "/affiliate-payout-runs", { period: last, kind: "real" }).body as PayoutRunDetail;
  return call("POST", `/affiliate-payout-runs/${run.id}/approve`, { version: run.version }, "mot-nguoi")
    .body as PayoutRunDetail;
}
const waiting = (d: PayoutRunDetail) => {
  const p = d.payouts.find((x) => x.status === "approved");
  if (p === undefined) throw new Error("hết khoản chờ chuyển");
  return p;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(
  path: string,
  o: { perms?: readonly string[]; thu?: string; edit?: (path: string, body: unknown) => unknown } = {},
) {
  const referer = `http://gia/ctv/ky-chi?thu=${o.thu ?? ""}`;
  const ask = (method: string, url: string, body: Record<string, unknown>, key?: string) => {
    const a = ctvGia(method, new URL(url, "http://gia"), body, key, referer);
    if (a === undefined) return reply({ error: "not_found", request_id: "t" }, 404);
    if (a.raw !== undefined) return new Response(a.raw, { status: a.status, headers: a.headers ?? {} });
    return reply(o.edit === undefined ? a.body : o.edit(url, a.body), a.status);
  };
  fake = stubApi(
    { ...emptyWrites(), attempts: [], dropNext: 0 },
    (_, p, q) =>
      p === "/api/v1/me"
        ? reply({
            userId: ME,
            email: "a@elimaz.vn",
            grants: (o.perms ?? PERMS).map((permission) => ({ permission, scope: { type: "all", id: "" } })),
          })
        : ask("GET", `${p}?${q.toString()}`, {}),
    (f, p, body) => ask("POST", p, body, f.writes.at(-1)?.key ?? undefined),
  );
  return renderScreens(screens, path);
}

const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>("button", { name });
async function openPaid(d: PayoutRunDetail, reference: string) {
  const p = waiting(d);
  const opener = await button(`Ghi đã trả ${p.affiliateCode}`);
  await waitFor(() => {
    expect(opener.disabled).toBe(false);
  });
  fireEvent.click(opener);
  const box = await screen.findByRole("dialog", { name: "Ghi đã trả" });
  fireEvent.change(within(box).getByLabelText(/^Mã giao dịch/u), { target: { value: reference } });
  return { p, box, confirm: within(box).getByRole<HTMLButtonElement>("button", { name: "Ghi đã trả" }) };
}
const paidEntries = (affiliateId: string) =>
  CTV_ROWS.find((r) => r.affiliate.id === affiliateId)?.ledger.filter((e) => e.kind === "payout").length ?? 0;

// Chạy trước: dùng kỳ nháp có sẵn, các bài sau tự lập kỳ mới từ tiền quay về.
describe("duyệt rồi hủy", () => {
  const ready = async (name: string) => {
    let hit: HTMLButtonElement | undefined;
    await waitFor(() => {
      hit = screen.getAllByRole<HTMLButtonElement>("button", { name }).find((b) => !b.disabled);
      expect(hit).toBeDefined();
    });
    if (hit !== undefined) fireEvent.click(hit);
  };

  it("có hàng hoàn sau khi lập: không duyệt được, nhắc Làm mới; làm mới rồi thì duyệt được", async () => {
    const draft = runOf((r) => r.kind === "real" && r.status === "draft");
    open(`/ctv/ky-chi?ky=${draft.id}`, { thu: "hoan,mot-nguoi" });
    await ready("Duyệt");
    const box = await screen.findByRole("dialog", { name: "Duyệt kỳ chi?" });
    expect(box.textContent).toContain(draft.netTotal.toLocaleString("vi-VN"));
    fireEvent.click(within(box).getByRole("button", { name: "Duyệt" }));
    await within(box).findByText(/bấm Làm mới rồi duyệt lại/u);
    expect(detailOf(draft.id).run.status).toBe("draft");
    fireEvent.click(within(box).getByRole("button", { name: "Hủy" }));
    await ready("Làm mới");
    await waitFor(() => {
      expect(detailOf(draft.id).run.version).toBe(draft.version + 1);
    });
    await ready("Duyệt");
    const again = await screen.findByRole("dialog", { name: "Duyệt kỳ chi?" });
    const confirm = within(again).getByRole("button", { name: "Duyệt" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(detailOf(draft.id).run.status).toBe("approved");
    });
    expect(fake.attempts.filter((a) => a.path.endsWith("/approve"))).toHaveLength(2);
  });

  it("hủy kỳ đã duyệt: khoản chuyển lỗi ở lại cùng lý do, khoản khác quay về số dư", async () => {
    const { run, payouts } = detailOf(runOf((r) => r.kind === "real" && r.status === "approved").id);
    const lost = waiting({ run, payouts });
    call("POST", `/affiliate-payouts/${lost.id}/failed`, { version: lost.version, reason: "Tài khoản đã khóa" });
    open(`/ctv/ky-chi?ky=${run.id}`);
    const more = await screen.findAllByRole("button", { name: "Thao tác" });
    if (more[0] !== undefined) fireEvent.keyDown(more[0], { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Hủy kỳ" }));
    const box = await screen.findByRole("dialog", { name: /^Hủy kỳ chi/u });
    expect(within(box).getByText(/chuyển lỗi vẫn giữ lại trong kỳ này cùng lý do/u)).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: "Hủy kỳ" }));
    expect(await screen.findByText(/^Kỳ đã hủy/u)).toBeTruthy();
    expect(screen.getByText("Tài khoản đã khóa")).toBeTruthy();
    expect(detailOf(run.id).payouts.map((p) => p.id)).toEqual([lost.id]);
  });
});

describe("Ghi đã trả", () => {
  it("bấm liên tiếp nhiều lần: một yêu cầu, một khóa, một bút toán; đang ghi thì khóa hết", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`);
    const { p, box, confirm } = await openPaid(d, "FT0001");
    const before = paidEntries(p.affiliateId);
    let release: () => void = vi.fn();
    fake.hold = new Promise<void>((r) => (release = r));
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(confirm.disabled).toBe(true);
    });
    expect(within(box).getByLabelText<HTMLInputElement>(/^Mã giao dịch/u).disabled).toBe(true);
    expect(within(box).getByRole<HTMLButtonElement>("button", { name: "Hủy" }).disabled).toBe(true);
    // Esc khi đang ghi: hộp vẫn còn.
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Ghi đã trả" })).toBeTruthy();
    for (const b of document.querySelectorAll<HTMLButtonElement>('button[aria-label^="Ghi đã trả "]'))
      expect(b.disabled).toBe(true);
    release();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Ghi đã trả" })).toBeNull();
    });
    fireEvent.click(confirm);
    expect(fake.attempts).toHaveLength(1);
    expect(fake.attempts[0]?.key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(paidEntries(p.affiliateId)).toBe(before + 1);
    // Dòng đã trả không còn nút nào để ghi lần nữa.
    expect(screen.queryByRole("button", { name: `Ghi đã trả ${p.affiliateCode}` })).toBeNull();
    expect(screen.queryByRole("button", { name: `Chuyển lỗi ${p.affiliateCode}` })).toBeNull();
  });

  it("rớt mạng rồi tự gửi lại: cùng một khóa, cùng nội dung, một bút toán", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`);
    const { p, confirm } = await openPaid(d, "FT0002");
    const before = paidEntries(p.affiliateId);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fake.dropNext = 2;
    fireEvent.click(confirm);
    await vi.advanceTimersByTimeAsync(3_000);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Ghi đã trả" })).toBeNull();
    });
    expect(fake.attempts).toHaveLength(3);
    expect(new Set(fake.attempts.map((a) => a.key)).size).toBe(1);
    expect(paidEntries(p.affiliateId)).toBe(before + 1);
  });

  it("máy chủ đã ghi nhưng trả lỗi 500: bấm lại dùng khóa cũ hoặc đã khóa nút, không ghi hai lần", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`);
    const { p, box, confirm } = await openPaid(d, "FT0003");
    const before = paidEntries(p.affiliateId);
    // Lần đầu ghi xong ở máy chủ rồi mới hỏng câu trả lời.
    const real = globalThis.fetch;
    let broken = false;
    vi.stubGlobal("fetch", async (req: Request) => {
      const res = await real(req);
      if (req.method !== "POST" || broken) return res;
      broken = true;
      return reply({ error: "internal", request_id: "t" }, 500);
    });
    fireEvent.click(confirm);
    await within(box).findByText(/đã được ghi "Đã trả"/u);
    expect(within(box).getByRole<HTMLButtonElement>("button", { name: "Ghi đã trả" }).disabled).toBe(true);
    fireEvent.click(confirm);
    expect(fake.attempts).toHaveLength(1);
    expect(paidEntries(p.affiliateId)).toBe(before + 1);
  });

  it("lỗi chưa rõ kết quả mà khoản vẫn chờ: bấm lại giữ nguyên khóa", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`);
    const { confirm } = await openPaid(d, "FT0004");
    fake.replies.push({ status: 500, body: { error: "internal", request_id: "t" } });
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(fake.attempts).toHaveLength(1);
      expect(confirm.disabled).toBe(false);
    });
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Ghi đã trả" })).toBeNull();
    });
    expect(fake.attempts).toHaveLength(2);
    expect(fake.attempts[1]?.key).toBe(fake.attempts[0]?.key);
  });

  it("thiếu mã giao dịch: báo dưới ô, không gửi", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`);
    const { confirm } = await openPaid(d, "  ");
    fireEvent.click(confirm);
    expect(await screen.findByText("Nhập mã giao dịch của ngân hàng")).toBeTruthy();
    expect(fake.attempts).toHaveLength(0);
  });
});

describe("Chuyển lỗi", () => {
  it("bấm hai lần: một yêu cầu; lý do 500 chữ có dấu vẫn nhận; dòng xuống nhóm lỗi kèm lý do", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`);
    const p = waiting(d);
    const opener = await button(`Chuyển lỗi ${p.affiliateCode}`);
    await waitFor(() => {
      expect(opener.disabled).toBe(false);
    });
    fireEvent.click(opener);
    const box = await screen.findByRole("dialog", { name: "Ghi chuyển lỗi?" });
    const reason = "ế".repeat(500);
    fireEvent.change(within(box).getByLabelText(/^Lý do/u), { target: { value: reason } });
    const confirm = within(box).getByRole("button", { name: "Chuyển lỗi" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByText(/^Chuyển khoản lỗi/u)).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Ghi chuyển lỗi?" })).toBeNull();
    });
    expect(screen.getByText(reason)).toBeTruthy();
    expect(fake.attempts).toHaveLength(1);
  });
});

describe("số trên màn", () => {
  it("ba tổng của bản giả: chỉ khoản nháp, đã duyệt, đã trả; Tổng trừ Thuế bằng Thực nhận", () => {
    const seen = new Set<string>();
    let taxed = 0;
    for (const { id } of runsNow()) {
      const { run, payouts } = detailOf(id);
      const pay = payouts.filter((p) => ["draft", "approved", "paid"].includes(p.status));
      for (const p of payouts) seen.add(p.status);
      const sum = (of: (p: (typeof pay)[number]) => number) => pay.reduce((n, p) => n + of(p), 0);
      expect([run.grossTotal, run.taxTotal, run.netTotal]).toEqual([
        sum((p) => p.gross),
        sum((p) => p.taxWithheld),
        sum((p) => p.net),
      ]);
      expect((run.grossTotal ?? 0) - (run.taxTotal ?? 0)).toBe(run.netTotal);
      expect(runsNow().find((r) => r.id === id)).toMatchObject({ grossTotal: run.grossTotal, taxTotal: run.taxTotal });
      taxed += run.taxTotal ?? 0;
    }
    expect(taxed).toBeGreaterThan(0);
    for (const s of ["blocked", "carried", "failed"]) expect(seen).toContain(s);
  });

  it("máy chủ chưa trả tổng và thuế: chỉ hiện Thực nhận, không có 0đ giả", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`, {
      edit: (path, body) => {
        if (!path.includes(d.run.id)) return body;
        const run: Partial<PayoutRun> = { ...d.run };
        delete run.grossTotal;
        delete run.taxTotal;
        return { ...d, run };
      },
    });
    const footer = (await screen.findByText(/^Tổng cộng/u)).closest("tr");
    expect(footer?.textContent.match(/đ/gu)).toHaveLength(1);
    expect(footer?.textContent).toContain(d.run.netTotal.toLocaleString("vi-VN"));
  });

  it("ba tổng, số khoản, đã trả là số máy chủ trả, không tự cộng lại", async () => {
    const d = approvedRun();
    const odd = { grossTotal: 8_111_222, taxTotal: 456_901, netTotal: 7_654_321, payable: 77, paidCount: 33 };
    open(`/ctv/ky-chi?ky=${d.run.id}`, {
      edit: (path, body) =>
        path.includes(d.run.id) && typeof body === "object" && body !== null && "run" in body
          ? { ...body, run: { ...d.run, ...odd } }
          : body,
    });
    const footer = (await screen.findByText("Tổng cộng 77 khoản")).closest("tr");
    const numbers = [...(footer?.cells ?? [])].slice(1).map((c) => c.textContent.replace(/\D/gu, ""));
    expect(numbers.filter((x) => x !== "")).toEqual(["8111222", "456901", "7654321"]);
    expect(screen.getByText("Đã trả 33/77")).toBeTruthy();
  });
});

describe("tệp chuyển khoản", () => {
  it("báo ghi nhật ký trước khi tải, bấm hai lần tải một; số tài khoản đầy đủ không nằm lại đâu", async () => {
    const d = approvedRun();
    const view = open(`/ctv/ky-chi?ky=${d.run.id}`);
    const files: unknown[] = [];
    const revoked: string[] = [];
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (f: unknown) => `blob:${String(files.push(f))}`,
        revokeObjectURL: (u: string) => void revoked.push(u),
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const opener = await screen.findAllByRole<HTMLButtonElement>("button", { name: "Xuất bảng chuyển khoản" });
    await waitFor(() => {
      expect(opener[0]?.disabled).toBe(false);
    });
    if (opener[0] !== undefined) fireEvent.click(opener[0]);
    const box = await screen.findByRole("dialog", { name: "Xuất bảng chuyển khoản" });
    expect(within(box).getByText(/được ghi nhật ký/u)).toBeTruthy();
    expect(files).toHaveLength(0);
    const go = within(box).getByRole("button", { name: "Tải tệp Excel" });
    fireEvent.click(go);
    fireEvent.click(go);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Xuất bảng chuyển khoản" })).toBeNull();
    });
    expect(files).toHaveLength(1);
    expect(revoked).toEqual(["blob:1"]);
    const all = JSON.stringify([
      document.documentElement.outerHTML,
      view.qc
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state]),
      view.router.state.location,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]);
    for (const p of d.payouts) {
      const full = CTV_ROWS.find((r) => r.affiliate.id === p.affiliateId)?.profile?.bankAccount;
      if (full !== undefined) expect(all.includes(full)).toBe(false);
    }
  });
});

describe("quyền và khóa", () => {
  it("chỉ có quyền xem: không nút nào ngoài Đóng", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`, { perms: ["affiliate.read"] });
    await screen.findByText(/^Tổng cộng/u);
    const box = screen.getByRole("dialog", { name: "Kỳ chi" });
    expect(
      within(box)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Đóng"]);
  });

  it("sổ lệch: mọi nút chi khóa, có link Đối soát", async () => {
    const d = approvedRun();
    open(`/ctv/ky-chi?ky=${d.run.id}`, { thu: "lech" });
    const box = await screen.findByRole("dialog", { name: "Kỳ chi" });
    const link = await within(box).findByRole("link", { name: "Sang Đối soát" });
    expect(link.getAttribute("href")).toBe("/ctv/cai-dat?tab=doi-soat");
    const pay = within(box).getAllByRole<HTMLButtonElement>("button", { name: /^(Ghi đã trả|Chuyển lỗi|Xuất)/u });
    expect(pay.length).toBeGreaterThan(2);
    for (const b of pay) expect(b.disabled).toBe(true);
  });

  it("người lập thấy Duyệt khóa kèm lý do", async () => {
    const period = "2026-05";
    const made = call("POST", "/affiliate-payout-runs", { period, kind: "real" });
    expect(made.status).toBe(201);
    const { run } = made.body as PayoutRunDetail;
    open(`/ctv/ky-chi?ky=${run.id}`, {
      edit: (path, body) =>
        path.includes(run.id) && typeof body === "object" && body !== null && "run" in body
          ? { ...body, run: { ...run, payable: 3 } }
          : body,
    });
    expect(await screen.findByText("Chưa duyệt được. Người duyệt phải khác người lập.")).toBeTruthy();
    for (const b of screen.getAllByRole<HTMLButtonElement>("button", { name: "Duyệt" })) expect(b.disabled).toBe(true);
  });
});
