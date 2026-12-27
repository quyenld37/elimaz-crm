// Tab Phân quyền xem dữ liệu: 18 công tắc đúng tên, câu mô tả, thứ tự của Nhanh. Bật tắt là lưu ngay, không hỏi lại.
// Công tắc chưa có dữ liệu để lọc thì khóa.
import { useQuery } from "@tanstack/react-query";
import { Lock, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import { ApiError } from "../../app/errors";
import { EmptyBlock, ErrorBlock, LoadingLines } from "../../shared/khung";
import { AdvancedDays } from "./AdvancedDays";
import { getViewLimits } from "./pendingApi";
import { VIEW_KEY, useSaveViewLimits } from "./useSaveViewLimits";

interface Limit {
  name: string;
  text: string;
  /** Không có: công tắc khóa. */
  field?: "ownOrders" | "salesAssignedOnly" | "openOtherOrders";
  /** Nhanh có nút Cài đặt nâng cao. */
  advanced?: true;
}

const LIMITS: readonly Limit[] = [
  { name: "Danh sách khách hàng", text: "Chỉ thấy khách gắn cho mình phụ trách" },
  { name: "Danh sách khách hàng", text: 'Chỉ thấy khách có "cửa hàng mua cuối cùng" là cửa hàng mình quản lý' },
  { name: "Danh sách phiếu XNK nháp", text: "Chỉ thấy yêu cầu xuất nhập kho do mình tạo" },
  { name: "Danh sách phiếu XNK", text: "Chỉ thấy phiếu do mình tạo" },
  { name: "Báo cáo doanh thu theo nhân viên", text: "Cho xem doanh thu của nhân viên khác" },
  { name: "Báo cáo doanh thu theo cửa hàng", text: "Cho xem doanh số mọi cửa hàng" },
  {
    name: "Báo cáo đơn hàng theo kênh bán",
    text: "Cho xem doanh số mọi nhân viên, không giới hạn theo đơn mình tạo",
  },
  { name: "Hóa đơn bán sỉ", text: "Chỉ thấy hóa đơn do mình tạo", advanced: true },
  { name: "Hóa đơn bán sỉ", text: "Nhân viên bán hàng chỉ thấy hóa đơn gắn cho mình" },
  { name: "Hóa đơn bán lẻ", text: "Chỉ thấy hóa đơn do mình tạo", advanced: true },
  { name: "Hóa đơn bán lẻ", text: "Nhân viên bán hàng chỉ thấy hóa đơn gắn cho mình" },
  { name: "Danh sách đơn hàng", text: "Chỉ thấy đơn do mình tạo", field: "ownOrders", advanced: true },
  { name: "Danh sách đơn hàng", text: "Nhân viên bán hàng chỉ thấy đơn gắn cho mình", field: "salesAssignedOnly" },
  {
    name: "Chi tiết đơn hàng",
    text: "Cho xem chi tiết đơn của người khác khi đang giới hạn danh sách theo người tạo",
    field: "openOtherOrders",
  },
  { name: "Công nợ khách hàng", text: "Chỉ thấy công nợ của khách gắn cho mình" },
  { name: "Danh sách sản phẩm trên các sàn", text: "Nhân viên bán hàng chỉ thấy sản phẩm gắn cho mình" },
  { name: "Cài đặt xem tồn kho", text: "Chỉ xem tồn của kho mình quản lý", advanced: true },
  {
    name: "Giới hạn giờ xem báo cáo của thu ngân",
    text: "Chỉ xem báo cáo bán lẻ trong khung giờ nhất định",
  },
];

export function ViewLimitsTab() {
  const query = useQuery({ queryKey: VIEW_KEY, queryFn: getViewLimits });
  const { save, busy, sending } = useSaveViewLimits();
  const [advanced, setAdvanced] = useState(false);
  const data = query.data;

  if (data === undefined) {
    // Máy chủ chưa có PQ-5.
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyBlock icon={Lock} title="Phần này chưa dùng được" text="Làm xong sẽ mở ở đúng chỗ này." />;
    }
    return query.isError ? (
      <ErrorBlock error={query.error} what="cài đặt xem dữ liệu" onRetry={() => void query.refetch()} />
    ) : (
      <div className="p-4">
        <LoadingLines n={10} />
      </div>
    );
  }
  // Đang lưu thì vẽ bản vừa bấm; lỗi là tự về bản đang lưu.
  const shown = sending ?? data;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ul>
        {LIMITS.map(({ name, text, field, advanced: more }, i) => {
          const id = `xem-${String(i)}`;
          const locked = field === undefined;
          return (
            <li key={id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 last:border-b-0">
              <div className={cn("min-w-0 flex-1 max-md:basis-3/4", locked && "text-muted-foreground")}>
                <Label htmlFor={id} className="leading-5 font-semibold">
                  {name}
                </Label>
                <p id={`${id}-mo-ta`} className={cn("break-words", !locked && "text-foreground-mid")}>
                  {text}
                </p>
              </div>
              {more === true && (
                <Button
                  variant="outline"
                  className="max-md:order-last max-md:h-11"
                  disabled={locked || busy}
                  onClick={() => {
                    setAdvanced(true);
                  }}
                >
                  <SlidersHorizontal /> Cài đặt nâng cao
                </Button>
              )}
              <span className="flex w-14 shrink-0 items-center justify-end gap-2">
                {locked && <Lock aria-label="Đang khóa, sẽ làm sau" className="size-3.5 text-muted-foreground" />}
                <Switch
                  id={id}
                  aria-label={`${name}: ${text}`}
                  aria-describedby={`${id}-mo-ta`}
                  checked={!locked && shown[field]}
                  disabled={locked || busy}
                  onCheckedChange={(on) => {
                    if (field !== undefined) void save({ ...data, [field]: on });
                  }}
                />
              </span>
            </li>
          );
        })}
      </ul>
      {advanced && (
        <AdvancedDays
          limits={data}
          onClose={() => {
            setAdvanced(false);
          }}
        />
      )}
    </div>
  );
}
