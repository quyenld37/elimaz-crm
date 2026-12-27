// Tab Lịch sử mẫu in: mỗi lần Lưu là một dòng, xem được bản đó cạnh bản ngay trước nó.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Columns2, History } from "lucide-react";
import {
  getPrintTemplateVersion,
  listPrintTemplateHistory,
  type ListPrintTemplateHistoryData,
  type PrintTemplateVersion,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  PickField,
  Popup,
  PopupBody,
  RANGES,
  RANGE_TEXT,
  Section,
  formatDateTime,
  patchParams,
  rangeQuery,
  vnMidnight,
} from "../../shared/khung";
import { CompareDialog } from "./CompareDialog";
import { ALL_KINDS, kindName } from "./paperTypes";

export const historyKey = queryKey("settings.print-history");
const ALL = "all";
type Filter = NonNullable<ListPrintTemplateHistoryData["query"]>;
const useHistory = (query: Filter) =>
  useQuery({ queryKey: [...historyKey, query], queryFn: () => unwrap(listPrintTemplateHistory({ query })) });

const vnDate = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(ms);

export function TemplateHistory() {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState<PrintTemplateVersion | null>(null);
  const today = vnMidnight(useNow(), 0);
  const kind = ALL_KINDS.find((k) => k.key === params.get("mau"))?.key;
  const by = params.get("nguoi") ?? "";
  const range = RANGES.find((r) => r === params.get("ky")) ?? "all";
  const { createdFrom, createdTo } = rangeQuery(range, today);
  // Máy chủ lọc theo ngày Việt Nam, tính cả hai đầu.
  const filter: Filter = {
    ...(kind === undefined ? {} : { kind }),
    ...(by === "" ? {} : { createdBy: by }),
    ...(createdFrom === undefined ? {} : { from: vnDate(Date.parse(createdFrom)) }),
    ...(createdTo === undefined ? {} : { to: vnDate(Date.parse(createdTo) - 1) }),
  };
  const list = useHistory(filter);
  // Người để lọc: những ai từng lưu mẫu.
  const everyone = useHistory({});
  const rows = everyone.data?.items ?? [];
  const people = [...new Map(rows.map((v) => [v.createdBy, { id: v.createdBy, name: v.createdByName }])).values()];
  const set = (name: string) => (v: string) => {
    setParams((p) => patchParams(p, { [name]: v === ALL ? "" : v }), { replace: true });
  };
  const filtered = Object.keys(filter).length > 0;
  return (
    <Section title="Lịch sử mẫu in" className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-3 xl:max-w-4xl">
        <PickField
          label="Mẫu in"
          empty="Chọn mẫu in"
          value={kind ?? ALL}
          options={[{ id: ALL, name: "Mọi mẫu" }, ...ALL_KINDS.map((k) => ({ id: k.key, name: kindName(k.key) }))]}
          disabled={false}
          className="max-md:data-[size=default]:h-11"
          onChange={set("mau")}
        />
        <PickField
          label="Người tạo"
          empty="Chọn người tạo"
          value={people.some((p) => p.id === by) ? by : ALL}
          options={[{ id: ALL, name: "Mọi người" }, ...people]}
          disabled={false}
          className="max-md:data-[size=default]:h-11"
          onChange={set("nguoi")}
        />
        <PickField
          label="Ngày tạo"
          empty="Chọn ngày tạo"
          value={range}
          options={RANGES.map((r) => ({ id: r, name: RANGE_TEXT[r] }))}
          disabled={false}
          className="max-md:data-[size=default]:h-11"
          onChange={set("ky")}
        />
      </div>
      {list.isPending ? (
        <LoadingLines n={6} />
      ) : list.data === undefined ? (
        <ErrorBlock error={list.error} what="lịch sử mẫu in" onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyBlock
          icon={History}
          title={filtered ? "Không có lần sửa nào khớp bộ lọc" : "Chưa ai sửa mẫu in"}
          {...(filtered ? {} : { text: "Các phiếu đang in bằng mẫu gốc của CRM." })}
        />
      ) : (
        <Rows rows={list.data.items} onOpen={setOpen} />
      )}
      {list.data?.hasMore === true && (
        <p className="text-small text-foreground-mid">
          Đang hiện {list.data.items.length} lần gần nhất, còn lần cũ hơn. Lọc theo ngày tạo, mẫu hay người tạo để xem.
        </p>
      )}
      {open !== null && (
        <Compare
          v={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Section>
  );
}

function Rows({ rows, onOpen }: { rows: readonly PrintTemplateVersion[]; onOpen: (v: PrintTemplateVersion) => void }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted hover:bg-muted">
            <TableHead className="pl-3 text-small font-semibold text-foreground-mid">Loại mẫu</TableHead>
            <TableHead className="text-small font-semibold text-foreground-mid max-md:hidden">Người tạo</TableHead>
            <TableHead className="text-small font-semibold text-foreground-mid max-md:hidden">Ngày tạo</TableHead>
            <TableHead className="w-0 pr-3" aria-label="Xem" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((v) => (
            <TableRow key={v.id}>
              <TableCell className="py-2.5 pl-3 whitespace-normal">
                <span className="font-semibold">{kindName(v.kind)}</span>
                <span className="text-foreground-mid tabular-nums"> · lần {v.version}</span>
                <span className="block text-xs text-foreground-mid tabular-nums md:hidden">
                  {v.createdByName} · {formatDateTime(v.createdAt)}
                </span>
              </TableCell>
              <TableCell className="max-md:hidden">{v.createdByName}</TableCell>
              <TableCell className="tabular-nums max-md:hidden">{formatDateTime(v.createdAt)}</TableCell>
              <TableCell className="pr-3">
                <Button
                  variant="outline"
                  size="sm"
                  className="max-md:h-11"
                  aria-label={`So sánh ${kindName(v.kind)} lần ${String(v.version)} với bản trước`}
                  onClick={() => {
                    onOpen(v);
                  }}
                >
                  <Columns2 /> So sánh
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function Compare({ v, onClose }: { v: PrintTemplateVersion; onClose: () => void }) {
  const q = useQuery({
    queryKey: [...historyKey, "one", v.id],
    queryFn: () => unwrap(getPrintTemplateVersion({ path: { id: v.id } })),
  });
  const kind = ALL_KINDS.find((k) => k.key === v.kind);
  if (q.data !== undefined && kind !== undefined) {
    return (
      <CompareDialog
        title={`${kindName(v.kind)}, lần ${String(v.version)}`}
        kind={kind}
        sides={[
          { name: "Bản trước", body: q.data.previous },
          { name: `Bản lần ${String(v.version)}`, body: q.data.body },
        ]}
        onClose={onClose}
      />
    );
  }
  return (
    <Popup icon={Columns2} title="So sánh hai bản" text={kindName(v.kind)} onClose={onClose}>
      <PopupBody>
        {q.isError ? (
          <ErrorBlock error={q.error} what="bản này" onRetry={() => void q.refetch()} />
        ) : (
          <Skeleton className="h-40 rounded-xl" aria-label="Đang tải hai bản" />
        )}
      </PopupBody>
    </Popup>
  );
}
