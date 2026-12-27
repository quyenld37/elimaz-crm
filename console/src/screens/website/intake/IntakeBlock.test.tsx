// @vitest-environment jsdom
// Nhận đơn từ website: màn luôn nói đúng trạng thái của máy chủ, kể cả khi lưu lỗi hay người khác vừa đổi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderScreens, reply } from "../../../app/screenTestkit";
import { IntakeBlock } from "./IntakeBlock";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SITE = { id: "s1", code: "elimaz", name: "ELIMAZ", domain: "elimaz.vn", blocks: [], paused: false };
const OPEN = { paused: false, version: 1 };

function open(answer: (body: unknown) => Response) {
  let state: object = OPEN;
  const sent: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      if (new URL(req.url).pathname !== "/api/v1/web-intake") return reply({});
      if (req.method === "GET") return reply(state);
      const body: unknown = await req.json();
      sent.push(body);
      return answer(body);
    }),
  );
  renderScreens([], "/w", [{ path: "/w", element: <IntakeBlock site={SITE} /> }]);
  return {
    sent,
    set: (s: object) => {
      state = s;
    },
  };
}

async function pause(reason: string) {
  fireEvent.click(await screen.findByRole("switch", { checked: true }));
  fireEvent.change(await screen.findByLabelText("Lý do *"), { target: { value: reason } });
  fireEvent.click(screen.getByRole("button", { name: "Tạm dừng" }));
}

it("lý do trống thì báo tại ô, không gửi", async () => {
  const t = open(() => reply(OPEN));
  await pause("   ");
  expect(await screen.findByText("Nhập lý do tạm dừng")).toBeDefined();
  expect(t.sent).toEqual([]);
});

it("tạm dừng gửi lý do đã cắt khoảng trắng và version, rồi hiện Tạm dừng", async () => {
  const t = open(() => reply({ paused: true, reason: "Kiểm kho", changedByName: "Linh", version: 2 }));
  await pause(" Kiểm kho ");
  await screen.findByRole("switch", { checked: false });
  expect(t.sent).toEqual([{ paused: true, reason: "Kiểm kho", version: 1 }]);
});

it("lưu lỗi thì nói rõ website vẫn đang nhận đơn", async () => {
  open(() => reply({ error: "invalid_request", request_id: "r" }, 422));
  await pause("Kiểm kho");
  expect(await screen.findByText(/Website vẫn đang nhận đơn/u)).toBeDefined();
});

it("người khác vừa đổi thì tải lại, nói ai đổi và không ghi đè", async () => {
  const t = open(() => {
    t.set({
      paused: true,
      reason: "Nghỉ Tết",
      changedByName: "Trần Khánh Linh",
      changedAt: "2026-12-27T03:00:00Z",
      version: 2,
    });
    return reply({ error: "version_conflict", request_id: "r" }, 409);
  });
  await pause("Kiểm kho");
  await screen.findByRole("switch", { checked: false });
  await waitFor(() => {
    expect(document.body.textContent).toContain("Trần Khánh Linh");
  });
  expect(t.sent).toHaveLength(1);
});
