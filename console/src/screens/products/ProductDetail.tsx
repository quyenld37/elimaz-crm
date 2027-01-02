// Chi tiết sản phẩm (plan việc 3): popup lớn trên danh sách, điện thoại là ngăn kéo, mở bằng ?xem=<id>&tab=<tab>&con=<id
// sản phẩm con>. Chỉ xem. Tab theo thứ tự của Nhanh; mỗi tab tự tải phần của nó.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { ChevronDown, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { getProduct } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ErrorBlock,
  FullDialog,
  LoadingLines,
  LockedItem,
  StatusBadge,
  TEXT_LATER,
  Thumb,
  thumbSrc,
  usePerms,
} from "../../shared/khung";
import { DetailHistory } from "./DetailHistory";
import { DetailImages } from "./DetailImages";
import { DetailInfo } from "./DetailInfo";
import { DetailMoves } from "./DetailMoves";
import { DetailPromotions } from "./DetailPromotions";
import { DetailStock } from "./DetailStock";
import { DetailWebsite } from "./WebsiteTab";
import { productRights } from "./productRights";
import { STATUS_CHIP } from "./productRules";

/** `need`: tab cần khóa này. */
const TABS = [
  { key: "tin", text: "Thông tin" },
  { key: "kho", text: "Tồn kho", need: "inventory.read" },
  { key: "anh", text: "Ảnh" },
  { key: "khuyen-mai", text: "Khuyến mại", need: "promotion.read" },
  { key: "website", text: "Website" },
  { key: "lich-su", text: "Lịch sử sửa", need: "catalog.log.read" },
  { key: "xnk", text: "XNK", need: "inventory.move_lines.read" },
] as const;

const ACTIONS = ["In mã vạch", "Sửa trên website", "Chia thuộc tính", "Tính lại số tồn"];

export interface ProductDetailProps {
  id: string;
  tab: string;
  /** Sản phẩm con đang lọc ở tab Tồn kho, XNK; "": cả sản phẩm. */
  variantId: string;
  onTab: (tab: string) => void;
  onVariant: (id: string) => void;
  onClose: () => void;
  onEdit: () => void;
  onAddVariant: () => void;
}

/** Màn hẹp: tab đang mở (mở thẳng bằng đường link) cuộn vào tầm nhìn. */
const showTab = (el: HTMLElement | null) => {
  el?.scrollIntoView({ block: "nearest", inline: "center" });
};

export function ProductDetail(p: ProductDetailProps) {
  const qc = useQueryClient();
  const { can, loaded } = usePerms();
  const canStock = can("inventory.read");
  const rights = productRights(can);
  const product = useQuery({
    queryKey: queryKey(TOPICS.product, "detail", p.id),
    queryFn: () => unwrap(getProduct({ path: { id: p.id } })),
  });
  const gone = product.error instanceof ApiError && product.error.status === 404;
  const { onClose } = p;
  useEffect(() => {
    if (!gone) return;
    toast.error("Sản phẩm này vừa bị xóa", { id: "san-pham-da-xoa", duration: 10_000 });
    void qc.invalidateQueries({ queryKey: queryKey(TOPICS.product, "rows") });
    onClose();
  }, [gone, onClose, qc]);

  const data = product.data;
  const tabs = TABS.filter((t) => !("need" in t) || can(t.need));
  const tab = tabs.find((t) => t.key === p.tab)?.key ?? "tin";
  const cover = data?.images.at(0);
  const chip = data === undefined ? undefined : STATUS_CHIP[data.status];

  return (
    <FullDialog title="Chi tiết sản phẩm" text="Thông tin, tồn kho, ảnh và lịch sử xuất nhập" onClose={p.onClose}>
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-3 md:px-6">
        <Thumb src={cover === undefined ? undefined : thumbSrc({ ...cover, imageId: cover.id })} className="size-12" />
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-base font-semibold">{data?.name ?? "Chi tiết sản phẩm"}</h2>
          {data !== undefined && chip !== undefined && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs wrap-anywhere text-foreground-mid tabular-nums">{data.code}</span>
              <StatusBadge hue={chip.hue}>{chip.label}</StatusBadge>
            </div>
          )}
        </div>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" className="md:order-last" onClick={p.onClose}>
          <X />
        </Button>
        {data !== undefined && (
          <div className="flex gap-2 max-md:w-full max-md:justify-end">
            {rights.edit && (
              <Button size="lg" onClick={p.onEdit}>
                <Pencil /> Sửa
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="lg">
                  Thao tác <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {ACTIONS.map((t) => (
                  <LockedItem key={t} text={t} />
                ))}
                <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </header>
      <Tabs value={tab} onValueChange={p.onTab}>
        <div className="no-scrollbar shrink-0 overflow-x-auto border-b bg-card">
          <TabsList
            variant="line"
            aria-label="Phần của sản phẩm"
            className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11 md:px-4"
          >
            {tabs.map((t) => (
              <TabsTrigger
                key={t.key}
                value={t.key}
                ref={t.key === tab ? showTab : undefined}
                className="flex-none px-3 after:bg-primary data-active:text-primary-strong"
              >
                {t.text}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
        <div className="mx-auto flex max-w-[90rem] min-w-0 flex-col gap-4">
          {data === undefined && product.isError ? (
            <ErrorBlock error={product.error} what="sản phẩm" onRetry={() => void product.refetch()} />
          ) : data === undefined || !loaded ? (
            <LoadingLines n={8} />
          ) : tab === "tin" ? (
            <DetailInfo
              product={data}
              canStock={canStock}
              canCost={can("catalog.cost.read")}
              canWholesale={can("catalog.wholesale.read")}
              {...(rights.edit && rights.update ? { onAddVariant: p.onAddVariant } : {})}
            />
          ) : tab === "kho" ? (
            <DetailStock product={data} variantId={p.variantId} onVariant={p.onVariant} />
          ) : tab === "anh" ? (
            <DetailImages product={data} canManage={rights.edit && rights.upload} />
          ) : tab === "khuyen-mai" ? (
            <DetailPromotions product={data} />
          ) : tab === "lich-su" ? (
            <DetailHistory product={data} />
          ) : tab === "website" ? (
            <DetailWebsite key={data.version} product={data} />
          ) : (
            <DetailMoves product={data} variantId={p.variantId} onVariant={p.onVariant} />
          )}
        </div>
      </div>
    </FullDialog>
  );
}
