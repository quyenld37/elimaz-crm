// Ô nhập rời của màn (ô số lượng trong bảng, ô có nhãn riêng của màn, ô mật khẩu…) = Input, Textarea của shadcn/ui
// (Task 704). Nhận đủ thuộc tính như <input>, <textarea> gốc; số đo theo DESIGN.md: cao 40 (44 trên điện thoại), viền
// edge, bo 8, chữ 14; `aria-invalid` (hay lớp `is-err` cũ của màn) thì viền đỏ. Ô có nhãn, gợi ý, lỗi chuẩn: dùng
// TextField, MoneyField, PhoneField.
import type { ComponentProps } from "react";
import { Input as ShadInput } from "@/components/ui/input";
import { Textarea as ShadTextarea } from "@/components/ui/textarea";
import { cn } from "./cn";

// Bản gốc: cao h-8, viền input, nền trong. CRM: cao h-field, chữ 14, nền giấy; chỉ đọc nền xám; lỗi viền đỏ.
const BOX =
  "ui-input w-full min-w-0 rounded-lg border-input bg-background px-3 py-2 text-sm text-ink placeholder:text-muted-foreground read-only:bg-surface disabled:bg-surface disabled:opacity-100 [&.is-err]:border-buy aria-invalid:border-buy";

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <ShadInput className={cn(BOX, "h-field min-h-field", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: ComponentProps<"textarea">) {
  return <ShadTextarea className={cn(BOX, "min-h-24 resize-y leading-[1.4]", className)} {...rest} />;
}
