// @vitest-environment jsdom
// Tệp chỉ có link của kênh (status link, kênh Pancake; chủ shop 16/12/2026: CRM không lưu tệp, mockup ux-1612).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AttachmentView } from "./AttachmentView";

afterEach(cleanup);

const IMG = "https://content.pancake.vn/2.1/a.jpg";

it("ảnh, nhãn dán, video có link: hiện thẳng từ link, không xin đường của CRM", () => {
  render(
    <AttachmentView
      conversationId="c1"
      outgoing={false}
      attachments={[
        { type: "image", status: "link", url: IMG },
        { type: "sticker", status: "link", url: "https://content.pancake.vn/2.1/stickers/116" },
        { type: "video", status: "link", url: "https://video.example/v.mp4" },
      ]}
    />,
  );
  expect(screen.getByRole("img", { name: "Ảnh khách gửi" }).getAttribute("src")).toBe(IMG);
  expect(screen.getByRole("img", { name: "Nhãn dán khách gửi" })).toBeTruthy();
  expect(screen.getByLabelText("Video khách gửi").getAttribute("src")).toBe("https://video.example/v.mp4");
  expect(screen.queryByRole("button", { name: /Bấm để xem/ })).toBeNull();
});

it("link hỏng (ảnh lỗi) → đã hết hạn, mở trên Pancake; link không phải https → không nạp", () => {
  render(
    <AttachmentView
      conversationId="c1"
      outgoing
      attachments={[
        { type: "image", status: "link", url: IMG },
        { type: "image", status: "link", url: "javascript:alert(1)" },
      ]}
    />,
  );
  fireEvent.error(screen.getByRole("img", { name: "Ảnh shop gửi" }));
  expect(screen.getAllByText("Ảnh đã hết hạn")).toHaveLength(2);
  expect(screen.getAllByRole("link", { name: "Mở trên Pancake" })[0]?.getAttribute("href")).toBe("https://pancake.vn");
  expect(screen.queryByRole("img")).toBeNull();
});
