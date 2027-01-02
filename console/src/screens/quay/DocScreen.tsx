// Khung của một danh sách chứng từ quầy (Bán lẻ, Trả hàng): đầu màn, bộ lọc như Nhanh (ID hóa đơn, Cửa hàng, Thời gian,
// Khách hàng, Sản phẩm), thân danh sách, chân trang. Bấm một dòng mở chi tiết hóa đơn tại chỗ.
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listWarehouses } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import {
  EmptyBlock,
  ListBody,
  ListPager,
  PageHeader,
  RANGES,
  RangeOptions,
  SearchBox,
  rangeQuery,
  useDialogLink,
  usePerms,
  vnMidnight,
  keptState,
} from "../../shared/khung";
import { BillDetailHost } from "./BillDetail";
import { BILL_OPENERS, BILL_PARAM, useDocFilter, useDocList, type DocPage, type DocQuery } from "./billParts";

/** Ô Cửa hàng: đợt đầu chỉ một kho, chọn sẵn, không đổi được. */
function StoreSelect() {
  const can = usePerms().can("inventory.read");
  const q = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    enabled: can,
    queryFn: () => unwrap(listWarehouses()),
  });
  const name = q.data?.find((w) => w.status === "active")?.name ?? "Cửa hàng";
  return (
    <Select value="one" disabled>
      <SelectTrigger aria-label="Cửa hàng" className="data-[size=default]:h-9 max-md:w-full md:w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="one">{name}</SelectItem>
      </SelectContent>
    </Select>
  );
}

const useKeptTexts = keptState({ code: "", customer: "", product: "" });
const useKeptSize = keptState("50");

export function DocScreen<T>({
  title,
  actions,
  tabs,
  topic,
  what,
  empty,
  fetch,
  children,
}: {
  title: string;
  actions: ReactNode;
  /** Hàng tab trên bộ lọc. */
  tabs?: ReactNode;
  topic: string;
  /** Tên danh sách trong câu báo lỗi: "danh sách hóa đơn". */
  what: string;
  empty: { title: string; text: string };
  fetch: (q: DocQuery) => Promise<DocPage<T>>;
  /** Vẽ các dòng; `today` là 0 giờ hôm nay, `open` mở chi tiết hóa đơn tại chỗ. */
  children: (rows: readonly T[], today: number, open: (billId: string) => void) => ReactNode;
}) {
  const [sp, change] = useDialogLink(BILL_OPENERS);
  const today = vnMidnight(useNow(), 0);
  const range = RANGES.find((r) => r === sp.get("ky")) ?? "30d";
  const [texts, setTexts] = useKeptTexts();
  const [size, setSize] = useKeptSize();
  const filter = { ...rangeQuery(range, today), ...useDocFilter(texts), limit: Number(size) };
  const { pages, list } = useDocList(topic, filter, fetch);
  const rows = list.data?.items ?? [];
  const box = (key: keyof typeof texts, label: string, placeholder: string) => (
    <SearchBox
      label={label}
      placeholder={placeholder}
      maxLength={50}
      className="min-w-40 flex-1"
      value={texts[key]}
      onChange={(v) => {
        setTexts((t) => ({ ...t, [key]: v }));
      }}
    />
  );
  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title={title} actions={actions} />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        {tabs}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          {box("code", "ID hóa đơn", "ID hóa đơn")}
          <StoreSelect />
          <Select
            value={range}
            onValueChange={(v) => {
              change({ ky: v === "30d" ? "" : v });
            }}
          >
            <SelectTrigger aria-label="Thời gian" className="data-[size=default]:h-9 max-md:w-full md:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <RangeOptions />
            </SelectContent>
          </Select>
          {box("customer", "Khách hàng", "Tên hoặc SĐT khách")}
          {box("product", "Sản phẩm", "Tên hoặc mã sản phẩm")}
        </div>
        <ListBody
          list={list}
          what={what}
          at={pages.key + String(pages.cursors.length)}
          empty={rows.length === 0 ? <EmptyBlock {...empty} /> : null}
        >
          {children(rows, today, (billId) => {
            change({ [BILL_PARAM]: billId });
          })}
        </ListBody>
        <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      </Card>
      <BillDetailHost />
    </div>
  );
}
