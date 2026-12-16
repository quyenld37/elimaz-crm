// @vitest-environment jsdom
// Kênh kết nối (kế hoạch M4 Task 178 Step 1; mockup ket-noi-page.html trạng thái A, C; HV32, HV34–HV38; HT15).
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderScreens } from "../../app/screenTestkit";
import { TEXT_BAD_AUTHORIZE_URL, TEXT_BAD_ZALO_URL, TEXT_ZALO_DENIED } from "./ChannelsPage";
import { P1, P2, account, newFake, stubDialog, stubKenh, type KenhFake } from "./kenhTestkit";
import { screens } from "./route";

let fake: KenhFake;
let assign: ReturnType<typeof vi.fn>;
const realLocation = window.location;

beforeEach(() => {
  stubDialog();
  fake = stubKenh(newFake());
  assign = vi.fn();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      href: realLocation.href,
      origin: realLocation.origin,
      pathname: realLocation.pathname,
      search: "",
      hash: "",
      assign,
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

const renderPage = () => renderScreens(screens, "/settings/channels");
const row = async (name: string) => {
  const b = await screen.findByText(name, { selector: "b" });
  const r = b.closest(".chrow");
  if (!(r instanceof HTMLElement)) throw new Error("không thấy dòng");
  return r;
};
/** Mở khung Chi tiết bên phải của Page (HV3): công tắc, kiểm tra, ngắt nằm ở đó. */
const detail = async (name: string) => {
  const r = await row(name);
  fireEvent.click(within(r).getByRole("button", { name: `Chi tiết ${name}` }));
  return screen.getByRole("dialog", { name });
};

describe("danh sách tài khoản kênh", () => {
  it("dòng Page gọn (HV3): ảnh/chữ viết tắt, tên, trạng thái, một dòng tóm tắt, nút Chi tiết; không công tắc, không chữ webhook", async () => {
    renderPage();
    const r = await row("ELIMAZ");
    expect(within(r).getByRole("img", { name: "ELIMAZ" }).textContent).toBe("E");
    // zalo-0412 (chủ shop chốt 04/12): dòng bình thường không còn chip "Đang hoạt động", chỉ chip khi có vấn đề.
    expect(within(r).queryByText("Đang hoạt động")).toBeNull();
    expect(within(r).getByText("Chỉ xem")).toBeTruthy();
    expect(within(r).getByText("Facebook Page · nhắn tin, comment, Live")).toBeTruthy();
    expect(within(r).getByRole("button", { name: "Chi tiết ELIMAZ" })).toBeTruthy();
    expect(within(r).queryByRole("switch")).toBeNull();
    expect(within(r).queryByText(/Webhook|trường/)).toBeNull();
    expect(within(r).queryByRole("button", { name: /Kiểm tra|Ngắt/ })).toBeNull();
  });

  it("có pictureUrl thì vẽ ảnh Page; ảnh lỗi thì lùi về chữ viết tắt", async () => {
    fake.channels = [account({ pictureUrl: "https://scontent.example/p.jpg" })];
    renderPage();
    const r = await row("ELIMAZ");
    const img = within(r).getByRole("img", { name: "ELIMAZ" });
    expect(img.tagName).toBe("IMG");
    expect(img.getAttribute("src")).toBe("https://scontent.example/p.jpg");
    fireEvent.error(img);
    expect(within(r).getByRole("img", { name: "ELIMAZ" }).textContent).toBe("E");
  });

  it("Chi tiết mở khung bên phải: Page ID, tính năng, lần kiểm, webhook", async () => {
    renderPage();
    const d = await detail("ELIMAZ");
    expect(within(d).getByText("Facebook Page · Page ID 256660660862565")).toBeTruthy();
    for (const f of ["Tin nhắn", "Comment", "Live", "Nhắn riêng comment", "Ẩn comment", "Nút trả lời nhanh"]) {
      expect(within(d).getByText(`✓ ${f}`)).toBeTruthy();
    }
    expect(within(d).getByText("Đã đăng ký 11/11 trường")).toBeTruthy();
    expect(within(d).getByText(/mã truy cập còn hiệu lực · đủ quyền/)).toBeTruthy();
  });

  it("L8: Page mất quyền → thanh đỏ đầu trang chỉ báo; nút Kết nối lại duy nhất nằm trên dòng Page", async () => {
    fake.channels = [account({ status: "degraded", statusReason: "token_invalid", name: "ELIMAZ Sale", id: P2 })];
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://www.facebook.com/v23.0/dialog/oauth?state=s" } });
    renderPage();
    await screen.findByText("1 Page mất quyền: ELIMAZ Sale.");
    // Điểm 6 (ux-0312): khung báo không lặp nút; chỉ còn nút trên dòng Page.
    const btns = screen.getAllByRole("button", { name: "Kết nối lại" });
    expect(btns).toHaveLength(1);
    const [rowBtn] = btns;
    if (rowBtn === undefined) throw new Error("thiếu nút Kết nối lại");
    fireEvent.click(rowBtn);
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://www.facebook.com/v23.0/dialog/oauth?state=s");
    });
  });

  it("L8: nhiều Page mất quyền → thanh đỏ ghi 3 tên (mỗi tên cắt ở 40 ký tự) và 'và N Page khác'", async () => {
    const long = "Đ".repeat(60);
    fake.channels = ["A", "B", long, "D", "E"].map((name, i) =>
      account({ status: "degraded", statusReason: "token_invalid", name, id: `p${String(i)}` }),
    );
    renderPage();
    await screen.findByText(`5 Page mất quyền: A, B, ${"Đ".repeat(39)}… và 2 Page khác.`);
  });

  it("Page mất quyền (HT15): chip đỏ, hộp đỏ nói tin vẫn được nhận, nút chính Kết nối lại mở Facebook cùng tab", async () => {
    fake.channels = [account({ status: "degraded", statusReason: "token_invalid", name: "ELIMAZ Sale", id: P2 })];
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://www.facebook.com/v23.0/dialog/oauth?state=s" } });
    renderPage();
    const r = await row("ELIMAZ Sale");
    expect(within(r).getByText("Mất quyền")).toBeTruthy();
    expect(within(r).getByText("Cần quản trị Page kết nối lại")).toBeTruthy();
    const d = await detail("ELIMAZ Sale");
    const box = within(d).getByRole("alert");
    expect(box.textContent).toContain("Mã truy cập không còn hiệu lực");
    expect(box.textContent).toContain("CRM vẫn nhận và lưu tin, comment mới nhưng không gửi được");
    // Page lỗi giữ nút Kết nối lại ở ngoài (HV3).
    fireEvent.click(within(r).getByRole("button", { name: "Kết nối lại", hidden: true }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://www.facebook.com/v23.0/dialog/oauth?state=s");
    });
    expect(fake.writes[0]?.path).toBe("/api/v1/channels/facebook/oauth/start");
  });

  it("Page đã ngắt: chip Đã ngắt, chỉ có Kết nối lại (không công tắc)", async () => {
    fake.channels = [account({ status: "disconnected" })];
    renderPage();
    const r = await row("ELIMAZ");
    expect(within(r).getByText("Đã ngắt")).toBeTruthy();
    expect(within(r).getByRole("button", { name: "Kết nối lại" })).toBeTruthy();
    const d = await detail("ELIMAZ");
    expect(within(d).queryByRole("switch")).toBeNull();
  });

  it("chưa có tài khoản → ô trống nói cần quyền quản trị Page, có nút nối ngay trong ô", async () => {
    fake.channels = [];
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://www.facebook.com/dialog/oauth?x=2" } });
    renderPage();
    expect(await screen.findByText("Chưa nối kênh nào")).toBeTruthy();
    expect(screen.getByText(/Cần tài khoản Facebook là quản trị của Page/)).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "Kết nối Page Facebook" });
    expect(buttons).toHaveLength(2);
    const [, second] = buttons;
    if (second === undefined) throw new Error("thiếu nút trong ô trống");
    fireEvent.click(second);
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://www.facebook.com/dialog/oauth?x=2");
    });
  });
});

