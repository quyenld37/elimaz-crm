// Danh sách chiến dịch giảm giá (plan docs/plan/khuyen-mai.md việc 6). Thêm, sửa, xem mở popup bằng đường link (?sua=,
// ?xem=); chữ đang tìm không nằm trên đường link.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { Plus } from "lucide-react";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  ColumnMenu,
  EmptyBlock,
  ListBody,
  ListPager,
  ListTabs,
  PageHeader,
  SIZES,
  SearchBox,
  sizeParam,
  useColumns,
  useCursors,
  useDebounced,
  useLinkParams,
  usePerms,
} from "../../shared/khung";
import { copyCode } from "../../shared/copyCode";
import { subscribeMedia } from "../../shared/media";
import { CampaignForm } from "./CampaignForm";
import { CampaignPreview } from "./CampaignPreview";
import { CampaignRows, type RowProps } from "./CampaignTable";
import { CAMPAIGN_TOPIC, countCampaigns, listCampaigns, targetsQuery } from "./campaignApi";
import { CAMPAIGN_COLUMNS, CAMPAIGN_COLUMNS_KEY, NARROW_HIDDEN } from "./campaignColumns";
import { NAME_MAX, TABS } from "./campaignRules";
import { useCampaignJobs } from "./useCampaignJobs";

const NARROW = "(width < 1280px)";
const onNarrow = subscribeMedia(NARROW);
const isNarrow = () => window.matchMedia(NARROW).matches;

export function CampaignList() {
  const [sp, set] = useLinkParams();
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
  const pages = useCursors(filter);
  const query = { ...filter, ...pages.page };
  const list = useQuery({
    queryKey: queryKey(CAMPAIGN_TOPIC, "list", query),
    // Trạng thái đổi theo giờ, không có báo hiệu: vào màn là tải lại.
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => listCampaigns(query),
  });
  const rows = list.data?.items ?? [];
  // Tên danh mục cho cột Áp cho; danh mục ngoài 100 mục đầu thì cột ghi số lượng.
  const categories = useQuery({
    ...targetsQuery("category", "", 100),
    enabled: rows.some((c) => c.scope === "categories"),
  });
  const names = new Map((categories.data?.items ?? []).map((t) => [t.id, t.name]));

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
        <ListTabs
          label="Trạng thái chiến dịch"
          tabs={TABS}
          value={tab}
          counts={counts.data}
          onChange={(v) => {
            set({ tab: v === "all" ? "" : v });
          }}
        />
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
        <ListBody
          list={list}
          what="danh sách chiến dịch"
          at={`${pages.key} ${pages.cursor ?? ""}`}
          empty={
            rows.length > 0 ? null : (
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
            )
          }
        >
          <CampaignRows rows={rows} columns={columns} measure={columns.measure} phone={phone} row={row} />
        </ListBody>
        <ListPager
          list={{
            isPlaceholderData: list.isPlaceholderData,
            // Số đếm của tab không tính ô tìm, nên đang tìm thì không ghi tổng.
            data: list.data && {
              ...list.data,
              ...(q !== "" || counts.data === undefined ? {} : { total: counts.data[tab] }),
            },
          }}
          pages={pages}
          size={size}
          onSize={(v) => {
            set(sizeParam(v));
          }}
        />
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
