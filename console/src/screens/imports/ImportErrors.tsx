// Bảng lỗi theo dòng của bản nhập (mockup docs/mockups/m1/nhap-excel.html, trạng thái C): Dòng, Cột, Lỗi. Câu lỗi
// do máy chủ viết sẵn tiếng Việt (CatalogImportError.message), hiện nguyên văn như chữ thường.
import type { CatalogImportError } from "../../api";
import { DataTable, type DataColumn } from "../../ui";
import { columnText, rowText } from "./importRules";

type Row = CatalogImportError & { i: number };

const COLUMNS: readonly DataColumn<Row>[] = [
  { key: "row", header: "Dòng", width: "80px", phone: "title", cell: (e) => <b className="num">{rowText(e.row)}</b> },
  { key: "column", header: "Cột", width: "160px", phone: "value", cell: (e) => columnText(e.column) },
  { key: "message", header: "Lỗi", phone: "meta", cell: (e) => e.message },
];

export function ImportErrors({ errors }: { errors: readonly CatalogImportError[] }) {
  // Cùng dòng, cùng cột có thể lặp: khóa kèm số thứ tự.
  const rows: Row[] = errors.map((e, i) => ({ ...e, i }));
  return <DataTable caption="Lỗi theo dòng" columns={COLUMNS} rows={rows} rowKey={(e) => String(e.i)} />;
}
