// Tab Xuất nhập tồn của /bao-cao/ton-kho (Task 241, M6-18; mockup docs/m6/mockup/ton-kho.html trạng thái C; BC03).
// Kỳ (cùng bộ chọn kỳ của các báo cáo khác), kho, đầu mã SKU; bảng đầu kỳ, nhập, nhập trả, xuất bán, xuất khác, kiểm kho /
// điều chỉnh (có dấu), cuối kỳ. Mọi số do máy chủ tính; màn không tính lại cuối kỳ.
import { getInventoryMovements, type InventoryMovementRow, type InventoryMovements } from "../../api";
import { unwrap } from "../../app/errors";
import { InventoryFilters, TAB_MOVEMENTS, WarehouseScope, useSkuFilter } from "./InventoryFilters";
import { ReportPeriodPicker, SalesReportPage } from "./SalesReportPage";
import { PagedReport } from "./PagedReport";
import { ReportBanners } from "./ReportBanners";
import { Notice, type DataColumn, Tip } from "../../ui";
import { count, dayLabel } from "./format";
import { STOCK_PAGE, inventoryRunApi, inventoryRunFile, parseMovements, useReportWarehouses } from "./inventoryData";
import { useMorePages } from "./useMorePages";
import { useReport } from "./useReport";
import { useReportPeriod } from "./useReportPeriod";
import { useExportRun } from "./useRunNotice";

const SUB = "Nhập, xuất và kiểm kho của từng mã hàng trong một kỳ, từ tồn đầu kỳ tới tồn cuối kỳ.";

/** Số có dấu cho kiểm kho / điều chỉnh: −1, +2, 0. */
export function signed(n: number): string {
  if (n < 0) return `−${count(-n)}`;
  return n > 0 ? `+${count(n)}` : "0";
}

const short = (iso: string) => dayLabel(iso).slice(0, 5);

export function MovementsReport() {
  const rp = useReportPeriod();
  const { period, bad } = rp;
  const filter = useSkuFilter();
  const warehouses = useReportWarehouses();
  const names = new Map((warehouses.data ?? []).map((w) => [w.id, w.name]));

  const query = {
    from: period.from,
    to: period.to,
    ...(filter.warehouseId === "" ? {} : { warehouseId: filter.warehouseId }),
    ...(filter.q === "" ? {} : { q: filter.q }),
  };
  const rep = useReport<InventoryMovements>({
    report: "stock_movements",
    params: query,
    load: () => unwrap(getInventoryMovements({ query: { ...query, limit: STOCK_PAGE } })),
    parse: parseMovements,
    runApi: inventoryRunApi,
    enabled: bad === null,
  });
  const more = useMorePages<InventoryMovementRow>(rep.data, async (cursor) => {
    const p = await unwrap(getInventoryMovements({ query: { ...query, cursor, limit: STOCK_PAGE } }));
    if (p.status !== "ready") throw new Error("run_in_background");
    return p;
  });
  const exp = useExportRun({
    report: "stock_movements",
    params: query,
    title: `Xuất nhập tồn ${dayLabel(period.from)}${period.from === period.to ? "" : ` – ${dayLabel(period.to)}`}`,
    runApi: inventoryRunApi,
    runFile: inventoryRunFile,
  });
  const loading = rep.phase === "loading" && bad === null;

  const columns: readonly DataColumn<InventoryMovementRow>[] = [
    {
      key: "SKU",
      header: "SKU",
      phone: "title",
      cell: (r) => (
        <Tip text={r.productName}>
          <span>{r.sku}</span>
        </Tip>
      ),
    },
    { key: "Kho", header: "Kho", phone: "meta", cell: (r) => names.get(r.warehouseId) ?? "—" },
    { key: "Đầu kỳ", header: "Đầu kỳ", align: "right", cell: (r) => count(r.opening) },
    { key: "Nhập", header: "Nhập", align: "right", cell: (r) => count(r.imported) },
    { key: "Nhập trả", header: "Nhập trả", align: "right", cell: (r) => count(r.returnedIn) },
    { key: "Xuất bán", header: "Xuất bán", align: "right", cell: (r) => count(r.sold) },
    { key: "Xuất khác", header: "Xuất khác", align: "right", cell: (r) => count(r.exportedOther) },
    { key: "Kiểm kho / điều chỉnh", header: "Kiểm kho / điều chỉnh", align: "right", cell: (r) => signed(r.adjusted) },
    { key: "Cuối kỳ", header: "Cuối kỳ", align: "right", cell: (r) => <b>{count(r.closing)}</b> },
  ];

  return (
    <SalesReportPage
      title="Tồn và xuất nhập tồn"
      tab="ton-kho"
      sub={SUB}
      rep={rep}
      exp={exp}
      periodBad={bad !== null}
      salesScope={false}
    >
      <WarehouseScope />
      <ReportPeriodPicker rp={rp} disabled={loading} />
      <InventoryFilters tab={TAB_MOVEMENTS} filter={filter} />

      {bad === null && <ReportBanners rep={rep} failedHint="Thử kỳ ngắn hơn (ví dụ một tháng), rồi bấm Tải lại." />}
      {rep.phase === "ready" && rep.data !== null && (
        <PagedReport
          label="Xuất nhập tồn"
          meta={`${short(rep.data.period.from)} – ${dayLabel(rep.data.period.to)} · đầu kỳ = tồn sổ lúc 00:00 ngày ${short(rep.data.period.from)}, cuối kỳ = lúc 24:00 ngày ${short(rep.data.period.to)} (giờ Việt Nam)`}
          more={more}
          columns={columns}
          rowKey={(r) => `${r.variantId}|${r.warehouseId}`}
          empty={
            <Notice tone="info" title="Không có nhập, xuất trong kỳ.">
              Tồn đầu kỳ bằng cuối kỳ. Chọn kỳ khác.
            </Notice>
          }
          footnote="Cuối kỳ = Đầu kỳ + Nhập + Nhập trả − Xuất bán − Xuất khác ± Kiểm kho. Xuất khác: phiếu xuất hủy, xuất trả nhà cung cấp, chuyển kho đi."
        />
      )}
    </SalesReportPage>
  );
}
