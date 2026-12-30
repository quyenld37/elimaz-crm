// Việc làm với một sổ đã tạo (plan docs/plan/ke-toan.md việc 2, 3): lưu, xuất Excel, in theo mẫu Thông tư 152.
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Download, Printer, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LockedMenu, Popup, PopupBody, PopupFooter, vnToday } from "../../../shared/khung";
import { printFrame } from "../../../shared/in/PrintFrame";
import { useShopProfile } from "../../../shared/shopProfile";
import { useReportAccess } from "../reportAccess";
import { holderMissing, ledgerForm, periodText, type Holder, type LedgerForm, type Made } from "./ledgerForm";
import { ledgerPrintDoc } from "./ledgerPrint";
import { download, ledgerXlsx } from "./ledgerXlsx";

const NO_HOLDER: Holder = { name: "", address: "", taxCode: "", place: "" };
const LATER = ["Gửi cơ quan thuế", "Nối phần mềm kế toán", "Ký số"];

function HolderNote() {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        Chưa có tên hộ kinh doanh hoặc mã số thuế, sổ in ra sẽ để trống hai dòng này.{" "}
        <Link to="/cai-dat/chung" className="font-semibold underline">
          Điền ở Cài đặt chung
        </Link>
      </span>
    </p>
  );
}

function PrintDialog({ form, onClose }: { form: LedgerForm; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <Popup
      icon={Printer}
      title={`In ${form.title.toLowerCase()}`}
      text={`${form.formNo} · ${form.period}`}
      size="lg"
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        {holderMissing(form.holder) && <HolderNote />}
        <iframe
          ref={frame}
          title="Xem trước bản in"
          sandbox="allow-same-origin allow-modals"
          srcDoc={ledgerPrintDoc(form)}
          className="h-[60dvh] min-h-72 w-full rounded-lg border bg-background"
        />
      </PopupBody>
      <PopupFooter
        confirm="In"
        icon={Printer}
        onCancel={onClose}
        onConfirm={() => {
          printFrame(frame.current);
        }}
      />
    </Popup>
  );
}

export function LedgerActions({
  made,
  disabled,
  saving = false,
  onSave,
}: {
  made: Made;
  /** Bộ lọc đã đổi so với sổ đang hiện: phải tạo lại trước. */
  disabled: boolean;
  /** Đang gửi lệnh lưu. */
  saving?: boolean;
  /** Không có: đang xem sổ đã lưu. */
  onSave?: (() => void) | undefined;
}) {
  const [sp] = useSearchParams();
  const shop = useShopProfile();
  // Xuất tệp theo cùng quyền với nút Xuất Excel của các báo cáo khác (report.export toàn shop).
  const { canExport } = useReportAccess();
  const [printing, setPrinting] = useState(false);
  const failed = useRef(false);
  const form = () => ledgerForm(made, shop.data?.business ?? NO_HOLDER, vnToday(new Date()));
  const exportFile = () => {
    try {
      // `tep=hong` trên đường link: lần đầu hỏng, để xem nút Thử lại.
      if (sp.get("tep") === "hong" && !failed.current) {
        failed.current = true;
        throw new Error("tệp hỏng giữa chừng");
      }
      download(
        ledgerXlsx(form()),
        `so-${made.ledger.id}-${made.from}${made.from === made.to ? "" : `-${made.to}`}.xlsx`,
      );
      toast.success("Đã tải tệp Excel", { description: `${made.ledger.code} · ${periodText(made.from, made.to)}` });
    } catch {
      toast.error("Chưa xuất được tệp Excel", {
        description: "Tệp hỏng giữa chừng. Số liệu trên màn không đổi.",
        duration: 10_000,
        action: { label: "Thử lại", onClick: exportFile },
      });
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onSave !== undefined && (
        <Button variant="outline" disabled={disabled || saving} onClick={onSave} className="max-md:h-9">
          <Save /> Lưu sổ
        </Button>
      )}
      {canExport && (
        <Button variant="outline" disabled={disabled || shop.isLoading} onClick={exportFile} className="max-md:h-9">
          <Download /> Xuất dữ liệu
        </Button>
      )}
      <Button
        variant="outline"
        disabled={disabled || shop.isLoading}
        onClick={() => {
          setPrinting(true);
        }}
        className="max-md:h-9"
      >
        <Printer /> In báo cáo
      </Button>
      <LockedMenu items={LATER} label="Thao tác khác" size="lg" triggerClassName="max-md:h-9" />
      {printing && (
        <PrintDialog
          form={form()}
          onClose={() => {
            setPrinting(false);
          }}
        />
      )}
    </div>
  );
}
