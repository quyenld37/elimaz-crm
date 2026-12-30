// Sổ đã lưu của bản số giả (plan ke-toan.md việc 2): giữ trong bộ nhớ của tab, tải lại trang là hết. Việc 3 máy chủ
// lưu thì thay tệp này bằng lệnh gọi API. Sổ đã lưu giữ nguyên số lúc lưu.
import { useSyncExternalStore } from "react";
import type { Made } from "./ledgerForm";

export interface SavedLedger {
  id: string;
  made: Made;
  /** Lúc lưu (ms). */
  savedAt: number;
  savedBy: string;
}

let saved: readonly SavedLedger[] = [];
const watchers = new Set<() => void>();

export function saveLedger(made: Made, savedBy: string, now: number): SavedLedger {
  const item = { id: String(now), made, savedAt: now, savedBy };
  saved = [item, ...saved];
  for (const w of watchers) w();
  return item;
}

export function useSavedLedgers(): readonly SavedLedger[] {
  return useSyncExternalStore(
    (w) => {
      watchers.add(w);
      return () => watchers.delete(w);
    },
    () => saved,
  );
}

const AT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/** "09:14 ngày 05/01/2027", giờ Việt Nam. */
export function savedAtText(ms: number): string {
  const p = Object.fromEntries(AT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.hour ?? ""}:${p.minute ?? ""} ngày ${p.day ?? ""}/${p.month ?? ""}/${p.year ?? ""}`;
}
