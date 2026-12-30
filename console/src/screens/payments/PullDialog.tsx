// Hộp Tải giao dịch: kéo giao dịch từ SePay trong một khoảng ngày; dòng đã có thì máy chủ bỏ qua.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { DownloadCloud } from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { DateField, Popup, PopupBody, PopupError, PopupFooter, formatCount } from "../../shared/khung";
import { pullBankTransactions } from "./pendingApi";
import { TXN_TOPIC, pullError, pullPeriod } from "./txnRules";

const DAYS = [
  { key: "from", label: "Từ ngày" },
  { key: "to", label: "Đến ngày" },
] as const;

export function PullDialog({
  period,
  today,
  onClose,
}: {
  period: { from: string; to: string };
  today: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [range, setRange] = useState(() => pullPeriod(period));
  const write = useWriteAction(pullBankTransactions);
  const problem = pullError(range, today);
  const submit = async () => {
    const r = await write.run(range);
    if (!r.ok) return;
    void qc.invalidateQueries({ queryKey: queryKey(TXN_TOPIC) });
    toast.success(`Thêm ${formatCount(r.data.added)}, đã có ${formatCount(r.data.skipped)}`);
    onClose();
  };
  return (
    <Popup
      icon={DownloadCloud}
      title="Tải giao dịch"
      text="Lấy giao dịch tiền vào từ SePay"
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        <div className="grid gap-3 sm:grid-cols-2">
          {DAYS.map(({ key, label }) => (
            <div key={key} className="flex flex-col gap-1.5">
              <span className="text-sm font-medium" aria-hidden>
                {label}
              </span>
              <DateField
                label={label}
                value={range[key]}
                max={today}
                disabled={write.pending}
                invalid={problem !== null}
                onChange={(v) => {
                  setRange((x) => ({ ...x, [key]: v }));
                }}
              />
            </div>
          ))}
        </div>
        <p className="text-small text-foreground-mid">
          Giao dịch đã có thì bỏ qua. Giao dịch mới được khớp với đơn như lúc tiền vừa về. Mỗi lần tối đa 31 ngày.
        </p>
        {problem !== null && <PopupError>{problem}</PopupError>}
        {write.error !== null && (
          <PopupError>
            {write.error instanceof ApiError && write.error.code === "payment_provider_unavailable"
              ? "Chưa kéo được từ SePay, thử lại"
              : errorMessage(write.error)}
          </PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Tải giao dịch"
        icon={DownloadCloud}
        busy={write.pending}
        disabled={problem !== null}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
