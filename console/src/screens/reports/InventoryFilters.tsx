// Thanh tab và bộ lọc dùng chung của màn Tồn và xuất nhập tồn (Task 241, M6-18; mockup ton-kho.html: .tabs, .rep-f).
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Notice, SELECT_SEARCH_OVER, Segmented, Select, TextField } from "../../ui";
import { SEARCH_DELAY_MS, useDebounced } from "../inventory/Balances";
import { useReportWarehouses } from "./inventoryData";
import { useReportAccess } from "./reportAccess";

export const TAB_STOCK = "ton";
export const TAB_MOVEMENTS = "xuat-nhap-ton";
export const MAX_SKU = 64;

/** B6: Tồn / Xuất nhập tồn là nút chọn hai lựa chọn, đầu hàng bộ lọc (không còn hàng thẻ thứ hai). */
export function InventoryTabs({ tab }: { tab: typeof TAB_STOCK | typeof TAB_MOVEMENTS }) {
  const [, setSp] = useSearchParams();
  return (
    <Segmented
      label="Báo cáo tồn"
      value={tab}
      onChange={(t) => {
        if (t === tab) return;
        setSp(t === TAB_STOCK ? {} : { tab: t });
      }}
      options={[
        { value: TAB_STOCK, label: "Tồn" },
        { value: TAB_MOVEMENTS, label: "Xuất nhập tồn" },
      ]}
    />
  );
}

export interface SkuFilter {
  /** Kho đang chọn (rỗng: mọi kho). */
  warehouseId: string;
  setWarehouseId: (id: string) => void;
  /** Chữ đang gõ trong ô mã SKU. */
  text: string;
  setText: (t: string) => void;
  /** Đầu mã SKU đã bỏ dấu cách, sau 300 ms ngừng gõ; rỗng thì không gửi. */
  q: string;
}

/** Kho (nằm trên địa chỉ, ?kho=) và đầu mã SKU (gõ xong 300 ms mới gửi). */
export function useSkuFilter(): SkuFilter {
  const [sp, setSp] = useSearchParams();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim().slice(0, MAX_SKU), SEARCH_DELAY_MS);
  const warehouseId = sp.get("kho") ?? "";
  const setWarehouseId = (id: string) => {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === "") next.delete("kho");
        else next.set("kho", id);
        return next;
      },
      { replace: true },
    );
  };
  return { warehouseId, setWarehouseId, text, setText, q };
}

/** Ô "Mã SKU bắt đầu bằng" (bộ lọc của báo cáo tồn và hộp xuất danh sách sản phẩm). */
export function SkuInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <TextField
      label="Mã SKU bắt đầu bằng"
      placeholder="VD: AO-A"
      maxLength={MAX_SKU}
      value={value}
      onChange={onChange}
    />
  );
}

export function InventoryFilters({
  tab,
  filter,
  children,
}: {
  tab: typeof TAB_STOCK | typeof TAB_MOVEMENTS;
  filter: SkuFilter;
  children?: React.ReactNode;
}) {
  const warehouses = useReportWarehouses();
  const options = [
    { value: "", label: "Mọi kho" },
    ...(warehouses.data ?? []).map((w) => ({ value: w.id, label: w.name })),
  ];
  return (
    <div className="rep-f">
      <InventoryTabs tab={tab} />
      {children}
      <Select
        label="Kho"
        value={filter.warehouseId}
        options={options}
        // Trên 7 kho ô thành ô có tìm: cần chữ gợi ý (dưới đó là ô chọn thường, đã có dòng "Mọi kho").
        {...(options.length > SELECT_SEARCH_OVER ? { placeholder: "Mọi kho, hoặc gõ tên kho" } : {})}
        onChange={filter.setWarehouseId}
      />
      <SkuInput value={filter.text} onChange={filter.setText} />
    </div>
  );
}

/** Dòng "Phạm vi" cho người chỉ có quyền đọc tồn của một số kho (mockup trạng thái D). */
export function WarehouseScope() {
  const access = useReportAccess();
  const warehouses = useReportWarehouses();
  if (!access.known || access.inventoryAll || access.inventoryWarehouseIds.length === 0) return null;
  const names = access.inventoryWarehouseIds.map(
    (id) => warehouses.data?.find((w) => w.id === id)?.name ?? "kho được giao",
  );
  return (
    <Notice tone="info">
      {`Phạm vi: ${names.join(", ")}. Ô chọn kho chỉ có kho của bạn. Xuất tệp cần quyền xuất ở phạm vi toàn shop.`}
    </Notice>
  );
}
