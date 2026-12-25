// Tab Đối soát sổ: lần chạy gần nhất, chỗ lệch, Đối soát ngay, Mở khóa kỳ chi.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { LockOpen, Scale } from "lucide-react";
import {
  listAffiliateReconcileRuns,
  runAffiliateReconcile,
  unlockAffiliatePayouts,
  type AffiliateReconcileFinding,
  type AffiliateSettings,
  type AffiliateVersionRequest,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  formatCount,
  formatDateTime,
  usePerms,
} from "../../../shared/khung";
import { usePayoutSettings } from "../PayoutRunDialog";
import { findingText } from "./settingsRules";
import { useSettingsWrite } from "./useSettingsWrite";

export function ReconcileTab({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const { can } = usePerms();
  const manage = can("affiliate.settings.manage");
  const runs = useQuery({
    queryKey: queryKey("affiliate", "reconcile"),
    queryFn: () => unwrap(listAffiliateReconcileRuns()),
  });
  const settings = usePayoutSettings();
  const [unlocking, setUnlocking] = useState(false);
  const run = useSettingsWrite(
    (key) => unwrap(runAffiliateReconcile({ headers: { "Idempotency-Key": key } })),
    { done: "Đã đối soát xong", failed: "Chưa đối soát được" },
    false,
  );
  useEffect(() => {
    onBusy(run.busy);
    return () => {
      onBusy(false);
    };
  }, [run.busy, onBusy]);

  if (runs.data === undefined || runs.isError) {
    return runs.isError ? (
      <ErrorBlock error={runs.error} what="kết quả đối soát" onRetry={() => void runs.refetch()} />
    ) : (
      <Section title="Lần đối soát gần nhất" outer="max-w-3xl">
        <LoadingLines n={4} />
      </Section>
    );
  }
  const last = runs.data.items[0];
  const locked = runs.data.payoutsLocked;
  const still = run.busy || runs.isFetching;
  const runButton = manage && (
    <Button className="h-10 max-md:h-11" disabled={still} onClick={() => void run.run(null)}>
      {run.busy ? <Spinner /> : <Scale />} Đối soát ngay
    </Button>
  );

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {locked && (
        <p role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
          Kỳ chi đang khóa vì sổ lệch: không lập, duyệt hay ghi đã trả được.
        </p>
      )}
      <Section title="Lần đối soát gần nhất" className="flex flex-col gap-4">
        {last === undefined ? (
          <EmptyBlock icon={Scale} title="Chưa đối soát lần nào" text="Đối soát so sổ với hoa hồng và các khoản chi." />
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge hue={last.ok ? "green" : "red"}>{last.ok ? "Khớp" : "Lệch"}</StatusBadge>
            <p className="text-foreground-mid tabular-nums">
              {formatDateTime(last.ranAt)}
              {!last.ok && ` · ${formatCount(last.findings.length)} chỗ lệch`}
            </p>
          </div>
        )}
        {last !== undefined && last.findings.length > 0 && <Findings findings={last.findings} />}
        {run.message !== null && <PopupError>{run.message}</PopupError>}
        {manage && (
          <div className="flex flex-wrap items-center gap-2">
            {runButton}
            {locked && (
              <Button
                variant="outline"
                className="h-10 max-md:h-11"
                // Mở được hay không còn phải có version của cài đặt.
                disabled={still || last?.ok !== true || settings.data === undefined || settings.isError}
                onClick={() => {
                  setUnlocking(true);
                }}
              >
                <LockOpen /> Mở khóa kỳ chi
              </Button>
            )}
          </div>
        )}
        {manage && locked && last?.ok !== true && (
          <p className="text-xs text-foreground-mid">
            Sửa nguyên nhân rồi đối soát lại, khi khớp mới mở khóa kỳ chi được.
          </p>
        )}
      </Section>
      {unlocking && settings.data !== undefined && (
        <UnlockPopup
          settings={settings.data}
          onClose={() => {
            setUnlocking(false);
          }}
        />
      )}
    </div>
  );
}

function Findings({ findings }: { findings: readonly AffiliateReconcileFinding[] }) {
  return (
    <>
      <ul className="divide-y rounded-lg border md:hidden">
        {findings.map((f) => (
          <li key={`${f.check}-${f.refId}`} className="flex flex-col gap-1 p-3">
            <span className="font-medium">{findingText(f.check).text}</span>
            <span className="text-xs text-foreground-mid tabular-nums">
              {findingText(f.check).what} …{f.refId.slice(-6)}
              {f.check !== "C6" && ` · đang ghi ${formatCount(f.got)}đ, phải là ${formatCount(f.want)}đ`}
            </span>
          </li>
        ))}
      </ul>
      <div className="overflow-hidden rounded-lg border max-md:hidden">
        <Table>
          <TableHeader className="bg-muted">
            <TableRow>
              <TableHead className="pl-3">Chỗ lệch</TableHead>
              <TableHead className="w-36">Mã tra cứu</TableHead>
              <TableHead className="w-32 text-right">Đang ghi</TableHead>
              <TableHead className="w-32 pr-3 text-right">Phải là</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {findings.map((f) => (
              <TableRow key={`${f.check}-${f.refId}`}>
                <TableCell className="pl-3 whitespace-normal">{findingText(f.check).text}</TableCell>
                <TableCell className="text-foreground-mid tabular-nums">
                  {findingText(f.check).what} …{f.refId.slice(-6)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {f.check === "C6" ? "—" : `${formatCount(f.got)}đ`}
                </TableCell>
                <TableCell className="pr-3 text-right tabular-nums">
                  {f.check === "C6" ? "—" : `${formatCount(f.want)}đ`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function UnlockPopup({ settings, onClose }: { settings: AffiliateSettings; onClose: () => void }) {
  const write = useSettingsWrite(
    (key, body: AffiliateVersionRequest) =>
      unwrap(unlockAffiliatePayouts({ body, headers: { "Idempotency-Key": key } })),
    { done: "Đã mở khóa kỳ chi", failed: "Chưa mở khóa được" },
  );
  return (
    <Popup
      icon={LockOpen}
      tone="warning"
      title="Mở khóa kỳ chi?"
      text="Lần đối soát gần nhất đã khớp"
      busy={write.busy}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <p>Chỉ mở khi đã sửa đúng nguyên nhân làm sổ lệch. Mở xong lại lập, duyệt và ghi đã trả được.</p>
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Mở khóa"
        icon={LockOpen}
        busy={write.busy}
        onCancel={onClose}
        onConfirm={() =>
          void write.run({ version: settings.version }).then((ok) => {
            if (ok) onClose();
          })
        }
      />
    </Popup>
  );
}
