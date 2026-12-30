// Tab "Báo cáo đã lưu" của Sổ kế toán: danh sách sổ đã lưu và một sổ mở ra với đúng số lúc lưu.
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Info, RefreshCw } from "lucide-react";
import type { SavedLedger } from "../../../api";
import { readErrorMessage } from "../../../app/errors";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyBlock, LoadingLines, Money } from "../../../shared/khung";
import type { Made } from "./ledgerForm";
import { periodText } from "./ledgerForm";
import { ledgerOf } from "./ledgerRules";
import { madeOfSaved, savedAtText, useSavedLedger, useSavedLedgers } from "./ledgerSaved";

const PARTIAL = "Chỉ gồm đơn của các Page người lưu được xem";
const months = (s: SavedLedger) => periodText(s.period.from.slice(0, 7), s.period.to.slice(0, 7));

function Failed({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Card className="p-4">
      <EmptyBlock
        title="Chưa tải được sổ đã lưu"
        text={readErrorMessage(error)}
        action={
          <Button variant="outline" onClick={onRetry}>
            Thử lại
          </Button>
        }
      />
    </Card>
  );
}

const Loading = () => (
  <Card className="p-4">
    <LoadingLines n={5} />
  </Card>
);

export function SavedList({ onOpen }: { onOpen: (id: string) => void }) {
  const list = useSavedLedgers();
  if (list.isPending) return <Loading />;
  if (list.isError) return <Failed error={list.error} onRetry={() => void list.refetch()} />;
  if (list.data.items.length === 0) {
    return (
      <Card className="p-4">
        <EmptyBlock
          title="Chưa lưu sổ nào"
          text="Tạo sổ ở tab Bộ lọc rồi bấm Lưu sổ. Sổ đã lưu giữ nguyên số lúc lưu."
        />
      </Card>
    );
  }
  return (
    <Card className="gap-0 divide-y overflow-hidden py-0">
      {list.data.items.map((s) => {
        const ledger = ledgerOf(s.ledger);
        return (
          <Button
            key={s.id}
            variant="ghost"
            className="h-auto justify-start gap-3 rounded-none px-4 py-3 text-left whitespace-normal"
            onClick={() => {
              onOpen(s.id);
            }}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-sm font-semibold">
                {ledger.code} · {ledger.name}
              </span>
              <span className="text-xs font-normal text-foreground-mid tabular-nums">
                {months(s)} · {s.savedByName === "" ? "Nhân viên" : s.savedByName} lưu lúc {savedAtText(s.savedAt)}
                {s.fullScope ? "" : ` · ${PARTIAL}`}
              </span>
            </span>
            <Money value={s.total.amount} className="text-sm font-semibold" />
            <ChevronRight className="text-muted-foreground" aria-hidden />
          </Button>
        );
      })}
    </Card>
  );
}

export function SavedView({
  id,
  onBack,
  onRecreate,
  children,
}: {
  id: string;
  onBack: () => void;
  /** Tính lại sổ bằng đúng bộ lọc cũ, để so với số lúc lưu. */
  onRecreate: (params: string) => void;
  children: (made: Made) => ReactNode;
}) {
  const one = useSavedLedger(id);
  const back = (
    <Button variant="outline" size="sm" onClick={onBack}>
      <ChevronLeft /> Sổ đã lưu
    </Button>
  );
  if (one.isPending) return <Loading />;
  if (one.isError) {
    return (
      <>
        <div>{back}</div>
        <Failed error={one.error} onRetry={() => void one.refetch()} />
      </>
    );
  }
  const s = one.data.saved;
  const made = madeOfSaved(one.data);
  return (
    <>
      <Alert>
        <Info />
        <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="mr-auto">
            {made.ledger.code} · {months(s)}. Số liệu lúc {savedAtText(s.savedAt)},{" "}
            {s.savedByName === "" ? "nhân viên" : s.savedByName} lưu. Đơn đổi sau giờ này không có trong sổ.
            {s.fullScope ? "" : ` ${PARTIAL}.`}
          </span>
          {back}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onRecreate(made.params);
            }}
          >
            <RefreshCw /> Tạo lại
          </Button>
        </AlertDescription>
      </Alert>
      {children(made)}
    </>
  );
}
