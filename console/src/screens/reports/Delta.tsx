// So với kỳ trước (▲▼) dùng chung cho ô số của Tổng quan và ô tóm tắt của Báo cáo đơn (Task 239, 591).

/** So với kỳ trước: ▲ tăng, ▼ giảm theo phần trăm (làm tròn); kỳ trước 0 thì không có phần trăm để so. */
export function deltaText(
  cur: number,
  prev: number | undefined,
): { text: string; tone: "up" | "down" | "flat" } | null {
  if (prev === undefined || prev <= 0) return null;
  const pct = Math.round(((cur - prev) * 100) / prev);
  if (pct === 0) return { text: "= kỳ trước", tone: "flat" };
  return { text: `${pct > 0 ? "▲" : "▼"} ${String(Math.abs(pct))}% so kỳ trước`, tone: pct > 0 ? "up" : "down" };
}

/** `badUp`: tăng là xấu (hủy, hoàn). */
export function Delta({ cur, prev, badUp = false }: { cur: number; prev: number | undefined; badUp?: boolean }) {
  const d = deltaText(cur, prev);
  if (d === null) return null;
  const bad = d.tone === "flat" ? false : (d.tone === "up") === badUp;
  return <span className={d.tone === "flat" ? "delta" : bad ? "delta delta-bad" : "delta delta-good"}>{d.text}</span>;
}
