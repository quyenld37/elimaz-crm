// @vitest-environment jsdom
// Số CCCD, mã số thuế, số tài khoản đầy đủ không được ở lại sau khi đóng: DOM, bộ đệm TanStack Query, đường link, bộ
// nhớ trình duyệt. Máy chủ là bản giả của dev:gia; mọi số đều bịa.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CTV_ROWS, ctvGia, type FakeCtvRow } from "../../../qa/fakeCtv";
import type { Grant } from "../../api";
import { emptyWrites, meReply, renderScreens, reply, stubApi, type WriteQueue } from "../../app/screenTestkit";
import { screens } from "./route";

const NEW = { idNumber: "000111222333", taxCode: "0001112224", bankAccount: "00099988877766" };
const ALL = ["affiliate.read", "affiliate.manage", "affiliate.payout.approve", "affiliate.payout_profile.read"];

const rowOf = (ok: (r: FakeCtvRow) => boolean) => {
  const r = CTV_ROWS.find((x) => x.affiliate.erasedAt === undefined && x.affiliate.status === "active" && ok(x));
  if (r === undefined) throw new Error("dữ liệu giả thiếu dòng cần");
  return r;
};
const secretsOf = (r: FakeCtvRow) => {
  if (r.profile === null) throw new Error("chưa có hồ sơ nhận tiền");
  return [r.profile.idNumber, r.profile.taxCode, r.profile.bankAccount];
};

let fake: WriteQueue;
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

function open(r: FakeCtvRow, tab = "nhan-tien", perms: readonly string[] = ALL) {
  const grants: Grant[] = perms.map((permission) => ({ permission, scope: { type: "all", id: "" } }));
  const ask = (method: string, url: URL, body: Record<string, unknown>) => {
    const a = ctvGia(method, url, body);
    return a === undefined ? reply({ error: "not_found", request_id: "t" }, 404) : reply(a.body, a.status);
  };
  fake = stubApi(
    emptyWrites(),
    (_, path, q) =>
      path === "/api/v1/me" ? meReply(grants) : ask("GET", new URL(`${path}?${q.toString()}`, "http://gia"), {}),
    (f, path, body) => ask(f.writes.at(-1)?.method ?? "", new URL(path, "http://gia"), body),
  );
  return renderScreens(screens, `/ctv?ctv=${r.affiliate.id}&the=${tab}`);
}

/** Mọi nơi một số có thể còn nằm lại. */
function traces({ qc, router }: ReturnType<typeof open>): string {
  return JSON.stringify([
    document.documentElement.outerHTML,
    [...document.querySelectorAll("input, textarea")].map((e) => ("value" in e ? e.value : "")),
    qc
      .getQueryCache()
      .getAll()
      .map((q) => [q.queryKey, q.state]),
    qc
      .getMutationCache()
      .getAll()
      .map((m) => [m.options.mutationKey, m.state]),
    router.state.location,
    window.location.href,
    document.title,
    Object.entries(localStorage),
    Object.entries(sessionStorage),
  ]);
}
function expectGone(view: ReturnType<typeof open>, secrets: readonly string[]) {
  const all = traces(view);
  for (const s of secrets) expect(all.includes(s)).toBe(false);
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string, box: HTMLElement) => fireEvent.click(within(box).getByRole("button", { name }));

/** Mở hộp, bấm xem, chờ số đầy đủ hiện ra. */
async function reveal(r: FakeCtvRow) {
  fireEvent.click(await screen.findByRole("button", { name: "Xem đầy đủ" }));
  const box = await screen.findByRole("dialog", { name: "Xem số đầy đủ" });
  press("Xem đầy đủ", box);
  const [id = "", , bank = ""] = secretsOf(r);
  await within(box).findByText(id);
  expect(within(box).getByText(bank)).toBeTruthy();
  return box;
}