describe("Kết nối Page Facebook", () => {
  it("startFacebookOAuth rồi window.location.assign(authorizeUrl) (cùng tab)", async () => {
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://www.facebook.com/dialog/oauth?x=1" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Kết nối Page Facebook" }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://www.facebook.com/dialog/oauth?x=1");
    });
    expect(fake.writes[0]?.key).not.toBeNull();
  });

  it("lúc đang mở Facebook nút đổi chữ 'Đang mở Facebook…', khóa bấm lại", async () => {
    let release: () => void = () => undefined;
    fake.hold = new Promise((r) => {
      release = r;
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Kết nối Page Facebook" }));
    const busy = await screen.findByRole("button", { name: "Đang mở Facebook…" });
    expect(busy).toHaveProperty("disabled", true);
    release();
  });

  it("HV1: 'Kết nối bằng mã system user' không nổi ở đầu trang, chỉ nằm trong nút ⋯", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Kết nối Page Facebook" });
    expect(screen.queryByRole("button", { name: "Kết nối bằng mã system user" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thêm cách kết nối" }));
    expect(screen.getByRole("menuitem", { name: "Kết nối bằng mã system user" })).toBeTruthy();
  });

  it("vừa nối xong (state của lần chuyển trang): thanh 'Đã nối … · đang chỉ xem', dòng tô nhạt, Bật gửi thật mở hộp xác nhận", async () => {
    renderScreens(screens, "/settings/channels", [], { state: { connected: { id: P1, name: "ELIMAZ" } } });
    expect(await screen.findByText("Đã nối ELIMAZ · đang chỉ xem")).toBeTruthy();
    const r = await row("ELIMAZ");
    expect(r.className).toContain("is-fresh");
    fireEvent.click(screen.getByRole("button", { name: "Bật gửi thật" }));
    const dlg = screen.getByRole("dialog", { name: "Bật gửi thật cho Page ELIMAZ?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(screen.queryByText("Đã nối ELIMAZ · đang chỉ xem")).toBeNull();
  });

  it("địa chỉ không phải facebook.com → không chuyển trang, báo lỗi", async () => {
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://evil.example/oauth" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Kết nối Page Facebook" }));
    expect(await screen.findByText(TEXT_BAD_AUTHORIZE_URL)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("chế độ chỉ xem (MO03, HV34)", () => {
  it("tắt chỉ xem → hộp xác nhận đúng câu; Hủy → không gọi API", async () => {
    renderPage();
    const d = await detail("ELIMAZ");
    fireEvent.click(within(d).getByRole("switch", { name: /^Chỉ xem/ }));
    const dlg = screen.getByRole("dialog", { name: "Bật gửi thật cho Page ELIMAZ?" });
    expect(within(dlg).getByText("Khách sẽ nhận tin từ CRM.")).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy" }));
    expect(screen.queryByRole("dialog", { name: /Bật gửi thật/ })).toBeNull();
    expect(fake.writes).toHaveLength(0);
  });

  it("xác nhận → setChannelSendMode enabled kèm version; dòng thành Đang gửi thật", async () => {
    renderPage();
    const r = await row("ELIMAZ");
    const d = await detail("ELIMAZ");
    fireEvent.click(within(d).getByRole("switch", { name: /^Chỉ xem/ }));
    fake.channels = [account({ sendMode: "enabled", version: 4 })];
    fireEvent.click(
      within(screen.getByRole("dialog", { name: /Bật gửi thật/ })).getByRole("button", { name: "Bật gửi thật" }),
    );
    await waitFor(() => {
      expect(within(r).getByText("Đang gửi thật")).toBeTruthy();
    });
    expect(fake.writes[0]).toMatchObject({
      method: "PUT",
      path: "/api/v1/channels/0195f3b2-0000-7000-8000-0000000c0001/send-mode",
      body: { mode: "enabled", expectedVersion: 3 },
    });
  });

  it("bật lại chỉ xem không cần xác nhận", async () => {
    fake.channels = [account({ sendMode: "enabled" })];
    renderPage();
    const d = await detail("ELIMAZ");
    fireEvent.click(within(d).getByRole("switch", { name: /^Chỉ xem/ }));
    await waitFor(() => {
      expect(fake.writes[0]?.body).toEqual({ mode: "read_only", expectedVersion: 3 });
    });
    expect(screen.queryByRole("dialog", { name: /Bật gửi thật/ })).toBeNull();
  });

  it("409 version_conflict → báo có người vừa đổi, nút Tải lại", async () => {
    fake.channels = [account({ sendMode: "enabled" })];
    fake.replies.push({ status: 409, body: { error: "version_conflict", request_id: "r" } });
    renderPage();
    const d = await detail("ELIMAZ");
    fireEvent.click(within(d).getByRole("switch", { name: /^Chỉ xem/ }));
    expect(await within(d).findByText(/Có người vừa đổi cài đặt Page này, tải lại/)).toBeTruthy();
    expect(within(d).getByRole("button", { name: "Tải lại" })).toBeTruthy();
  });
});

describe("Human Agent, kiểm tra, ngắt kết nối", () => {
  it("Human Agent là công tắc riêng kèm câu 'Chỉ bật khi Meta đã cấp'; bấm gửi enabled true", async () => {
    renderPage();
    const r = await detail("ELIMAZ");
    expect(within(r).getByText(/Chỉ bật khi Meta đã cấp/)).toBeTruthy();
    fireEvent.click(within(r).getByRole("switch", { name: "Human Agent" }));
    await waitFor(() => {
      expect(fake.writes[0]?.body).toEqual({ enabled: true, expectedVersion: 3 });
    });
    expect(fake.writes[0]?.path).toMatch(/\/human-agent$/);
  });

  it("kênh không có tính năng Human Agent → không có công tắc", async () => {
    const f = account().features;
    if (f === undefined) throw new Error("thiếu features");
    fake.channels = [account({ features: { ...f, humanAgent: false } })];
    renderPage();
    const r = await detail("ELIMAZ");
    expect(within(r).queryByRole("switch", { name: /Human Agent/ })).toBeNull();
  });

  it("Kiểm tra kết nối: khóa 'Đang kiểm tra…' tới khi có lần kiểm mới, rồi hiện kết quả", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      const r = await detail("ELIMAZ");
      fake.channels = [account({ tokenCheckedAt: "2099-01-01T00:00:00Z" })];
      fireEvent.click(within(r).getByRole("button", { name: "Kiểm tra kết nối" }));
      await waitFor(() => {
        expect(within(r).getByText(/ELIMAZ ổn/)).toBeTruthy();
      });
      expect(fake.writes[0]?.path).toMatch(/\/health-check$/);
      expect(within(r).getByRole("button", { name: "Kiểm tra kết nối" })).toHaveProperty("disabled", false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Kiểm tra kết nối không so giờ máy nhân viên: lần kiểm mới ghi giờ máy chủ cũ hơn giờ máy vẫn là xong", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date("2026-11-26T15:00:00Z"));
      renderPage();
      const r = await detail("ELIMAZ");
      // Máy chủ chậm hơn máy nhân viên 5 phút: lần kiểm mới mang giờ 14:55 (vẫn khác lần trước 13:00).
      fake.channels = [account({ tokenCheckedAt: "2026-11-26T14:55:00Z" })];
      fireEvent.click(within(r).getByRole("button", { name: "Kiểm tra kết nối" }));
      expect(await within(r).findByText(/ELIMAZ ổn/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Kiểm tra kết nối: giờ máy chủ chưa đổi (dù mới hơn giờ máy nhân viên) thì chưa báo ổn", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.setSystemTime(new Date("2026-11-26T12:00:00Z"));
      renderPage();
      const r = await detail("ELIMAZ");
      fireEvent.click(within(r).getByRole("button", { name: "Kiểm tra kết nối" }));
      expect(await within(r).findByRole("button", { name: "Đang kiểm tra…" })).toBeTruthy();
      expect(within(r).queryByText(/ELIMAZ ổn/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Kiểm tra kết nối chưa có kết quả: nút khóa, quá 60 giây thì báo và mở lại nút", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPage();
      const r = await detail("ELIMAZ");
      fireEvent.click(within(r).getByRole("button", { name: "Kiểm tra kết nối" }));
      const busy = await within(r).findByRole("button", { name: "Đang kiểm tra…" });
      expect(busy).toHaveProperty("disabled", true);
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await within(r).findByText(/Chưa có kết quả kiểm tra sau 60 giây/)).toBeTruthy();
      expect(within(r).getByRole("button", { name: "Kiểm tra kết nối" })).toHaveProperty("disabled", false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Ngắt kết nối hỏi lại; Hủy → không gọi; xác nhận → disconnectChannel", async () => {
    renderPage();
    const r = await detail("ELIMAZ");
    fireEvent.click(within(r).getByRole("button", { name: "Ngắt kết nối" }));
    let dlg = screen.getByRole("dialog", { name: "Ngắt kết nối Page ELIMAZ?" });
    expect(within(dlg).getByText(/Hội thoại, tin và comment đã nhận vẫn giữ/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Hủy" }));
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(within(r).getByRole("button", { name: "Ngắt kết nối" }));
    dlg = screen.getByRole("dialog", { name: "Ngắt kết nối Page ELIMAZ?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Ngắt kết nối" }));
    await waitFor(() => {
      expect(fake.writes[0]?.path).toMatch(/\/disconnect$/);
    });
  });
});

// Task 675 (mockup zalo-0412, chủ shop chốt 04/12): nút Kết nối Zalo OA, quay về từ Zalo, dòng OA Zalo.
describe("Kết nối Zalo OA", () => {
  it("bấm Kết nối Zalo OA → startZaloOAuth rồi mở trang xin quyền của Zalo trong cùng tab", async () => {
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://oauth.zaloapp.com/v4/oa/permission?state=s" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Kết nối Zalo OA" }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://oauth.zaloapp.com/v4/oa/permission?state=s");
    });
    expect(fake.writes[0]?.path).toBe("/api/v1/channels/zalo/oauth/start");
    expect(fake.writes[0]?.key).not.toBeNull();
  });

  it("máy chủ trả địa chỉ không phải oauth.zaloapp.com → không mở, báo lỗi", async () => {
    fake.replies.push({ status: 200, body: { authorizeUrl: "https://evil.example/zalo" } });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Kết nối Zalo OA" }));
    expect(await screen.findByText(TEXT_BAD_ZALO_URL)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });

  it("quay về từ Zalo (code, oa_id, state) → nối OA đúng một lần, thanh Đã nối … · đang chỉ xem", async () => {
    fake.replies.push({
      status: 200,
      body: account({ id: P2, name: "Elimaz fashion", channel: "zalo", externalId: "2669" }),
    });
    renderScreens(screens, "/settings/channels?code=c-1&oa_id=2669&state=st-1");
    expect(await screen.findByText("Đã nối Elimaz fashion (Zalo OA) · đang chỉ xem")).toBeTruthy();
    const connects = fake.writes.filter((w) => w.path === "/api/v1/channels/zalo/oauth/connect");
    expect(connects).toHaveLength(1);
    expect(connects[0]?.body).toEqual({ code: "c-1", state: "st-1", oaId: "2669" });
  });

  it("Zalo báo lỗi (người dùng hủy) → câu báo, không gọi API", async () => {
    renderScreens(screens, "/settings/channels?error=access_denied");
    expect(await screen.findByText(TEXT_ZALO_DENIED)).toBeTruthy();
    expect(fake.writes).toHaveLength(0);
  });

  it("dòng OA Zalo: huy hiệu không màu, tóm tắt Zalo OA, chi tiết ghi OA ID và luật gửi 48 giờ / 7 ngày", async () => {
    fake.channels = [account({ id: P2, name: "Elimaz fashion", channel: "zalo", externalId: "2669" })];
    renderPage();
    const r = await row("Elimaz fashion");
    expect(within(r).getByText(/^Zalo OA/)).toBeTruthy();
    const d = await detail("Elimaz fashion");
    expect(within(d).getByText(/Zalo OA · OA ID 2669/)).toBeTruthy();
    expect(within(d).getByText(/48 giờ/)).toBeTruthy();
  });
});

it('OA Zalo mất kết nối: khung đỏ và chip gọi đúng Zalo OA "mất kết nối", dòng có Kết nối lại (mở trang xin quyền Zalo)', async () => {
  fake.channels = [
    account({ id: P2, name: "Elimaz fashion", channel: "zalo", status: "degraded", statusReason: "token_invalid" }),
  ];
  fake.replies.push({ status: 200, body: { authorizeUrl: "https://oauth.zaloapp.com/v4/oa/permission?state=r" } });
  renderPage();
  expect(await screen.findByText("Zalo OA Elimaz fashion mất kết nối.")).toBeTruthy();
  expect(screen.getByText("Tin gửi cho khách Zalo đang chờ.")).toBeTruthy();
  const r = await row("Elimaz fashion");
  expect(within(r).getByText("Mất kết nối")).toBeTruthy();
  fireEvent.click(within(r).getByRole("button", { name: "Kết nối lại" }));
  await waitFor(() => {
    expect(assign).toHaveBeenCalledWith("https://oauth.zaloapp.com/v4/oa/permission?state=r");
  });
});
