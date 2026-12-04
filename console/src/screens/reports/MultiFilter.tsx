// Bộ lọc nhiều lựa chọn của Báo cáo đơn (Task 240, M6-17; B3 mockup ux-2911/nhom-bao-cao-tien.html): nút "Lọc" mở MỘT
// khung có đủ nhóm tích chọn và một nút "Áp dụng" (một lần tải cho cả lần chọn); bộ lọc đang áp là chip có × gỡ riêng
// từng nhóm. Không có ô gõ chữ: danh sách lấy từ getSalesReportFilters, đã giới hạn theo phạm vi người xem ở máy chủ.
import { useState } from "react";
import { Button, Checkbox, RemovableChip } from "../../ui";
import type { SalesReportFilters } from "../../api";
import {
  FILTER_FIELDS,
  MAX_PICKED,
  carrierLabel,
  hasFilters,
  noFilters,
  type FilterField,
  type OrderFilters,
} from "./salesTables";

interface Option {
  id: string;
  name: string;
}

const CHANNELS: readonly Option[] = [
  { id: "facebook", name: "Facebook" },
  { id: "web", name: "Website" },
  { id: "manual", name: "Nhập tay" },
];

/** Lựa chọn của một bộ lọc; mã đã chọn mà danh sách chưa có (chưa tải xong, đã bị xóa) vẫn hiện, bằng chính mã. */
function optionsOf(field: FilterField, lists: SalesReportFilters | undefined, picked: readonly string[]): Option[] {
  const base = baseOptions(field, lists);
  const known = new Set(base.map((o) => o.id));
  return [...base, ...picked.filter((p) => !known.has(p)).map((p) => ({ id: p, name: p }))];
}

function baseOptions(field: FilterField, lists: SalesReportFilters | undefined): Option[] {
  switch (field) {
    case "channel":
      return [...CHANNELS];
    case "sourceId":
      return lists?.sources ?? [];
    case "careBy":
    case "createdBy":
      return lists?.staff ?? [];
    case "pageId":
      return lists?.pages ?? [];
    case "carrierKey":
      return [
        ...(lists?.carrierKeys ?? []).map((k) => ({ id: k, name: carrierLabel(k) })),
        { id: "unknown", name: "Chưa gửi hãng" },
      ];
  }
}

export interface MultiFilterProps {
  value: OrderFilters;
  lists: SalesReportFilters | undefined;
  onChange: (next: OrderFilters) => void;
  disabled?: boolean;
  /** Chữ nút mở khung (mặc định "Bộ lọc"; điện thoại đã có nút Bộ lọc bên ngoài nên đổi để không trùng tên). */
  label?: string;
}

export function MultiFilter({ value, lists, onChange, disabled = false, label = "Bộ lọc" }: MultiFilterProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<OrderFilters>(value);
  const active = FILTER_FIELDS.filter((f) => value[f.field].length > 0);

  const toggle = (field: FilterField, id: string, on: boolean) => {
    setDraft((d) => ({ ...d, [field]: on ? [...d[field], id] : d[field].filter((x) => x !== id) }));
  };
  const apply = () => {
    onChange(draft);
    setOpen(false);
  };
  const names = (field: FilterField): string =>
    optionsOf(field, lists, value[field])
      .filter((o) => value[field].includes(o.id))
      .map((o) => o.name)
      .join(", ");

  return (
    <div className="ms-root">
      <div className="chips">
        <Button
          aria-expanded={open}
          disabled={disabled}
          onClick={() => {
            // Mở khung thì bắt đầu từ bộ lọc đang áp.
            if (!open) setDraft(value);
            setOpen(!open);
          }}
        >
          {active.length > 0 ? `${label} · ${String(active.length)}` : label}
        </Button>
        {active.map((f) => (
          <RemovableChip
            key={f.field}
            disabled={disabled}
            removeLabel={`Bỏ lọc ${f.label}`}
            onRemove={() => {
              setOpen(false);
              onChange({ ...value, [f.field]: [] });
            }}
          >
            {`${f.label}: ${names(f.field)}`}
          </RemovableChip>
        ))}
        {hasFilters(value) && (
          <Button
            variant="text"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onChange(noFilters());
            }}
          >
            Bỏ lọc
          </Button>
        )}
      </div>
      {open && (
        <div className="ms-panel stack-sm">
          {FILTER_FIELDS.map((f) => (
            <div className="ms" role="group" aria-label={`Lọc theo ${f.label}`} key={f.field}>
              <span className="small label">{f.label}</span>
              {optionsOf(f.field, lists, draft[f.field]).map((o) => (
                <Checkbox
                  key={o.id}
                  label={o.name}
                  checked={draft[f.field].includes(o.id)}
                  disabled={!draft[f.field].includes(o.id) && draft[f.field].length >= MAX_PICKED}
                  onChange={(on) => {
                    toggle(f.field, o.id, on);
                  }}
                />
              ))}
            </div>
          ))}
          <div className="row ms-actions">
            <Button
              variant="text"
              onClick={() => {
                setDraft(noFilters());
              }}
            >
              Bỏ chọn
            </Button>
            <Button variant="primary" onClick={apply}>
              Áp dụng
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
