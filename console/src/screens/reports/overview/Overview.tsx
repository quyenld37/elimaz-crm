// Màn Tổng quan /bao-cao/tong-quan (plan docs/plan/tong-quan.md). Mỗi khối tự gọi dữ liệu, tự báo lỗi; khối thiếu quyền
// không render nên không gửi request. Màn rộng: hai cột như Nhanh, Đơn mới ở cột phải. Hẹp hơn: một cột, Kênh bán
// trên cùng, rồi Đơn hàng và Đơn mới vì là việc cần làm ngay.
import { Lock } from "lucide-react";
import { cn } from "cn";
import { EmptyBlock, LoadingLines, PageHeader, Section, usePerms } from "../../../shared/khung";
import { ChannelTable } from "./ChannelTable";
import { LatestOrders } from "./LatestOrders";
import { OrderBlock } from "./OrderBlock";
import { visibleBlocks, type BlockKey } from "./overviewRules";
import { RevenueChart } from "./RevenueChart";
import { StockBlock } from "./StockBlock";
import { TopSellers } from "./TopSellers";

/** Danh sách thông báo của Nhanh: chưa làm, hiện có khóa. */
function Notices() {
  return (
    <Section
      title="Danh sách thông báo"
      aside={<Lock aria-label="Đang khóa" className="size-4 text-muted-foreground" />}
    >
      <p className="text-muted-foreground">Mục này sẽ làm sau.</p>
    </Section>
  );
}

function Blocks({ blocks, can }: { blocks: readonly BlockKey[]; can: (permission: string) => boolean }) {
  const has = (k: BlockKey) => blocks.includes(k);
  const side = has("latest");
  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        side && "min-[1500px]:grid min-[1500px]:grid-cols-[minmax(0,1fr)_320px] min-[1500px]:items-start",
      )}
    >
      {/* Một cột thì hai khung này tan ra, thứ tự khối theo lớp order. */}
      <div className="contents min-[1500px]:flex min-[1500px]:min-w-0 min-[1500px]:flex-col min-[1500px]:gap-6">
        {has("channels") && (
          <div className="max-[1499px]:-order-3">
            <ChannelTable
              canStores={can("inventory.read")}
              canOrders={can("order.read")}
              canCost={can("catalog.cost.read")}
            />
          </div>
        )}
        {has("chart") && <RevenueChart canOrders={can("order.read")} />}
        {has("orders") && (
          <div className="max-[1499px]:-order-2">
            <OrderBlock />
          </div>
        )}
        {has("top") && <TopSellers canOpen={can("catalog.read")} revenue={can("report.revenue.read")} />}
        {has("stock") && <StockBlock canCost={can("catalog.cost.read")} />}
      </div>
      {side && (
        <div className="contents min-[1500px]:flex min-[1500px]:min-w-0 min-[1500px]:flex-col min-[1500px]:gap-6">
          <div className="max-[1499px]:-order-1">
            <LatestOrders />
          </div>
          <Notices />
        </div>
      )}
      {!side && <Notices />}
    </div>
  );
}

export function Overview() {
  const { loaded, can } = usePerms();
  const blocks = visibleBlocks(can);
  return (
    <div className="flex flex-col gap-6 p-4 md:px-6 md:pt-5">
      <PageHeader title="Tổng quan" />
      {!loaded ? (
        <LoadingLines n={6} />
      ) : blocks.length === 0 ? (
        <EmptyBlock icon={Lock} title="Bạn chưa có quyền xem số liệu ở trang này" />
      ) : (
        <Blocks blocks={blocks} can={can} />
      )}
    </div>
  );
}