describe("Xem số đầy đủ", () => {
  const r = rowOf((x) => x.profile !== null && x.profile.taxCode !== x.profile.idNumber);

  it("mở hộp chưa gọi máy chủ; đang hiện thì chỉ có trên màn, không vào bộ đệm hay link", async () => {
    open(r);
    fireEvent.click(await screen.findByRole("button", { name: "Xem đầy đủ" }));
    await screen.findByText(/được ghi nhật ký/u);
    expect(fake.writes).toHaveLength(0);
    cleanup();

    const again = open(r);
    await reveal(r);
    expect(fake.writes).toHaveLength(1);
    const cached = JSON.stringify([
      again.qc
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state]),
      again.qc
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
      again.router.state.location,
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]);
    for (const s of secretsOf(r)) expect(cached.includes(s)).toBe(false);
  });

  it("đóng hộp là mất; mở lại phải bấm xem lại", async () => {
    const view = open(r);
    press("Đóng", await reveal(r));
    expectGone(view, secretsOf(r));
    fireEvent.click(button("Xem đầy đủ"));
    await screen.findByRole("dialog", { name: "Xem số đầy đủ" });
    expectGone(view, secretsOf(r));
  });

  it("đổi tab trong hồ sơ, đóng cả hồ sơ, sang hồ sơ khác đều mất", async () => {
    const other = rowOf((x) => x.profile !== null && x !== r);
    for (const to of [`/ctv?ctv=${r.affiliate.id}`, "/ctv", `/ctv?ctv=${other.affiliate.id}&the=nhan-tien`]) {
      const view = open(other);
      await screen.findByRole("button", { name: "Xem đầy đủ" });
      await act(() => view.router.navigate(`/ctv?ctv=${r.affiliate.id}&the=nhan-tien`));
      await screen.findByRole("heading", { name: r.affiliate.fullName });
      await reveal(r);
      await act(() => view.router.navigate(to));
      await waitFor(() => {
        expectGone(view, secretsOf(r));
      });
      expect(screen.queryByRole("dialog", { name: "Xem số đầy đủ" })).toBeNull();
      cleanup();
    }
  });

  it("hết 60 giây tự đóng", async () => {
    const view = open(r);
    await screen.findByRole("button", { name: "Xem đầy đủ" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await reveal(r);
    // Bản Async nhường cho React đặt xong bộ đếm; tua một mạch thì máy bận là test đỏ oan.
    await act(() => vi.advanceTimersByTimeAsync(55_000));
    expect(traces(view)).toContain(secretsOf(r)[0]);
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(screen.queryByRole("dialog", { name: "Xem số đầy đủ" })).toBeNull();
    expectGone(view, secretsOf(r));
  });

  it("đóng hồ sơ khi máy chủ chưa trả lời: số về sau không hiện, không lưu", async () => {
    const view = open(r);
    let release: () => void = vi.fn();
    fake.hold = new Promise((done) => {
      release = done;
    });
    fireEvent.click(await screen.findByRole("button", { name: "Xem đầy đủ" }));
    press("Xem đầy đủ", await screen.findByRole("dialog", { name: "Xem số đầy đủ" }));
    await waitFor(() => {
      expect(fake.writes).toHaveLength(1);
    });
    await act(() => view.router.navigate("/ctv"));
    await act(async () => {
      release();
      await new Promise((done) => setTimeout(done, 50));
    });
    expectGone(view, secretsOf(r));
  });
});

