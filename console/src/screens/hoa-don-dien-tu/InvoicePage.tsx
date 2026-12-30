// Khung trang Hóa đơn điện tử (plan việc 1): ba tab theo thứ tự của Nhanh, tab nằm trên đường link. Tab nào thiếu quyền
// thì ẩn (việc 11).
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { Navigate, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyBlock, ListPending, PageHeader, usePerms } from "../../shared/khung";
import { INVOICE_PATH, INVOICE_PERM, entityQuery } from "../../shared/invoice";
import { InvoicesTab } from "./InvoicesTab";
import { ProductsTab } from "./ProductsTab";
import { SettingsTab } from "./SettingsTab";

const PAGE_TABS = [
  { key: "cai-dat", text: "Cài đặt", path: `${INVOICE_PATH}/cai-dat`, need: INVOICE_PERM.settings },
  { key: "san-pham", text: "Sản phẩm", path: `${INVOICE_PATH}/san-pham`, need: INVOICE_PERM.product },
  { key: "hoa-don", text: "Hóa đơn", path: INVOICE_PATH, need: INVOICE_PERM.read },
] as const;
type PageTab = (typeof PAGE_TABS)[number]["key"];

export function InvoicePage({ tab }: { tab: PageTab }) {
  const navigate = useNavigate();
  const { can, loaded } = usePerms();
  const tabs = PAGE_TABS.filter((t) => can(t.need));
  const manages = can(INVOICE_PERM.settings);
  // Pháp nhân chỉ người có quyền Cài đặt đọc được; người khác vào thẳng tab, máy chủ tự chặn việc cần pháp nhân.
  const entity = useQuery({ ...entityQuery, enabled: manages && tab !== "cai-dat" });
  const go = (key: string) => {
    const to = PAGE_TABS.find((t) => t.key === key);
    if (to !== undefined) void navigate(to.path);
  };
  // Mục menu mở tab Hóa đơn: người không có quyền xem danh sách thì sang tab đầu tiên mình có.
  const first = tabs[0];
  if (loaded && first !== undefined && !tabs.some((t) => t.key === tab)) return <Navigate to={first.path} replace />;

  return (
    <div className="flex min-h-0 flex-col gap-4 p-4 md:h-0 md:grow md:px-6 md:pt-5">
      <PageHeader title="Hóa đơn điện tử" sub="Xuất hóa đơn điện tử cho đơn hàng đã giao thành công" />
      <Tabs value={tab} onValueChange={go}>
        <div className="no-scrollbar overflow-x-auto border-b">
          <TabsList
            variant="line"
            aria-label="Phần của Hóa đơn điện tử"
            className="h-11 group-data-horizontal/tabs:h-11"
          >
            {tabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="flex-none px-3 max-md:h-11">
                {t.text}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      {tab === "cai-dat" ? (
        <SettingsTab />
      ) : manages && entity.data === undefined ? (
        <ListPending list={entity} what="pháp nhân xuất hóa đơn" />
      ) : manages && entity.data === null ? (
        <EmptyBlock
          icon={FileText}
          title="Chưa có pháp nhân xuất hóa đơn"
          text="Thêm pháp nhân và tài khoản hãng hóa đơn trước khi ghép sản phẩm, tạo hóa đơn."
          action={
            <Button
              onClick={() => {
                go("cai-dat");
              }}
            >
              Tới Cài đặt
            </Button>
          }
        />
      ) : tab === "san-pham" ? (
        <ProductsTab />
      ) : (
        <InvoicesTab />
      )}
    </div>
  );
}
