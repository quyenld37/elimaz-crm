// @vitest-environment jsdom
// Hộp chat (Task 725, mẫu src/mau1812/ChatScreen.tsx): mở hội thoại hiện tên dài, tin khách và ghi chú nội bộ; Enter
// gửi tin kèm khóa chống trùng; comment phải chọn "Trả lời công khai" mới gõ được và gửi đúng đường; đổi trạng thái gửi
// expectedVersion; chỉ xem thì không có nút trạng thái, ô gõ khóa kèm lý do; khung phải hiện số của khách, thiếu quyền
// tạo đơn thì không có nút Lên đơn, nhắc việc chưa chọn giờ thì báo tại ô.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderScreens } from "../../app/screenTestkit";
import { TEXT_NO_REPLY } from "./conversation/conversationRules";
import { all, card, convId, detail, inboxFake, msg, NAME_60, SALE, stubInbox, type InboxFake } from "./inboxTestkit";
import { screens } from "./route";

afterEach(() => {
  cleanup();
});

const ID = convId(1);

function open(p: Partial<InboxFake> = {}) {
  const f = stubInbox(
    inboxFake({
      details: {
        [ID]: detail(1, {
          customer: {
            id: "0195f3b2-0000-7000-8000-0000000c0001",
            name: NAME_60,
          },
        }),
      },
      messages: {
        [ID]: [
          msg(1, 1, { body: "Áo này còn size M không shop?" }),
          msg(1, 2, {
            direction: "out",
            kind: "note",
            origin: "staff",
            senderName: "Lan",
            body: "Khách quen, ưu tiên",
          }),
        ],
      },
      cards: { [ID]: card(1) },
      ...p,
    }),
  );
  renderScreens(screens, `/inbox/${ID}`);
  return f;
}

const thread = () => screen.findByRole("region", { name: "Hội thoại" });

describe("Hội thoại", () => {
  it("đầu hiện tên dài; dòng tin có tin khách và ghi chú chỉ nhân viên thấy", async () => {
    open();
    const t = await thread();
    expect(await within(t).findByText("Áo này còn size M không shop?")).toBeTruthy();
    expect(within(t).getAllByText(NAME_60).length).toBeGreaterThan(0);
    expect(within(t).getByText(/Chỉ nhân viên thấy/u)).toBeTruthy();
  });

  it("Enter gửi tin: một yêu cầu POST /messages có Idempotency-Key, ô gõ trống lại", async () => {
    const f = open();
    const t = await thread();
    const box = await within(t).findByRole("textbox", {
      name: "Nội dung trả lời",
    });
    fireEvent.change(box, { target: { value: "Dạ còn ạ" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => {
      expect(f.writes.some((w) => w.path === `/api/v1/conversations/${ID}/messages`)).toBe(true);
    });
    const w = f.writes.find((x) => x.path.endsWith("/messages"));
    expect(w?.body.text).toBe("Dạ còn ạ");
    expect(w?.key).toBeTruthy();
    await waitFor(() => {
      expect(box).toHaveProperty("value", "");
    });
  });

  it("comment: chưa chọn thì nhắc chọn; 'Trả lời công khai' gửi tới comment-replies với id comment", async () => {
    const comment = msg(1, 3, {
      kind: "comment",
      body: "Giá bao nhiêu vậy?",
      senderName: "Hà",
    });
    const f = open({
      details: { [ID]: detail(1, { kind: "comment" }) },
      messages: { [ID]: [comment] },
    });
    const t = await thread();
    expect(await within(t).findByText(/dưới từng comment/u)).toBeTruthy();
    fireEvent.click(within(t).getByRole("button", { name: "Trả lời công khai" }));
    const box = within(t).getByRole("textbox", { name: "Trả lời công khai" });
    fireEvent.change(box, { target: { value: "Dạ 350k ạ" } });
    fireEvent.click(within(t).getByRole("button", { name: /Gửi trả lời/u }));
    await waitFor(() => {
      expect(f.writes.find((w) => w.path.endsWith("/comment-replies"))?.body).toEqual({
        commentMessageId: comment.id,
        text: "Dạ 350k ạ",
      });
    });
  });

  it("đổi trạng thái gửi status và expectedVersion của chi tiết đã đọc", async () => {
    const f = open();
    const t = await thread();
    fireEvent.pointerDown(await within(t).findByRole("button", { name: /Trạng thái hội thoại/u }), { button: 0 });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Xong" }));
    await waitFor(() => {
      expect(f.writes.find((w) => w.path.endsWith("/status"))?.body).toEqual({
        status: "done",
        expectedVersion: 1,
      });
    });
  });

  it("chỉ có quyền xem: không có nút trạng thái, ô gõ khóa kèm lý do", async () => {
    open({ grants: [all("conversation.read")] });
    const t = await thread();
    expect(await within(t).findByText(TEXT_NO_REPLY)).toBeTruthy();
    expect(within(t).queryByRole("button", { name: /Trạng thái hội thoại/u })).toBeNull();
    expect(within(t).getByRole("textbox", { name: "Nội dung trả lời" })).toHaveProperty("disabled", true);
  });
});

describe("Khung khách", () => {
  const side = async () => (await screen.findAllByRole("complementary", { name: "Thông tin khách" }))[0];

  it("hiện số đơn, đã chi; thiếu order.create thì báo, không có nút Lên đơn", async () => {
    open();
    const s = await side();
    if (s === undefined) throw new Error("không có khung khách");
    expect(await within(s).findByText("Đã chi")).toBeTruthy();
    expect(within(s).getByText(/18\.450\.000/u)).toBeTruthy();
    expect(within(s).getByText("Bạn chưa lên đơn được ở đây.")).toBeTruthy();
    expect(within(s).queryByRole("button", { name: /Lên đơn cho khách này/u })).toBeNull();
  });

  it("có order.create toàn shop: có nút Lên đơn cho khách này", async () => {
    open({ grants: [...SALE, all("order.create")] });
    const s = await side();
    if (s === undefined) throw new Error("không có khung khách");
    expect(await within(s).findByRole("button", { name: /Lên đơn cho khách này/u })).toBeTruthy();
  });

  it("nhắc việc: Lưu nhắc khi chưa chọn giờ báo tại ô, không gửi", async () => {
    const f = open();
    const s = await side();
    if (s === undefined) throw new Error("không có khung khách");
    fireEvent.click(await within(s).findByRole("button", { name: "Nhắc" }));
    fireEvent.click(within(s).getByRole("button", { name: "Lưu nhắc" }));
    expect(await within(s).findByText("Chọn giờ nhắc.")).toBeTruthy();
    expect(f.writes.some((w) => w.path.endsWith("/reminders"))).toBe(false);
  });
});
