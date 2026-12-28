// Danh sách đợt flash sale (plan docs/plan/khuyen-mai.md việc 7). ?dot= mở một đợt, ?sua=moi thêm đợt mới.
import { useEffect, useRef } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import type { FlashSaleSummary } from "../../api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  EmptyBlock,
  FLASH_HUE,
  ListPager,
  ListPending,
  OpenItem,
  PageHeader,
  SIZES,
  StatusBadge,
  formatCount,
  formatDateTime,
  sizeParam,
  useCursors,
  useLinkParams,
  usePerms,
  useTabInView,
} from "../../shared/khung";
import { FlashEditor } from "./FlashEditor";
import { SaleForm } from "./SaleForm";
import { MANAGE, countsQuery, salesQuery } from "./flashApi";
import { STATUS_TEXT, TABS } from "./flashRules";

export const SaleBadge = ({ s }: { s: FlashSaleSummary }) => (
  <StatusBadge hue={FLASH_HUE[s.status]}>{STATUS_TEXT[s.status]}</StatusBadge>
);

export function FlashList() {
  const [sp, change] = useLinkParams();
  const canManage = usePerms().can(MANAGE);
  const phone = useIsMobile();
  const tab = TABS.find((t) => t.key === sp.get("tab"))?.key ?? "all";
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const opened = sp.get("dot") ?? "";
  const adding = canManage && sp.get("sua") === "moi";
  const counts = useQuery(countsQuery);
  const pages = useCursors({ tab, size });
  const list = useQuery({
    ...salesQuery({ tab, limit: Number(size), ...pages.page }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.items ?? [];
  const bar = useTabInView(tab, counts.data !== undefined);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pages.key, pages.cursor]);
  const open = (id: string) => {
    change({ dot: id });
  };
  const add = () => {
    change({ sua: "moi" });
  };
  const name = (s: FlashSaleSummary) => (
    <Button
      variant="link"
      className="h-auto min-w-0 shrink justify-start p-0 text-left text-sm font-semibold break-words whitespace-normal text-primary-strong"
      onClick={() => {
        open(s.id);
      }}
    >
      {s.name}
    </Button>
  );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Flash sale"
        actions={
          canManage && (
            <Button size="lg" className="h-10 max-md:h-11" onClick={add}>
              <Plus /> Thêm mới
            </Button>
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs
          value={tab}
          onValueChange={(v) => {
            change({ tab: v === "all" ? "" : v });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              ref={bar}
              variant="line"
              aria-label="Trạng thái đợt"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              {TABS.map((t) => (
                <TabsTrigger
                  key={t.key}
                  value={t.key}
                  className="flex-none gap-1.5 px-3 group-data-horizontal/tabs:after:bottom-[-2px] after:bg-primary data-active:text-primary-strong"
                >
                  {t.text}
                  {counts.data !== undefined && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatCount(counts.data[t.key])}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </Tabs>
        <div
          ref={scroller}
          className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible"
        >
          {list.data === undefined ? (
            <ListPending list={list} what="danh sách flash sale" />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Chưa có đợt nào"
              text="Đợt flash sale giữ riêng một số suất giá rẻ, tự mở và tự đóng đúng giờ trên website."
              action={
                canManage ? (
                  <Button variant="outline" className="max-md:h-11" onClick={add}>
                    Thêm đợt
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y divide-input">
                  {rows.map((s) => (
                    <OpenItem key={s.id} id={s.id} onOpen={open}>
                      <div className="flex items-start justify-between gap-3">
                        {name(s)}
                        <span className="shrink-0">
                          <SaleBadge s={s} />
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-x-3 text-small text-foreground-mid tabular-nums">
                        <span>
                          {formatDateTime(s.startsAt)} - {formatDateTime(s.endsAt)}
                        </span>
                        <span>{formatCount(s.itemCount)} món</span>
                      </div>
                    </OpenItem>
                  ))}
                </ul>
              ) : (
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-muted">
                    <TableRow>
                      <TableHead className="pl-4">Tên</TableHead>
                      <TableHead>Giờ mở</TableHead>
                      <TableHead>Giờ đóng</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead className="pr-4 text-right">Số món</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((s) => (
                      <TableRow
                        key={s.id}
                        className="h-14 cursor-pointer border-input"
                        onClick={(e) => {
                          if (e.target instanceof Element && e.target.closest("button") === null) open(s.id);
                        }}
                      >
                        <TableCell className="max-w-100 pl-4 whitespace-normal">{name(s)}</TableCell>
                        <TableCell className="tabular-nums">{formatDateTime(s.startsAt)}</TableCell>
                        <TableCell className="tabular-nums">{formatDateTime(s.endsAt)}</TableCell>
                        <TableCell>
                          <SaleBadge s={s} />
                        </TableCell>
                        <TableCell className="pr-4 text-right tabular-nums">{formatCount(s.itemCount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          )}
        </div>
        <ListPager
          list={{
            isPlaceholderData: list.isPlaceholderData,
            data: list.data && { ...list.data, ...(counts.data === undefined ? {} : { total: counts.data[tab] }) },
          }}
          pages={pages}
          size={size}
          onSize={(v) => {
            change(sizeParam(v));
          }}
        />
      </Card>
      {opened !== "" && !adding && (
        <FlashEditor
          key={opened}
          id={opened}
          canManage={canManage}
          onClose={() => {
            change({ dot: "" });
          }}
        />
      )}
      {adding && (
        <SaleForm
          onClose={() => {
            change({ sua: "" });
          }}
          onSaved={(s) => {
            change({ sua: "", tab: "", dot: s.id });
          }}
        />
      )}
    </div>
  );
}