describe("Form nhập", () => {
  const field = (name: RegExp) => screen.getByLabelText<HTMLInputElement>(name);
  const type = (name: RegExp, value: string) => fireEvent.change(field(name), { target: { value } });
  async function fill() {
    await screen.findByRole("dialog", { name: /thông tin nhận tiền/iu });
    type(/^Số CCCD/u, NEW.idNumber);
    type(/^Mã số thuế/u, NEW.taxCode);
    type(/^Số tài khoản/u, NEW.bankAccount);
    type(/^Tên chủ tài khoản/u, "NGUOI THU");
  }

  it("đóng form không lưu: các ô về trống, không còn số ở đâu", async () => {
    const view = open(rowOf((x) => x.profile === null));
    fireEvent.click(await screen.findByRole("button", { name: "Nhập thông tin" }));
    await fill();
    expect(field(/^Số CCCD/u).autocomplete).toBe("off");
    expect(field(/^Số tài khoản/u).autocomplete).toBe("off");
    fireEvent.click(button("Hủy"));
    fireEvent.click(await screen.findByRole("button", { name: "Thoát không lưu" }));
    expectGone(view, Object.values(NEW));
    fireEvent.click(button("Nhập thông tin"));
    await screen.findByRole("dialog", { name: /thông tin nhận tiền/iu });
    for (const n of [/^Số CCCD/u, /^Mã số thuế/u, /^Ngân hàng/u, /^Số tài khoản/u, /^Tên chủ tài khoản/u])
      expect(field(n).value).toBe("");
  });

  it("sai định dạng: báo dưới ô, không gửi, câu báo không lặp lại số", async () => {
    open(rowOf((x) => x.profile === null));
    fireEvent.click(await screen.findByRole("button", { name: "Nhập thông tin" }));
    await fill();
    type(/^Số CCCD/u, "00011122233");
    fireEvent.click(button("Lưu"));
    expect(screen.getByText(/12 số/u)).toBeTruthy();
    expect(document.body.textContent.includes("00011122233")).toBe(false);
    expect(fake.writes).toHaveLength(0);
  });

  it("sửa hồ sơ đã duyệt: số cũ không điền sẵn; lưu xong về Chờ duyệt và không còn số đầy đủ", async () => {
    const r = rowOf((x) => x.profile?.verified === true);
    const view = open(r);
    await screen.findByText("Đã duyệt");
    fireEvent.click(button("Sửa"));
    await screen.findByRole("dialog", { name: /thông tin nhận tiền/iu });
    expect(field(/^Số CCCD/u).value + field(/^Mã số thuế/u).value + field(/^Số tài khoản/u).value).toBe("");
    await fill();
    fireEvent.click(button("Lưu"));
    await screen.findByText("Chờ duyệt", { selector: "[data-payout-status] *" });
    expect(fake.writes[0]?.body).toMatchObject(NEW);
    expect(fake.writes[0]?.path.includes(NEW.bankAccount)).toBe(false);
    expectGone(view, Object.values(NEW));
  });
});

describe("Duyệt và quyền", () => {
  const differs = rowOf((x) => x.profile !== null && !x.profile.verified && !x.profile.holderMatches);

  it("tên chủ tài khoản khác tên CTV: phải ghi lý do mới duyệt được", async () => {
    open(differs);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt thông tin" }));
    const box = await screen.findByRole("dialog", { name: "Duyệt thông tin nhận tiền" });
    press("Duyệt", box);
    expect(fake.writes).toHaveLength(0);
    fireEvent.change(within(box).getByLabelText(/^Lý do/u), { target: { value: "Tài khoản của mẹ, đã gọi hỏi" } });
    press("Duyệt", box);
    await screen.findByText("Đã duyệt", { selector: "[data-payout-status] *" });
    expect(fake.writes).toHaveLength(1);
  });

  it("chỉ có quyền xem: không có nút nào, vẫn thấy 4 số cuối", async () => {
    const r = rowOf((x) => x.profile !== null && x.profile.taxCode !== x.profile.idNumber);
    open(r, "nhan-tien", ["affiliate.read"]);
    await screen.findByText(new RegExp(`${secretsOf(r)[2]?.slice(-4) ?? "?"}$`, "u"));
    for (const name of ["Xem đầy đủ", "Sửa", "Duyệt thông tin"])
      expect(screen.queryByRole("button", { name })).toBeNull();
  });
});
