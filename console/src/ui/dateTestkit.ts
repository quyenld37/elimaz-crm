// Giúp test nhập/đọc ô ngày giờ (DateTimeInput): ô ngày dd/mm/yyyy + ô giờ HH:mm, giá trị "YYYY-MM-DDTHH:mm".
import { fireEvent } from "@testing-library/react";

function timeOf(dateEl: HTMLElement): HTMLInputElement {
  const t = dateEl.closest(".ui-datetime")?.querySelector<HTMLInputElement>(".ui-time");
  if (!t) throw new Error("Không thấy ô giờ của ô ngày giờ");
  return t;
}

/** Nhập "2026-11-23T15:00" vào ô ngày giờ có ô ngày là `dateEl`. */
export function typeDateTime(dateEl: HTMLElement, local: string): void {
  const [d = "", t = ""] = local.split("T");
  const [y = "", m = "", day = ""] = d.split("-");
  fireEvent.change(dateEl, { target: { value: d === "" ? "" : `${day}/${m}/${y}` } });
  fireEvent.change(timeOf(dateEl), { target: { value: t } });
}

/** Giá trị "YYYY-MM-DDTHH:mm" đang hiện ở ô ngày giờ ("" khi chưa đủ). */
export function readDateTime(dateEl: HTMLElement): string {
  const [day = "", m = "", y = ""] = (dateEl instanceof HTMLInputElement ? dateEl.value : "").split("/");
  const t = timeOf(dateEl).value;
  return day === "" || t === "" ? "" : `${y}-${m}-${day}T${t}`;
}
