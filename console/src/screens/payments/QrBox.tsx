// Mã QR chuyển khoản: nền trắng ở mọi giao diện để máy quét đọc được.
import { cn } from "cn";
import type { PaymentAttempt } from "../../api";
import { formatMoney } from "../../shared/khung";
import { qrImage } from "../../shared/qr";

/** `off`: link đã đóng, mã mờ đi để không ai đưa khách quét nữa. */
export function QrBox({ a, off }: { a: PaymentAttempt; off: boolean }) {
  return (
    <img
      src={qrImage(a.qrPayload)}
      alt={`Mã QR chuyển khoản ${formatMoney(a.amount)}, nội dung ${a.transferCode}`}
      className={cn("size-48 shrink-0 rounded-lg border", off && "opacity-20")}
    />
  );
}
