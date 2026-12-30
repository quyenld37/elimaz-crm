// In hóa đơn bán lẻ (docs/plan/kenh-ban.md, việc A7): hộp In lại ở chi tiết hóa đơn, và tự in sau khi lưu ở màn Bán lẻ.
// Đều mở hộp in của trình duyệt như các phiếu khác. In không ghi gì lên máy chủ: in hỏng thì hóa đơn vẫn còn, in lại được.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { queryKey } from "../../app/queryClient";
import { PrintNow, PrintPreview, printFrame } from "../../shared/in/PrintFrame";
import { BILL_KIND_PRINT } from "../../shared/in/printTemplates";
import { ErrorBlock, LockedItems, Popup, PopupBody, PopupFooter } from "../../shared/khung";
import { useShopProfile } from "../../shared/shopProfile";
import { POS_KEYS } from "./billParts";
import { billDoc, billValues } from "./billSheet";
import { getPosSale, type PosBill } from "./pendingApi";

/** Xem trước rồi in lại một hóa đơn đã lưu. */
export function BillReprint({ bill, onClose }: { bill: PosBill; onClose: () => void }) {
  const shop = useShopProfile();
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <Popup
      icon={Printer}
      title={`In lại hóa đơn ${bill.code}`}
      text="Giấy nhiệt 80 mm. Bấm In để mở hộp in của trình duyệt."
      size="md"
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        {shop.data !== undefined ? (
          <PrintPreview
            kind={BILL_KIND_PRINT}
            values={[billValues(bill, shop.data)]}
            frame={frame}
            title="Xem trước hóa đơn"
            className="h-[55dvh] lg:h-[55dvh]"
          />
        ) : shop.isError ? (
          // Không đọc được thông tin shop thì không in: hóa đơn ra sẽ trống tên, địa chỉ shop.
          <ErrorBlock error={shop.error} what="thông tin shop để in" onRetry={() => void shop.refetch()} />
        ) : (
          <Skeleton className="h-96 rounded-xl" aria-label="Đang tải mẫu in" />
        )}
        <LockedItems items={["In hóa đơn quà tặng", "In thẳng ra máy in"]} />
      </PopupBody>
      <PopupFooter
        cancel="Đóng"
        confirm="In"
        icon={Printer}
        disabled={shop.data === undefined}
        onCancel={onClose}
        onConfirm={() => {
          printFrame(frame.current);
        }}
      />
    </Popup>
  );
}

/**
 * Tự in sau khi lưu: `print` đọc lại hóa đơn vừa lưu rồi mở hộp in; `frame` đặt vào màn. Hóa đơn đã lưu xong mới in, nên
 * in hỏng chỉ báo, không đụng tới hóa đơn.
 */
export function useAutoPrint() {
  const client = useQueryClient();
  const shop = useShopProfile();
  const [sheet, setSheet] = useState<{ n: number; html: string } | null>(null);
  const print = async (sale: { orderId: string; code: string }) => {
    try {
      if (shop.data === undefined) throw new Error("shop");
      const bill = await client.query({
        queryKey: queryKey(POS_KEYS.sales, "one", sale.orderId),
        queryFn: () => getPosSale(sale.orderId),
      });
      const html = billDoc(bill, shop.data);
      setSheet((s) => ({ n: (s?.n ?? 0) + 1, html }));
    } catch {
      toast.warning(`Chưa in được hóa đơn ${sale.code}`, {
        description: "Hóa đơn đã lưu. Mở Bán lẻ, bấm vào hóa đơn rồi bấm In lại.",
        duration: 10_000,
      });
    }
  };
  return {
    print,
    frame: sheet === null ? null : <PrintNow n={sheet.n} kind={BILL_KIND_PRINT} html={sheet.html} />,
  };
}
