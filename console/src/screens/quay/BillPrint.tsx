// In hóa đơn bán lẻ (docs/plan/kenh-ban.md, việc A7): hộp In lại ở chi tiết hóa đơn, và tự in sau khi lưu ở màn Bán lẻ.
// Đều mở hộp in của trình duyệt như các phiếu khác. In không ghi gì lên máy chủ: in hỏng thì hóa đơn vẫn còn, in lại được.
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import type { PosBill } from "../../api";
import { PrintNow, PrintPreview, printFrame } from "../../shared/in/PrintFrame";
import { BILL_KIND_PRINT, type PrintKind } from "../../shared/in/printTemplates";
import { usePrintTemplates, withShopTemplate } from "../../shared/in/shopTemplates";
import { ErrorBlock, LockedItems, Popup, PopupBody, PopupFooter } from "../../shared/khung";
import { useShopProfile } from "../../shared/shopProfile";
import { billQuery } from "./billParts";
import { billDoc, billValues } from "./billSheet";

/** Thông tin shop và mẫu Hóa đơn bán lẻ của shop (chưa lưu thì mẫu gốc); chưa đọc đủ thì data là undefined. */
function useBillPaper() {
  const shop = useShopProfile();
  const templates = usePrintTemplates();
  return {
    data:
      shop.data === undefined || templates.data === undefined
        ? undefined
        : { shop: shop.data, kind: withShopTemplate(BILL_KIND_PRINT, templates.data) },
    error: shop.error ?? templates.error,
    retry: () => {
      if (shop.isError) void shop.refetch();
      if (templates.isError) void templates.refetch();
    },
  };
}

/** Xem trước rồi in lại một hóa đơn đã lưu. */
export function BillReprint({ bill, onClose }: { bill: PosBill; onClose: () => void }) {
  const paper = useBillPaper();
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
        {paper.data !== undefined ? (
          <PrintPreview
            kind={paper.data.kind}
            values={[billValues(bill, paper.data.shop)]}
            frame={frame}
            title="Xem trước hóa đơn"
            className="h-[55dvh] lg:h-[55dvh]"
          />
        ) : paper.error !== null ? (
          // Không đọc được thông tin shop, mẫu của shop thì không in: hóa đơn ra sẽ thiếu tên shop hay sai mẫu.
          <ErrorBlock error={paper.error} what="thông tin shop và mẫu in" onRetry={paper.retry} />
        ) : (
          <Skeleton className="h-96 rounded-xl" aria-label="Đang tải mẫu in" />
        )}
        <LockedItems items={["In hóa đơn quà tặng", "In thẳng ra máy in"]} />
      </PopupBody>
      <PopupFooter
        cancel="Đóng"
        confirm="In"
        icon={Printer}
        disabled={paper.data === undefined}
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
  const paper = useBillPaper();
  const [sheet, setSheet] = useState<{ n: number; kind: PrintKind; html: string } | null>(null);
  const print = async (sale: { orderId: string; code: string }) => {
    try {
      if (paper.data === undefined) throw new Error("chưa đọc được mẫu in");
      const { shop, kind } = paper.data;
      const bill = await client.query(billQuery(sale.orderId));
      const html = billDoc(kind, bill, shop);
      setSheet((s) => ({ n: (s?.n ?? 0) + 1, kind, html }));
    } catch {
      toast.warning(`Chưa in được hóa đơn ${sale.code}`, {
        description: "Hóa đơn đã lưu. Mở Bán lẻ, bấm vào hóa đơn rồi bấm In lại.",
        duration: 10_000,
      });
    }
  };
  return {
    print,
    frame: sheet === null ? null : <PrintNow n={sheet.n} kind={sheet.kind} html={sheet.html} />,
  };
}
