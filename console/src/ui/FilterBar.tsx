// Thanh lọc (Task 569, mockup mục 8; H2 ux-0312 chủ shop duyệt 03/12: nút "Bộ lọc"): ô tìm, nút Bộ lọc (kèm số bộ lọc đang áp), mỗi bộ lọc đang áp là một thẻ có × bỏ
// riêng, "Bỏ mọi bộ lọc" khi có từ hai thẻ. Khung lọc chi tiết (`panel`) do màn dựng, chỉ hiện khi mở.
import type { ReactNode } from "react";
import { Button } from "./Button";
import { RemovableChip } from "./Display";
import { SearchField, type SearchFieldProps } from "./Fields";

export interface FilterChip {
  key: string;
  label: string;
}

export interface FilterBarProps {
  search: SearchFieldProps;
  filterCount?: number;
  filtersOpen?: boolean;
  onToggleFilters?: () => void;
  chips?: readonly FilterChip[];
  onRemoveChip?: (key: string) => void;
  onClearAll?: () => void;
  /** Khung lọc chi tiết, hiện dưới thanh khi `filtersOpen`. */
  panel?: ReactNode;
  /** Phần đặt cạnh nút Lọc trên cùng hàng (Task 646), vd. ô chọn kỳ của Báo cáo. */
  extra?: ReactNode;
}

export function FilterBar({
  search,
  filterCount = 0,
  filtersOpen = false,
  onToggleFilters,
  chips = [],
  onRemoveChip,
  onClearAll,
  panel,
  extra,
}: FilterBarProps) {
  return (
    <div className="ui-fb grid gap-2">
      <div className="ui-fb-row flex flex-wrap items-start gap-2">
        <div className="ui-fb-search min-w-0 flex-[1_1_220px]">
          <SearchField {...search} />
        </div>
        {onToggleFilters !== undefined && (
          <Button aria-expanded={filtersOpen} onClick={onToggleFilters}>
            {filterCount > 0 ? `Bộ lọc · ${String(filterCount)}` : "Bộ lọc"}
          </Button>
        )}
        {extra !== undefined && <div className="ui-fb-extra flex min-w-0 flex-wrap items-start gap-2">{extra}</div>}
      </div>
      {filtersOpen && panel !== undefined && (
        <div className="ui-fb-panel rounded-box border border-rule bg-surface p-4">{panel}</div>
      )}
      {chips.length > 0 && (
        <div className="ui-fb-chips flex flex-wrap items-center gap-1.5">
          {chips.map((c) =>
            onRemoveChip === undefined ? (
              <span
                className="ui-chip ui-chip-soft inline-flex min-h-6 items-center rounded-full bg-surface px-2.5 font-body text-xs font-medium whitespace-nowrap text-ink"
                key={c.key}
              >
                {c.label}
              </span>
            ) : (
              <RemovableChip
                key={c.key}
                removeLabel={`Bỏ lọc ${c.label}`}
                onRemove={() => {
                  onRemoveChip(c.key);
                }}
              >
                {c.label}
              </RemovableChip>
            ),
          )}
          {chips.length >= 2 && onClearAll !== undefined && (
            <Button size="sm" variant="text" onClick={onClearAll}>
              Bỏ mọi bộ lọc
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
