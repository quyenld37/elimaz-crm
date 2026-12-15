// Phân trang số (Task 569, mockup mục 4): cho báo cáo, nhật ký cần nhảy trang. Danh sách làm việc dùng "Tải thêm"
// của DataTable, không dùng cái này.
export function pageWindow(page: number, count: number): (number | "…")[] {
  const set = new Set<number>([1, count, page - 1, page, page + 1]);
  if (page <= 3) for (const n of [2, 3]) set.add(n);
  if (page >= count - 2) for (const n of [count - 1, count - 2]) set.add(n);
  const nums = [...set].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  nums.forEach((n, i) => {
    const prev = nums[i - 1];
    if (prev !== undefined && n - prev === 2) out.push(prev + 1);
    else if (prev !== undefined && n - prev > 2) out.push("…");
    out.push(n);
  });
  return out;
}

export interface PagerProps {
  /** Trang hiện tại, từ 1. */
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
  pageSize?: number;
  pageSizes?: readonly number[];
  onPageSize?: (size: number) => void;
  /** Đang tải lại: khóa mọi nút. */
  disabled?: boolean;
}

export function Pager({ page, pageCount, onPage, pageSize, pageSizes, onPageSize, disabled = false }: PagerProps) {
  const sizeable = onPageSize !== undefined && pageSizes !== undefined && pageSize !== undefined;
  if (pageCount <= 1 && !sizeable) return null;
  return (
    <nav className="ui-pager" aria-label="Phân trang">
      <button
        type="button"
        className="ui-pg"
        aria-label="Trang trước"
        disabled={disabled || page <= 1}
        onClick={() => {
          onPage(page - 1);
        }}
      >
        ‹
      </button>
      {pageWindow(page, pageCount).map((n, i) =>
        n === "…" ? (
          <span key={`gap${String(i)}`} className="ui-pg-gap" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={n}
            type="button"
            className={n === page ? "ui-pg ui-pg-on" : "ui-pg"}
            aria-label={`Trang ${String(n)}`}
            aria-current={n === page ? "page" : undefined}
            disabled={disabled}
            onClick={() => {
              onPage(n);
            }}
          >
            {n}
          </button>
        ),
      )}
      <button
        type="button"
        className="ui-pg"
        aria-label="Trang sau"
        disabled={disabled || page >= pageCount}
        onClick={() => {
          onPage(page + 1);
        }}
      >
        ›
      </button>
      {sizeable && (
        <label className="ui-pg-size muted">
          <span className="select-wrap">
            <select
              aria-label="Số dòng mỗi trang"
              value={pageSize}
              disabled={disabled}
              onChange={(e) => {
                onPageSize(Number(e.target.value));
              }}
            >
              {pageSizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </span>
          dòng / trang
        </label>
      )}
    </nav>
  );
}
