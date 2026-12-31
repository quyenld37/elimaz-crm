// Mảnh hiện của một đơn, dùng ở cả danh sách và chi tiết: nhãn trạng thái, nhãn thanh toán.
import { cn } from "cn";
import type { OrderLabel } from "../../api";
import { ORDER_HUE, StatusBadge, type Hue } from "../../shared/khung";
import { chipNote, chipText, shownLabel } from "./labels";

type ChipInput = Omit<Parameters<typeof chipText>[0], "label"> & {
  label?: OrderLabel | undefined;
  /** Vận đơn đang tạo: "unknown" là chưa rõ hãng đã nhận, "not_sent" là chưa gửi được, chờ gửi lại. */
  createState?: string | undefined;
  needsReview?: boolean | undefined;
  payNote?: string | null | undefined;
};

export const orderHue = (o: ChipInput): Hue => ORDER_HUE[shownLabel({ ...o, label: o.label ?? "new" })];

/**
 * inline: dùng trong hàng tiêu đề (flex-wrap), dòng chữ nhỏ đứng cạnh nhãn, điện thoại thì nằm riêng hàng cuối. Mặc
 * định đứng dưới nhãn (ô của bảng).
 */
export function OrderStatusBadge({ o, inline = false }: { o: ChipInput; inline?: boolean }) {
  const full = { ...o, label: o.label ?? "new" };
  const note = chipNote(full);
  const badge = <StatusBadge hue={orderHue(o)}>{chipText(full)}</StatusBadge>;
  if (note === null) return badge;
  return (
    <span className={inline ? "contents" : "inline-flex min-w-0 flex-col items-start gap-0.5"}>
      {badge}
      <span
        className={cn(
          "text-left text-xs whitespace-normal",
          inline && "max-md:order-last max-md:basis-full",
          o.needsReview === true ? "text-st-red-fg" : "text-foreground-mid",
        )}
      >
        {note}
      </span>
    </span>
  );
}

/** Thanh toán là nhãn riêng, không gộp với trạng thái đơn. */
export function PayBadge({ grandTotal, codAmount }: { grandTotal: number; codAmount: number }) {
  if (codAmount === 0 && grandTotal > 0) return <StatusBadge hue="green">Đã trả đủ</StatusBadge>;
  if (codAmount < grandTotal) return <StatusBadge hue="sky">Đã cọc</StatusBadge>;
  return <StatusBadge hue="gray">COD</StatusBadge>;
}
