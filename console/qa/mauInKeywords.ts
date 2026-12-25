// Từ khóa của từng loại phiếu: đọc thẳng tệp máy chủ đang dùng, nên bản giả không lệch máy chủ.
import sets from "../../internal/modules/fulfillment/print_keywords.json" with { type: "json" };
import type { PrintKeyword } from "../src/api/types.gen.ts";

export function printKeywords(kind: string): PrintKeyword[] {
  return (sets.find((s) => s.kinds.includes(kind))?.keywords ?? []).map((k) => ({
    ...k,
    type: k.type === "image" || k.type === "list" ? k.type : "text",
  }));
}
