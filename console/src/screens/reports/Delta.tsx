// So với kỳ trước (▲▼) dùng chung cho ô số của Tổng quan và ô tóm tắt của Báo cáo đơn (Task 239, 591).

/** So với kỳ trước: ▲ tăng, ▼ giảm theo phần trăm (làm tròn); kỳ trước 0 thì không có phần trăm để so. `vs`: tên kỳ
 * đem so ("kỳ trước"; Tổng quan hôm nay: "cùng giờ hôm qua", Task 700). */
export function deltaText(
  cur: number,
  prev: number | undefined,
  vs = "kỳ trước",
): { text: string; tone: "up" | "down" | "flat" } | null {
  if (prev === undefined || prev <= 0) return null;
  const pct = Math.round(((cur - prev) * 100) / prev);
  if (pct === 0) return { text: `= ${vs}`, tone: "flat" };
  return { text: `${pct > 0 ? "▲" : "▼"} ${String(Math.abs(pct))}% so ${vs}`, tone: pct > 0 ? "up" : "down" };
}

/** `badUp`: tăng là xấu (hủy, hoàn). */
export function Delta({
  cur,
  prev,
  badUp = false,
  vs,
}: {
  cur: number;
  prev: number | undefined;
  badUp?: boolean;
  vs?: string;
}) {
  const d = deltaText(cur, prev, vs);
  if (d === null) return null;
  const bad = d.tone === "flat" ? false : (d.tone === "up") === badUp;
  return <span className={d.tone === "flat" ? "delta" : bad ? "delta delta-bad" : "delta delta-good"}>{d.text}</span>;
}

/** Tỷ lệ phần trăm `n / (n + other)` một chữ số thập phân, cắt (không làm tròn lên); chưa có đơn nào xong thì "—". */
export function rateText(returned: number, delivered: number): string {
  const done = returned + delivered;
  if (done === 0) return "—";
  return `${(Math.floor((returned * 1000) / done) / 10).toLocaleString("vi-VN")}%`;
}

/** Hiệu hai tỷ lệ hoàn bằng điểm phần trăm (một chữ số); một trong hai kỳ chưa có đơn xong thì không có. */
export function pointsDeltaText(rr: ReturnRatePair): { text: string; tone: "up" | "down" | "flat" } | null {
  const cur = rr.delivered + rr.returned;
  const prev = rr.previousDelivered + rr.previousReturned;
  if (cur === 0 || prev === 0) return null;
  const permille = Math.floor((rr.returned * 1000) / cur) - Math.floor((rr.previousReturned * 1000) / prev);
  if (permille === 0) return { text: "= 30 ngày trước", tone: "flat" };
  const pts = (Math.abs(permille) / 10).toLocaleString("vi-VN");
  return { text: `${permille > 0 ? "▲" : "▼"} ${pts} điểm so 30 ngày trước`, tone: permille > 0 ? "up" : "down" };
}

interface ReturnRatePair {
  delivered: number;
  returned: number;
  previousDelivered: number;
  previousReturned: number;
}

/** So tỷ lệ hoàn 30 ngày với 30 ngày trước: hoàn tăng là xấu (đỏ), giảm là tốt. */
export function PointsDelta({ rr }: { rr: ReturnRatePair }) {
  const d = pointsDeltaText(rr);
  if (d === null) return null;
  return (
    <span className={d.tone === "flat" ? "delta" : d.tone === "up" ? "delta delta-bad" : "delta delta-good"}>
      {d.text}
    </span>
  );
}
