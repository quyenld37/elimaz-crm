// Tab Tất cả khách: mọi khách đã để lại ngày sinh, lọc theo trạng thái quà và tháng sinh, xuất danh sách.
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";
import type { BirthdayCustomer } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  EmptyBlock,
  FilterSelect,
  GIFT_HUE,
  ListPager,
  ListPending,
  SIZES,
  SearchBox,
  StatusBadge,
  displayPhone,
  failToast,
  formatCount,
  formatDate,
  sizeParam,
  useCursors,
  useDebounced,
  useLinkParams,
} from "../../shared/khung";
import { customersQuery, exportCustomers, type CustomerFilter } from "./birthdayApi";
import { STATES, STATE_TEXT, dayMonth, viaText } from "./birthdayRules";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

function State({ c }: { c: BirthdayCustomer }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge hue={GIFT_HUE[c.state]}>{STATE_TEXT[c.state]}</StatusBadge>
      {c.usedOrderCode !== undefined && (
        <span className="text-xs text-muted-foreground tabular-nums">Đơn {c.usedOrderCode}</span>
      )}
    </div>
  );
}

export function CustomersTab({ canManage }: { canManage: boolean }) {
  const phone = useIsMobile();
  const [sp, change] = useLinkParams();
  const state = STATES.find((s) => s === sp.get("tt"));
  const month = MONTHS.find((m) => String(m) === sp.get("thang"));
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const filter: CustomerFilter = {
    ...(state === undefined ? {} : { state }),
    ...(month === undefined ? {} : { month }),
    ...(q === "" ? {} : { q }),
  };
  const pages = useCursors({ ...filter, size });
  const list = useQuery({
    ...customersQuery({ ...filter, limit: Number(size), ...pages.page }),
    placeholderData: keepPreviousData,
  });
  const exporter = useWriteAction(exportCustomers);
  const rows = list.data?.items ?? [];
  const filtered = Object.keys(filter).length > 0;
  const counts = list.data?.stateCounts;
  const months = list.data?.monthCounts;

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pages.key, pages.cursor]);

  const download = async () => {
    const r = await exporter.run(filter);
    if (!r.ok) {
      failToast("Chưa xuất được danh sách", r.error);
      return;
    }
    const url = URL.createObjectURL(new Blob([r.data.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.data.filename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Đã xuất ${formatCount(r.data.rows)} khách`);
  };

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3 max-md:[&>*]:min-h-11">
        <SearchBox
          label="Khách"
          placeholder="Tên hoặc SĐT"
          className="min-w-48 flex-1 max-md:h-11 max-md:basis-full"
          maxLength={100}
          value={text}
          onChange={setText}
        />
        <div className="grid grow grid-cols-2 gap-2 md:flex md:grow-0">
          <FilterSelect
            label="Trạng thái"
            value={state ?? ""}
            options={STATES.map((s) => ({
              id: s,
              label: counts === undefined ? STATE_TEXT[s] : `${STATE_TEXT[s]} (${formatCount(counts[s])})`,
            }))}
            onChange={(v) => {
              change({ tt: v });
            }}
          />
          <FilterSelect
            label="Tháng sinh"
            value={month === undefined ? "" : String(month)}
            options={MONTHS.map((m) => ({
              id: String(m),
              label: `Tháng ${String(m)}${months === undefined ? "" : ` (${formatCount(months[m - 1] ?? 0)})`}`,
            }))}
            onChange={(v) => {
              change({ thang: v });
            }}
          />
        </div>
        {canManage && (
          <Button
            variant="outline"
            className="h-9 max-md:h-11 max-md:w-full"
            disabled={exporter.pending || rows.length === 0}
            onClick={() => void download()}
          >
            {exporter.pending ? <Spinner /> : <Download />} Xuất danh sách
          </Button>
        )}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible">
        {list.data === undefined ? (
          <ListPending list={list} what="danh sách khách" />
        ) : rows.length === 0 ? (
          <EmptyBlock
            title={filtered ? "Không có khách nào khớp" : "Chưa có khách nào để lại ngày sinh"}
            text={filtered ? "Thử tên khác hoặc bỏ bớt bộ lọc." : "Khách lưu ngày sinh trên website sẽ hiện ở đây."}
            action={
              filtered ? (
                <Button
                  variant="outline"
                  className="max-md:h-11"
                  onClick={() => {
                    setText("");
                    change({ tt: "", thang: "" });
                  }}
                >
                  Xóa lọc
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
            {phone ? (
              <ul className="divide-y divide-input">
                {rows.map((c) => (
                  <li key={c.customerId} className="flex flex-col gap-2 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="line-clamp-2 font-semibold break-words">{c.fullName}</div>
                        <div className="text-muted-foreground tabular-nums">{displayPhone(c.phone)}</div>
                      </div>
                      <div className="shrink-0">
                        <State c={c} />
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-between gap-x-3 text-small text-foreground-mid tabular-nums">
                      <span>Sinh nhật {dayMonth(c)}</span>
                      <span>{c.code ?? `Tạo mã ${formatDate(c.sendOn)}`}</span>
                      <span>Nhận qua: {viaText(c)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-muted">
                  <TableRow>
                    {["Khách", "Sinh nhật", "Ngày tạo mã", "Mã", "Đồng ý nhận qua", "Trạng thái"].map((h) => (
                      <TableHead key={h} className="first:pl-4">
                        {h}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((c) => (
                    <TableRow key={c.customerId} className="border-input">
                      <TableCell className="max-w-80 pl-4 whitespace-normal">
                        <div className="line-clamp-2 font-semibold break-words">{c.fullName}</div>
                        <div className="text-muted-foreground tabular-nums">{displayPhone(c.phone)}</div>
                      </TableCell>
                      <TableCell className="tabular-nums">{dayMonth(c)}</TableCell>
                      <TableCell className="tabular-nums">
                        {c.state === "stopped" ? "-" : formatDate(c.sendOn)}
                      </TableCell>
                      <TableCell className="font-semibold">{c.code ?? "-"}</TableCell>
                      <TableCell>{viaText(c)}</TableCell>
                      <TableCell>
                        <State c={c} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        )}
      </div>
      <ListPager
        list={list}
        pages={pages}
        size={size}
        onSize={(v) => {
          change(sizeParam(v));
        }}
      />
    </>
  );
}
