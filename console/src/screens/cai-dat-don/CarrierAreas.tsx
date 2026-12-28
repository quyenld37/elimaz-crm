// Địa giới của SPX: còn bao nhiêu tỉnh, xã chưa khớp tên (đơn giao tới đó không gửi được) và nút đồng bộ. Bảng khớp
// chung cho mọi tài khoản SPX của shop nên chỉ cần một tài khoản đang nối để đọc.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { listUnmappedLocations, syncCarrierLocations } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ErrorBlock, failToast } from "../../shared/khung";

const UNMAPPED = queryKey("fulfillment.carrier_locations", "unmapped", "spx");
/** Máy chủ không báo lúc đồng bộ xong: đọc lại theo nhịp, hết giờ thì thôi. */
const POLL_MS = 3_000;
const WATCH_MS = 60_000;
const NAMES = 5;

export function CarrierAreas({ accountId, manage }: { accountId: string; manage: boolean }) {
  const qc = useQueryClient();
  const [watching, setWatching] = useState(false);
  const left = useQuery({
    queryKey: UNMAPPED,
    queryFn: () => unwrap(listUnmappedLocations({ query: { carrier: "spx", limit: 100 } })),
    refetchInterval: watching ? POLL_MS : false,
  });
  useEffect(() => {
    if (!watching) return;
    const t = setTimeout(() => {
      setWatching(false);
    }, WATCH_MS);
    return () => {
      clearTimeout(t);
    };
  }, [watching]);
  const sync = useWriteAction((key, id: string) =>
    unwrap(syncCarrierLocations({ path: { id }, headers: { "Idempotency-Key": key } })),
  );
  const onSync = async () => {
    const r = await sync.run(accountId);
    if (!r.ok) {
      failToast("Chưa đồng bộ được địa giới", r.error);
      return;
    }
    toast.success("Đang đồng bộ địa giới SPX", { description: "Thường xong trong một phút." });
    setWatching(true);
    void qc.invalidateQueries({ queryKey: UNMAPPED });
  };

  const items = left.data?.items ?? [];
  const running = sync.pending || (watching && items.length > 0);
  if (left.data === undefined) {
    return left.isError ? (
      <ErrorBlock error={left.error} what="địa giới SPX" onRetry={() => void left.refetch()} />
    ) : null;
  }
  const count = left.data.nextCursor === undefined ? String(items.length) : `hơn ${String(items.length)}`;
  const names = items.slice(0, NAMES).map((u) => u.name);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
      <div className="min-w-0 flex-1 basis-64">
        <div className="font-semibold">Địa giới SPX</div>
        {items.length === 0 ? (
          <div className="text-small text-foreground-mid">Mọi tỉnh, phường xã đã khớp với SPX.</div>
        ) : (
          <div className="text-small text-st-amber-fg">
            Còn {count} tỉnh, phường xã chưa khớp, đơn giao tới đó không gửi SPX được: {names.join(", ")}
            {items.length > NAMES && "…"}
          </div>
        )}
      </div>
      {manage && (
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11 max-md:w-full"
          disabled={running}
          onClick={() => void onSync()}
        >
          {running ? <Spinner /> : <RefreshCw />} Đồng bộ địa giới
        </Button>
      )}
    </div>
  );
}
