// Chọn ca bị ảnh hưởng (Task 719c, chủ shop 19/12): mỗi loại tệp đổi chạy đúng phần của nó; phần dùng chung chạy đủ.
import { describe, expect, it } from "vitest";
import { chon, summary } from "./chonCa.ts";

/** Kết quả chọn, bỏ phần lý do (toEqual coi trường undefined như không có). */
const pick = (files: string[]) => ({ ...chon(files), why: undefined });
const NONE = { khung: false, modules: [], soMau: false, soAnh: false, impeccable: false, anhMau: false };
const ALL = { khung: true, modules: "all", soMau: true, soAnh: true, impeccable: true, anhMau: true };

describe("chon", () => {
  it("màn của một module: chỉ ca màn thật của module đó; test của màn không chạy gì", () => {
    expect(pick(["console/src/screens/don/OrderList.tsx", "console/src/screens/khach/route.tsx"])).toEqual({
      ...NONE,
      modules: ["don", "khach"],
    });
    expect(pick(["console/src/screens/don/labels.test.ts"])).toEqual(NONE);
  });

  it("vỏ app (shell, app, main): mọi ca màn thật, không ca khung", () => {
    expect(pick(["console/src/shell/Layout.tsx"])).toEqual({ ...NONE, modules: "all" });
  });

  it("khung dùng chung, components/ui, theme, gói: chạy đủ", () => {
    for (const f of [
      "console/src/shared/khung/app-shell.tsx",
      "console/src/components/ui/sidebar.tsx",
      "console/src/app.css",
      "console/package-lock.json",
      ".github/workflows/do-vo.yml",
    ])
      expect(pick([f])).toEqual(ALL);
  });

  it("chỉ đổi qa/: chỉ bước bị đổi (soMau.ts → so-mau); docs, Go: không chạy gì", () => {
    expect(pick(["console/qa/soMau.ts"])).toEqual({ ...NONE, soMau: true });
    expect(pick(["console/qa/impeccable.ts"])).toEqual({ ...NONE, impeccable: true });
    expect(pick(["docs/tasks/task-719.md", "internal/modules/order/x.go"])).toEqual(NONE);
  });

  it("trang khung: ca khung, so mẫu, so ảnh, impeccable, ảnh; không ca màn thật", () => {
    expect(pick(["console/src/khung1812/KhungApp.tsx"])).toEqual({ ...ALL, modules: [] });
  });
});

describe("summary", () => {
  it("ghi rõ chạy bao nhiêu, bỏ bao nhiêu và module nào; đủ thì nói đủ", () => {
    const c = chon(["console/src/screens/don/OrderList.tsx"]);
    expect(summary(c, { khung: 35, real: 8 }, { khung: 0, real: 2 })).toBe(
      "Chỉ chạy ca bị ảnh hưởng: 0/35 ca khung, 2/8 ca màn thật (don); bỏ 41 ca vì tệp đổi không chạm tới.",
    );
    expect(summary(chon(["console/app.css"]), { khung: 35, real: 8 }, { khung: 35, real: 8 })).toBe("Chạy đủ mọi ca.");
  });
});
