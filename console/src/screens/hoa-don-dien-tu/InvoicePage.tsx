// Khung trang Hóa đơn điện tử (plan việc 1): ba tab theo thứ tự của Nhanh, tab nằm trên đường link.
import { useEffect } from "react";
import { FileText } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyBlock, PageHeader } from "../../shared/khung";
import { demoEmpty, useInvoiceDemo } from "../../shared/invoiceDemo";
import { InvoicesTab } from "./InvoicesTab";
import { ProductsTab } from "./ProductsTab";
import { SettingsTab } from "./SettingsTab";

export const INVOICE_PATH = "/kenh-ban/hoa-don-dien-tu";

const PAGE_TABS = [
  { key: "cai-dat", text: "Cài đặt", path: `${INVOICE_PATH}/cai-dat` },
  { key: "san-pham", text: "Sản phẩm", path: `${INVOICE_PATH}/san-pham` },
  { key: "hoa-don", text: "Hóa đơn", path: INVOICE_PATH },
] as const;
type PageTab = (typeof PAGE_TABS)[number]["key"];

export function InvoicePage({ tab }: { tab: PageTab }) {
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const { entity } = useInvoiceDemo();
  const empty = sp.get("mau") === "trong";
  useEffect(() => {
    if (empty) demoEmpty();
  }, [empty]);
  const go = (key: string) => {
    const to = PAGE_TABS.find((t) => t.key === key);
    if (to !== undefined) void navigate(to.path);
  };

  return (
    <div className="flex min-h-0 flex-col gap-4 p-4 md:h-0 md:grow md:px-6 md:pt-5">
      <PageHeader title="Hóa đơn điện tử" sub="Dữ liệu giả để xem màn, chưa gửi hãng hóa đơn nào" />
      <Tabs value={tab} onValueChange={go}>
        <div className="no-scrollbar overflow-x-auto border-b">
          <TabsList
            variant="line"
            aria-label="Phần của Hóa đơn điện tử"
            className="h-11 group-data-horizontal/tabs:h-11"
          >
            {PAGE_TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="flex-none px-3 max-md:h-11">
                {t.text}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      {tab === "cai-dat" ? (
        <SettingsTab />
      ) : entity === null ? (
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
