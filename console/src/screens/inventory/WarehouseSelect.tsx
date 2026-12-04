// Ô chọn kho của các màn Kho (Tồn kho, Phiếu kho): một lựa chọn mỗi kho API trả, tùy chọn thêm dòng "mọi kho" (giá
// trị rỗng) ở đầu.
import type { Warehouse } from "../../api";
import { SELECT_SEARCH_OVER, Select } from "../../ui";

/** Chữ gợi ý của ô chọn kho: nhiều kho thì ui `Select` thành ô gõ để tìm, cần chữ gợi ý (check-ui 658). */
export function warehouseSearchHint(count: number): string | undefined {
  return count > SELECT_SEARCH_OVER ? "Tìm kho theo tên…" : undefined;
}

export function WarehouseSelect(p: {
  warehouses: readonly Warehouse[];
  value: string;
  onChange: (id: string) => void;
  /** Nhãn đọc màn hình khi ô không nằm trong <label>. */
  ariaLabel?: string;
  /** Chữ của lựa chọn "mọi kho" (giá trị ""); không có thì không có lựa chọn này. */
  allLabel?: string;
}) {
  return (
    <select
      aria-label={p.ariaLabel}
      value={p.value}
      onChange={(e) => {
        p.onChange(e.target.value);
      }}
    >
      {p.allLabel !== undefined && <option value="">{p.allLabel}</option>}
      {p.warehouses.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
        </option>
      ))}
    </select>
  );
}

/** Ô "Kho" của màn bắt đầu phiên đếm (Kiểm kho, Mở sổ): mỗi kho một lựa chọn, ô gõ tìm khi có nhiều kho. */
export function WarehouseField(p: {
  warehouses: readonly Warehouse[];
  value: string;
  hint?: string;
  onChange: (id: string) => void;
}) {
  return (
    <Select
      label="Kho"
      placeholder={warehouseSearchHint(p.warehouses.length)}
      value={p.value}
      options={p.warehouses.map((w) => ({ value: w.id, label: w.name }))}
      hint={p.hint}
      onChange={p.onChange}
    />
  );
}
