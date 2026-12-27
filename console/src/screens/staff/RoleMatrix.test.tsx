// @vitest-environment jsdom
// Bỏ ô "Phân quyền nhân viên" của chính nhóm mình là tự khóa mình: hỏi lại trước khi gửi.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { meReply, renderScreens, reply } from "../../app/screenTestkit";
import { GRANT_ROW } from "./matrixRules";
import { StaffPage } from "./StaffPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const role = (key: string, name: string) => ({ key, name, version: 1, ticked: [GRANT_ROW, "r"], hasColumn: true });
const row = (id: string, name: string) => ({ id, parentId: null, level: 3, name, state: "ready" });

async function open() {
  const puts: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (req: Request) => {
      const { pathname } = new URL(req.url, "http://x");
      if (pathname === "/api/v1/me") {
        const me = meReply([{ permission: "identity.roles.manage", scope: { type: "all", id: "" } }]);
        return reply({ ...((await me.json()) as object), roleKey: "director" });
      }
      if (req.method === "PUT") {
        puts.push(pathname);
        return reply({ ...role("x", "x"), key: pathname.split("/")[5], version: 2, ticked: [] });
      }
      return reply({
        rows: [row(GRANT_ROW, "Phân quyền nhân viên"), row("r", "Dòng khác")],
        roles: [role("director", "Giám đốc"), role("cs", "CSKH")],
      });
    }),
  );
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
  renderScreens([], "/nhan-vien?tab=phan-quyen-nhom", [{ path: "/nhan-vien", element: <StaffPage /> }]);
  const own = await screen.findByRole("checkbox", { name: "Giám đốc: Phân quyền nhân viên" });
  return { puts, own };
}

it("ô của nhóm mình: hỏi lại, Hủy thì ô giữ nguyên và không gọi API", async () => {
  const { puts, own } = await open();
  fireEvent.click(own);
  expect(screen.getByRole("dialog").textContent).toContain(
    "Bạn và người cùng nhóm Giám đốc sẽ không vào được phần phân quyền nữa.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(own).toHaveProperty("checked", true);
  expect(puts).toEqual([]);
});

it("đồng ý thì mới gửi", async () => {
  const { puts, own } = await open();
  fireEvent.click(own);
  fireEvent.click(screen.getByRole("button", { name: "Bỏ quyền" }));
  await waitFor(() => {
    expect(puts).toHaveLength(1);
  });
});

it.each(["CSKH: Phân quyền nhân viên", "Giám đốc: Dòng khác"])("%s: không hỏi", async (name) => {
  const { puts } = await open();
  fireEvent.click(screen.getByRole("checkbox", { name }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => {
    expect(puts).toHaveLength(1);
  });
});
