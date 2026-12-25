// Màn Tổng quan /bao-cao/tong-quan (plan docs/plan/tong-quan.md). Mỗi khối tự gọi dữ liệu, tự báo lỗi; khối thiếu quyền
// không render nên không gửi request.
import { Lock } from "lucide-react";
import { EmptyBlock, LoadingLines, PageHeader, usePerms } from "../../../shared/khung";
import { ChannelTable } from "./ChannelTable";
import { visibleBlocks } from "./overviewRules";
import { RevenueChart } from "./RevenueChart";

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
        <>
          {blocks.includes("channels") && (
            <ChannelTable canStores={can("inventory.read")} canOrders={can("order.read")} />
          )}
          {blocks.includes("chart") && <RevenueChart canOrders={can("order.read")} />}
        </>
      )}
    </div>
  );
}
