// Thân của một báo cáo tồn đã tải xong (Task 241, M6-18): dòng "meta", bảng cuộn ảo hay câu trống, lỗi và nút "Tải thêm"
// của trang sau, chú thích công thức. Dùng chung cho Tồn và Xuất nhập tồn.
import type { ReactNode } from "react";
import { Button, DataTable, type DataColumn } from "../../ui";
import { usePhone } from "../inventory/m7Parts";
import { CalcNote } from "./CalcNote";
import { count } from "./format";
import type { MorePages } from "./useMorePages";

/** Mọi dòng một hàng chữ (tên cắt bằng dấu …), cao cố định nên không cần đo lại từng dòng. */
const ROW_HEIGHT = 41;

export interface PagedReportProps<T> {
  /** Câu bên trái dòng meta (giờ cập nhật hay kỳ). */
  meta: string;
  label: string;
  more: MorePages<T>;
  columns: readonly DataColumn<T>[];
  rowKey: (row: T) => string;
  empty: ReactNode;
  footnote: string;
}

export function PagedReport<T>({ meta, label, more, columns, rowKey, empty, footnote }: PagedReportProps<T>) {
  // Điện thoại: bảng thành thẻ (DESIGN.md), nên không cuộn ảo (bảng ảo giữ dạng bảng cuộn ngang); thêm dòng bằng nút
  // "Tải thêm" như trên laptop.
  const phone = usePhone();
  return (
    <>
      <div className="meta">
        <span>{meta}</span>
        <span>{`${count(more.rows.length)} mã hàng${more.hasMore ? ", còn nữa" : ""}`}</span>
      </div>
      {more.rows.length === 0 ? (
        empty
      ) : (
        <DataTable<T>
          caption={label}
          rows={more.rows}
          columns={columns}
          rowKey={rowKey}
          {...(phone
            ? {}
            : {
                virtual: {
                  rowHeight: ROW_HEIGHT,
                  ...(more.hasMore && !more.loading && more.error === null ? { onNearEnd: more.loadMore } : {}),
                },
              })}
        />
      )}
      {more.error !== null && <p className="field-err">{more.error}</p>}
      {more.hasMore && (
        <div className="row">
          <Button loading={more.loading} loadingLabel="Đang tải thêm…" onClick={more.loadMore}>
            Tải thêm
          </Button>
        </div>
      )}
      <CalcNote>
        <p className="xs muted">{footnote}</p>
      </CalcNote>
    </>
  );
}
