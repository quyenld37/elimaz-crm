// Bộ lọc chung của mọi báo cáo, nằm trên địa chỉ (?ky=…&tu=…&den=…&kho=…) nên giữ nguyên khi sang báo cáo khác.
// Chưa chọn ngày (hay bỏ chọn) thì là 7 ngày gần nhất.
import { periodError, presetPeriod, type Period } from "./period";
import { useReportPeriod } from "./useReportPeriod";

const KEPT = ["ky", "tu", "den", "kho"];

/** Phần địa chỉ mang theo khi đi giữa trang danh sách và các báo cáo ("" hay "?ky=…"). */
export function carriedSearch(sp: URLSearchParams): string {
  const s = new URLSearchParams([...sp].filter(([k]) => KEPT.includes(k))).toString();
  return s === "" ? "" : `?${s}`;
}

export function useReportFilter() {
  const r = useReportPeriod();
  const period: Period = r.sp.has("ky") ? r.period : presetPeriod("7d", r.today);
  /** Đổi vài tham số của riêng màn một lượt; "" là bỏ. */
  const setParams = (values: Readonly<Record<string, string>>) => {
    r.setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(values)) {
          if (value === "") next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };
  /** Đổi một tham số của riêng màn (tab, cách xem…); "" là bỏ. */
  const setParam = (key: string, value: string) => {
    setParams({ [key]: value });
  };
  return {
    sp: r.sp,
    today: r.today,
    period,
    /** Lý do kỳ không xem được; null = xem được. */
    bad: periodError(period, r.today),
    /** Mã kho đang lọc; "" = tất cả. */
    warehouseId: r.sp.get("kho") ?? "",
    setPeriod: r.onChange,
    clearPeriod: () => {
      const next = new URLSearchParams(r.sp);
      for (const k of ["ky", "tu", "den"]) next.delete(k);
      r.setSp(next);
    },
    setParam,
    setParams,
  };
}
