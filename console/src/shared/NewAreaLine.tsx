// Dòng nhỏ ghi địa chỉ mới dưới địa chỉ cũ khách đọc; địa chỉ nhập theo 2 cấp thì không vẽ gì.
import type { Address } from "../api";
import { newAreaText } from "./address";

export function NewAreaLine({ address }: { address: Address | undefined }) {
  const text = newAreaText(address);
  return text === "" ? null : <div className="text-xs text-foreground-mid">Địa chỉ mới: {text}</div>;
}
