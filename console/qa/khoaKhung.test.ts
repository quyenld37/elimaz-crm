// Luật lint "khóa khung" (bước 3 làm lại giao diện, Task 718): khung src/shared/khung và màn đã chuyển (src/khung1812,
// mọi tệp nhập khung) chỉ dùng giá trị theme; màn chỉ ghép từ khung và component shadcn. Màn cũ chưa chuyển không bị
// soát. Chạy luật trên mã mẫu bằng Linter của ESLint, đường dẫn tệp giả trong src/.
import { describe, expect, it } from "vitest";
import { khoaKhung } from "./khoaKhung.js";
import { lintRule } from "./lintRule.ts";

const lint = (file: string, code: string) => lintRule("khoa-khung", khoaKhung, file, code);

const SCREEN = 'import { DataTable } from "../../shared/khung";\n';

describe("crm/khoa-khung", () => {
  it("màn đã chuyển: giá trị Tailwind tùy ý bị chặn (cả trong cn, biến thể, ngoặc tròn); khuôn lưới thì được", () => {
    expect(lint("khung1812/A.tsx", 'const a = <div className="w-[120px] p-2" />;')).toHaveLength(1);
    expect(lint("screens/don/List.tsx", `${SCREEN}const a = cn("md:text-[13px]", ok && "mt-(--x)");`)).toHaveLength(2);
    expect(
      lint("khung1812/A.tsx", 'const a = <div className="grid grid-cols-[auto_1fr] xl:grid-rows-[1fr_auto]" />;'),
    ).toEqual([]);
  });

  it("màu viết tay bị chặn ở cả khung lẫn màn: mã hex, rgb, hsl, oklch trong lớp", () => {
    expect(lint("shared/khung/x.tsx", 'const a = <div className="bg-[#fff]" />;')).toHaveLength(1);
    expect(lint("shared/khung/x.tsx", 'const a = "shadow-[0_0_0_1px_rgb(0,0,0)]";')).toHaveLength(1);
    expect(lint("khung1812/A.tsx", 'const a = <p className="text-[oklch(50%_0.1_200)]" />;')).toHaveLength(2);
  });

  it("khung được dùng giá trị tùy ý không phải màu (z, chiều cao, bóng lấy biến theme)", () => {
    expect(
      lint("shared/khung/x.tsx", 'const a = "sticky z-[1] max-h-[85svh] shadow-[inset_1px_0_0_var(--border)]";'),
    ).toEqual([]);
  });

  it("thuộc tính style bị chặn ở khung và màn", () => {
    expect(lint("shared/khung/x.tsx", "const a = <div style={{ width: 10 }} />;")).toHaveLength(1);
    expect(lint("khung1812/A.tsx", 'const a = <div style={{ color: "red" }} />;')).toHaveLength(1);
  });

  it("nhập CSS cũ bị chặn; theme mới và phông chữ thì được", () => {
    expect(lint("khung1812/main.tsx", 'import "../theme.css";')).toHaveLength(1);
    expect(lint("screens/don/List.tsx", `${SCREEN}import "./List.css";`)).toHaveLength(1);
    expect(
      lint("khung1812/main.tsx", 'import "../shared/khung/theme.css";\nimport "@fontsource/ibm-plex-sans/400.css";'),
    ).toEqual([]);
  });

  it("màn chỉ ghép từ khung: thẻ nút, ô nhập, bảng, hộp viết tay và nhập Radix thẳng bị chặn", () => {
    expect(lint("khung1812/A.tsx", "const a = <button>Lưu</button>;")).toHaveLength(1);
    expect(lint("khung1812/A.tsx", "const a = <><input /><select /><textarea /><table /><dialog /></>;")).toHaveLength(
      5,
    );
    expect(lint("screens/don/List.tsx", `${SCREEN}import { Dialog } from "radix-ui";`)).toHaveLength(1);
    expect(lint("khung1812/A.tsx", 'import * as P from "@radix-ui/react-popover";')).toHaveLength(1);
  });

  it("khung (src/shared/khung) được nhập Radix; màn được dùng component shadcn, liên kết, ảnh", () => {
    expect(lint("shared/khung/x.tsx", 'import { Slot } from "radix-ui";')).toEqual([]);
    const ok =
      'import { Button } from "@/components/ui/button";\nconst a = <><Button>Lưu</Button><a href="#">x</a><img alt="" /></>;';
    expect(lint("khung1812/A.tsx", ok)).toEqual([]);
  });

  it("chữ thường có ngoặc vuông không bị coi là lớp; thuộc tính tùy ý [x:y] thì có; phông @fontsource-variable được", () => {
    expect(lint("khung1812/A.tsx", 'const a = <Input placeholder="Ví dụ [mã đơn]" />;')).toEqual([]);
    expect(lint("khung1812/A.tsx", 'const a = <div className="[mask-type:luminance]" />;')).toHaveLength(1);
    expect(lint("khung1812/main.tsx", 'import "@fontsource-variable/inter/index.css";')).toEqual([]);
  });

  it("màn cũ chưa chuyển và component shadcn không bị soát", () => {
    const old = 'import "./List.css";\nconst a = <button className="w-[120px] bg-[#fff]" style={{ gap: 2 }} />;';
    expect(lint("screens/don/List.tsx", old)).toEqual([]);
    expect(lint("components/ui/button.tsx", 'const a = <button className="h-[30px]" />;')).toEqual([]);
  });

  it("câu báo nói rõ phải dùng gì", () => {
    expect(lint("khung1812/A.tsx", 'const a = <div className="w-[120px]" />;')[0]).toContain("theme");
    expect(lint("khung1812/A.tsx", "const a = <button />;")[0]).toContain("@/components/ui");
  });
});
