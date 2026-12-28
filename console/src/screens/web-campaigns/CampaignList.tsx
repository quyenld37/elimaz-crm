// Danh sách chiến dịch giảm giá (plan docs/plan/khuyen-mai.md việc 6). Thêm, sửa, xem mở popup bằng đường link (?sua=,
// ?xem=); chữ đang tìm không nằm trên đường link.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "react-router";
import { Plus } from "lucide-react";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ListPending,
  PageHeader,
  Pager,
  SIZES,
  SearchBox,
  formatCount,
  pageNav,
  pageRange,
  patchParams,
  useColumns,
  useCursors,
  useDebounced,
  usePerms,
} from "../../shared/khung";
import { copyCode } from "../../shared/copyCode";
import { subscribeMedia } from "../../shared/media";
import { CampaignForm } from "./CampaignForm";
import { CampaignPreview } from "./CampaignPreview";
import { DesktopTable, PhoneRow, type RowProps } from "./CampaignTable";
import { CAMPAIGN_TOPIC, countCampaigns, listCampaigns, targetsQuery } from "./campaignApi";
import { CAMPAIGN_COLUMNS, CAMPAIGN_COLUMNS_KEY, NARROW_HIDDEN } from "./campaignColumns";
import { NAME_MAX, TABS } from "./campaignRules";
import { useCampaignJobs } from "./useCampaignJobs";

const NARROW = "(width < 1280px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;

export function CampaignList() {
  const [sp, setSp] = useSearchParams();
  /** Chuỗi rỗng: bỏ khỏi đường link. */
  const set = (patch: Record<string, string>) => {
    setSp((old) => patchParams(old, patch), { replace: true });
  };
  const tab = TABS.find((t) => t.key === sp.get("tab"))?.key ?? "all";
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const viewing = sp.get("xem") ?? "";
  const editing = sp.get("sua") ?? "";

  const { can } = usePerms();
  const canManage = can("promotion.manage");
  const formOpen = canManage && editing !== "";
  const phone = useIsMobile();
  const narrow = useSyncExternalStore(onNarrow, isNarrow);
  const columns = useColumns(CAMPAIGN_COLUMNS_KEY, CAMPAIGN_COLUMNS, narrow ? NARROW_HIDDEN : []);
  const [name, setName] = useState("");
  const q = useDebounced(name.trim());
  const jobs = useCampaignJobs((c) => {
    if (viewing === c.id) set({ xem: "" });
  });

  const counts = useQuery({ queryKey: queryKey(CAMPAIGN_TOPIC, "counts"), staleTime: 0, queryFn: countCampaigns });
  const filter = { tab, ...(q === "" ? {} : { q }), limit: Number(size) };
  const { key: filterKey, cursors, cursor, page, goTo } = useCursors(filter);
  const query = { ...filter, ...page };
  const list = useQuery({
    queryKey: queryKey(CAMPAIGN_TOPIC, "list", query),
    // Trạng thái đổi theo giờ, không có báo hiệu: vào màn là tải lại.
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => listCampaigns(query),
  });
  const rows = list.data?.items ?? [];
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;
  // Tên danh mục cho cột Áp cho; danh mục ngoài 100 mục đầu thì cột ghi số lượng.
  const categories = useQuery({
    ...targetsQuery("category", "", 100),
    enabled: rows.some((c) => c.scope === "categories"),
  });
  const names = new Map((categories.data?.items ?? []).map((t) => [t.id, t.name]));

  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [filterKey, cursor]);

  const add = () => {
    set({ sua: "moi" });
  };
  const row: RowProps = {
    linkTo: (c) => {
      const next = new URLSearchParams(sp);
      next.set("xem", c.id);
      return `?${next.toString()}`;
    },
    open: (c) => {
      set({ xem: c.id });
    },
    canManage,
    busy: jobs.pending,
    busyId: jobs.busyId,
    names,
    onAct: (a, c) => {
      if (a === "edit") set({ sua: c.id });
      else if (a === "preview") set({ xem: c.id });
      else if (a === "copy") copyCode(c.url, "Đã sao chép link ưu đãi");
      else jobs.run(a, c);
    },
  };

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Chiến dịch giảm giá"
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
            set({ tab: v === "all" ? "" : v });
          }}
        >
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Trạng thái chiến dịch"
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
        <div className="flex shrink-0 items-center gap-2 border-b p-3">
          <SearchBox
            label="Tên"
            placeholder="Tên chiến dịch"
            className="flex-1 max-md:h-11"
            maxLength={NAME_MAX}
            value={name}
            onChange={setName}
          />
          {!phone && <ColumnMenu c={columns} later={[]} />}
        </div>
        <div
          ref={scroller}
          className="min-h-0 flex-1 md:overflow-auto [&_[data-slot=table-container]]:overflow-visible"
        >
          {list.data === undefined ? (
            <ListPending list={list} what="danh sách chiến dịch" />
          ) : rows.length === 0 ? (
            <EmptyBlock
              title={q !== "" ? "Không có chiến dịch nào khớp" : "Chưa có chiến dịch nào"}
              text={
                q !== ""
                  ? "Thử tên khác hoặc xem tab Tất cả."
                  : "Chiến dịch tự giảm giá sản phẩm trong một khoảng thời gian, hết giờ giá về như cũ."
              }
              action={
                q !== "" ? (
                  <Button
                    variant="outline"
                    className="max-md:h-11"
                    onClick={() => {
                      setName("");
                    }}
                  >
                    Xóa lọc
                  </Button>
                ) : canManage ? (
                  <Button variant="outline" className="max-md:h-11" onClick={add}>
                    Thêm chiến dịch
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y divide-input">
                  {rows.map((c) => (
                    <PhoneRow key={c.id} c={c} {...row} />
                  ))}
                </ul>
              ) : (
                <DesktopTable rows={rows} columns={columns} measure={columns.measure} {...row} />
              )}
            </div>
          )}
        </div>
        {rows.length > 0 && (
          <Pager
            {...pageRange(cursors.length, size, rows.length)}
            // Số đếm của tab không tính ô tìm, nên đang tìm thì không ghi tổng.
            total={q !== "" ? undefined : counts.data?.[tab]}
            size={size}
            onSize={(v) => {
              set({ dong: v === "50" ? "" : v });
            }}
            {...pageNav(cursors, nextCursor, goTo)}
          />
        )}
      </Card>
      {viewing !== "" && !formOpen && (
        <CampaignPreview
          key={viewing}
          id={viewing}
          canManage={canManage}
          jobs={jobs}
          onEdit={() => {
            set({ sua: viewing });
          }}
          onClose={() => {
            set({ xem: "" });
          }}
        />
      )}
      {formOpen && (
        <CampaignForm
          key={editing}
          id={editing === "moi" ? null : editing}
          onClose={() => {
            set({ sua: "" });
          }}
          onSaved={(c) => {
            // Chiến dịch vừa lưu phải thấy được trong danh sách, dù đang lọc gì.
            setName("");
            set({ sua: "", tab: "", xem: c.id });
          }}
        />
      )}
      {jobs.dialogs}
    </div>
  );
}
