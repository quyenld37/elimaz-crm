// Báo cáo đơn /bao-cao/don (Task 240, M6-17; mockup docs/m6/mockup/don.html trạng thái A–F; BC02). Chọn kỳ, cơ sở ngày
// (lên đơn / hoàn tất), chiều nhóm (tám chiều), bộ lọc nhiều lựa chọn; bảng có dòng Tổng; mỗi ô số bấm được mở danh sách
// chi tiết của đúng ô đó (hành vi (a)); cơ sở hoàn tất ẩn các cột máy chủ trả null. Mọi số do máy chủ tính; màn chỉ
// định dạng. Kỳ, cơ sở, nhóm, bộ lọc, ô đang mở nằm trên địa chỉ.
import { useQuery } from "@tanstack/react-query";
import {
  getSalesOrdersReport,
  getSalesReportFilters,
  type ReportDimension,
  type SalesOrdersReport,
  type SalesOrdersRow,
} from "../../api";
import { unwrap } from "../../app/errors";
import { DataTable, EmptyState, Notice, Segmented, Select, type DataColumn, Tip } from "../../ui";
import { queryKey } from "../../app/queryClient";
import { CalcNote } from "./CalcNote";
import { CellNumber, MoneyCell } from "./CellNumber";
import { DrilldownPanel } from "./DrilldownPanel";
import { MultiFilter } from "./MultiFilter";
import { PhoneFilters, useIsPhone } from "./PhoneFilters";
import { OrdersSummary } from "./OrdersSummary";
import { ReportBanners } from "./ReportBanners";
import { ReportPeriodPicker, SalesReportPage } from "./SalesReportPage";
import { parseCell, writeCell, type Basis, type Cell } from "./cells";
import { clockTime, count, periodText, rate, vnd } from "./format";
import {
  COMMON_GROUPS,
  FILTER_FIELDS,
  GROUPS,
  OTHER_GROUPS,
  filterQuery,
  groupLabel,
  hasFilters,
  isOrdersReport,
  noFilters,
  parseFilters,
  parseGroup,
  writeFilters,
  type OrderFilters,
} from "./salesTables";
import { useReport } from "./useReport";
import { useReportPeriod } from "./useReportPeriod";
import { useExportRun } from "./useRunNotice";

export const TEXT_EMPTY = "Không có đơn khớp bộ lọc";
const SUB = "Đơn theo trạng thái, nguồn, nhân viên, kênh, Page, hãng hoặc ngày. Bấm một ô số để xem các đơn.";

const parseBasis = (v: string | null): Basis => (v === "completed" ? "completed" : "placed");

interface TableProps {
  d: SalesOrdersReport;
  basis: Basis;
  open: Cell | null;
  onOpen: (c: Cell) => void;
}

/** Một ô số của dòng r: bấm được khi có đơn (n > 0), kèm chiều và khóa của dòng. */
function Num({
  r,
  n,
  text,
  metric,
  money = false,
  p,
}: {
  r: SalesOrdersRow;
  n: number;
  text: string;
  metric: Cell["metric"];
  money?: boolean;
  p: TableProps;
}) {
  const cell: Cell = { metric, basis: p.basis, dimension: p.d.groupBy, key: r.key };
  return <CellNumber n={n} text={text} money={money} cell={cell} open={p.open} onOpen={p.onOpen} />;
}

function OrdersTable(p: TableProps) {
  const { d } = p;
  // Cột máy chủ trả null (cơ sở hoàn tất) thì ẩn, không vẽ "0" thay cho "không có".
  const hasPlaced = d.totals.placed !== null;
  const hasActive = d.totals.active !== null;
  const hasCancelled = d.totals.cancelled !== null;
  const cols: DataColumn<SalesOrdersRow>[] = [
    {
      key: "group",
      header: groupLabel(d.groupBy),
      footer: "Tổng",
      truncate: true,
      cell: (r) => (
        <Tip text={r.label}>
          <span className={r.key === "unknown" ? "nm muted" : "nm"}>{r.label}</span>
        </Tip>
      ),
    },
    {
      key: "orders",
      header: hasPlaced ? "Đơn lên" : "Số đơn",
      align: "right",
      footer: count(d.totals.orders),
      cell: (r) =>
        hasPlaced ? <Num r={r} n={r.orders} text={count(r.orders)} metric="placed" p={p} /> : count(r.orders),
    },
    {
      key: "goods",
      header: hasActive ? "Doanh số" : "Doanh số (đơn giao xong)",
      align: "right",
      footer: <MoneyCell v={d.totals.goodsAmount} />,
      cell: (r) =>
        hasActive ? (
          <Num r={r} n={r.active ?? 0} text={vnd(r.goodsAmount)} metric="placed_active" money p={p} />
        ) : (
          <Num r={r} n={r.delivered} text={vnd(r.goodsAmount)} metric="delivered" money p={p} />
        ),
    },
    {
      key: "ship",
      header: "Phí ship thu khách",
      align: "right",
      footer: <MoneyCell v={d.totals.shippingFeeCharged} />,
      cell: (r) => <MoneyCell v={r.shippingFeeCharged} />,
    },
    {
      key: "avg",
      header: "Giá trị TB",
      align: "right",
      footer: <MoneyCell v={d.totals.avgGoodsAmount} />,
      cell: (r) => <MoneyCell v={r.avgGoodsAmount} />,
    },
    ...(hasCancelled
      ? [
          {
            key: "cancelled",
            header: "Hủy",
            align: "right" as const,
            footer: count(d.totals.cancelled ?? 0),
            cell: (r: SalesOrdersRow) => (
              <Num r={r} n={r.cancelled ?? 0} text={count(r.cancelled ?? 0)} metric="cancelled" p={p} />
            ),
          },
        ]
      : []),
    {
      key: "delivered",
      header: "Thành công",
      align: "right",
      footer: count(d.totals.delivered),
      cell: (r) => <Num r={r} n={r.delivered} text={count(r.delivered)} metric="delivered" p={p} />,
    },
    {
      key: "returned",
      header: "Hoàn",
      align: "right",
      footer: count(d.totals.returned),
      cell: (r) => <Num r={r} n={r.returned} text={count(r.returned)} metric="returned" p={p} />,
    },
    {
      key: "rate",
      header: "Tỷ lệ thành công",
      align: "right",
      footer: rate(d.totals.successRateBp),
      cell: (r) => rate(r.successRateBp),
    },
  ];
  return <DataTable<SalesOrdersRow> caption="Báo cáo đơn" columns={cols} rows={d.rows} rowKey={(r) => r.key} />;
}

export function OrdersReport() {
  // Đổi bất kỳ thứ gì của báo cáo (kỳ, cơ sở, nhóm, bộ lọc) thì ô đang mở bị bỏ: số của ô cũ không còn khớp bảng mới.
  const rp = useReportPeriod((next) => {
    writeCell(next, null);
  });
  const { sp, setSp, period, bad } = rp;
  const basis = parseBasis(sp.get("tinh"));
  const groupBy: ReportDimension = parseGroup(sp.get("nhom"));
  const isCommon = COMMON_GROUPS.includes(groupBy);
  const filters = parseFilters(sp);
  const parsedCell = parseCell(sp);
  const open = parsedCell !== null && (parsedCell.basis ?? "placed") === basis ? parsedCell : null;

  const lists = useQuery({
    queryKey: queryKey("report.filters"),
    queryFn: () => unwrap(getSalesReportFilters()),
  });
  const params = { from: period.from, to: period.to, basis, groupBy, ...filterQuery(filters) };
  const rep = useReport<SalesOrdersReport>({
    report: "orders",
    params,
    load: () => unwrap(getSalesOrdersReport({ query: params })),
    parse: (v) => (isOrdersReport(v) ? v : null),
    enabled: bad === null,
  });
  const exp = useExportRun({ report: "orders", params, title: `Báo cáo đơn ${periodText(period.from, period.to)}` });

  const update = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(sp);
    writeCell(next, null);
    change(next);
    setSp(next);
  };
  const onFilters = (f: OrderFilters) => {
    update((n) => {
      writeFilters(n, f);
    });
  };
  const phone = useIsPhone();
  const chipsOf = [
    periodText(period.from, period.to),
    basis === "completed" ? "Ngày hoàn tất" : "Ngày lên đơn",
    `Nhóm theo ${groupLabel(groupBy).toLowerCase()}`,
  ];
  const loading = rep.phase === "loading" && bad === null;
  const data = rep.phase === "ready" ? rep.data : null;
  const showPanel = open !== null && data !== null;
  const rowLabel = open?.key === undefined ? undefined : data?.rows.find((r) => r.key === open.key)?.label;

  return (
    <SalesReportPage title="Báo cáo đơn" tab="don" sub={SUB} rep={rep} exp={exp} periodBad={bad !== null}>
      <div className={showPanel ? "dd is-open" : "dd"}>
        <div className="rep-main stack">
          <PhoneFilters chips={chipsOf} count={FILTER_FIELDS.filter((f) => filters[f.field].length > 0).length}>
            <ReportPeriodPicker rp={rp} disabled={loading} />
            <div className="rep-f">
              <Segmented
                tone="soft"
                label="Tính theo"
                value={basis}
                options={[
                  { value: "placed", label: "Ngày lên đơn" },
                  { value: "completed", label: "Ngày hoàn tất" },
                ]}
                onChange={(v) => {
                  update((n) => {
                    n.set("tinh", parseBasis(v));
                  });
                }}
              />
              <Segmented
                tone="soft"
                label="Nhóm theo"
                value={isCommon ? groupBy : ""}
                options={GROUPS.filter((g) => COMMON_GROUPS.includes(g.value)).map((g) => ({
                  value: g.value,
                  label: g.label,
                }))}
                onChange={(v) => {
                  update((n) => {
                    n.set("nhom", parseGroup(v));
                  });
                }}
              />
              <Select
                label={isCommon ? "Khác" : `Khác: ${groupLabel(groupBy)}`}
                placeholder="Khác"
                value={isCommon ? "" : groupBy}
                options={OTHER_GROUPS.map((g) => ({ value: g.value, label: g.label }))}
                onChange={(v) => {
                  if (v === "") return;
                  update((n) => {
                    n.set("nhom", parseGroup(v));
                  });
                }}
              />
              <MultiFilter
                value={filters}
                lists={lists.data}
                onChange={onFilters}
                disabled={loading}
                label={phone ? "Lọc thêm" : "Bộ lọc"}
              />
            </div>
          </PhoneFilters>
          {lists.isError && <Notice tone="err">Không tải được danh sách bộ lọc. Tải lại trang để thử lại.</Notice>}
          <ReportBanners rep={rep} failedHint="Thu hẹp kỳ hay thêm bộ lọc, rồi bấm Tải lại." />
          {data !== null && rep.updatedAt !== null && (
            <>
              <div className="meta">
                {/* Điện thoại: chip lọc đã ghi cơ sở ngày và kỳ, không lặp lại; chỉ giữ phần giải thích của ngày hoàn tất. */}
                {(!phone || basis === "completed") && (
                  <span>
                    {!phone && (
                      <>
                        Theo <b>{basis === "completed" ? "ngày hoàn tất" : "ngày lên đơn"}</b>
                      </>
                    )}
                    {basis === "completed" ? `${phone ? "" : " "}(giao thành công hoặc hoàn về kho)` : ""}
                    {!phone && ` · ${periodText(period.from, period.to)}, giờ Việt Nam`}
                  </span>
                )}
                <span>
                  Cập nhật lúc <b>{clockTime(rep.updatedAt)}</b>
                </span>
              </div>
              {data.rows.length === 0 ? (
                <EmptyState
                  title={TEXT_EMPTY}
                  text="Đổi kỳ, cơ sở ngày hoặc bỏ bớt bộ lọc."
                  {...(hasFilters(filters)
                    ? {
                        action: {
                          label: "Bỏ lọc",
                          onClick: () => {
                            onFilters(noFilters());
                          },
                        },
                      }
                    : {})}
                />
              ) : (
                <>
                  <OrdersSummary d={data} params={params} />
                  <OrdersTable
                    d={data}
                    basis={basis}
                    open={open}
                    onOpen={(c) => {
                      const next = new URLSearchParams(sp);
                      writeCell(next, c);
                      setSp(next);
                    }}
                  />
                </>
              )}
              <CalcNote>
                <p className="xs muted">
                  {basis === "completed"
                    ? 'Theo ngày hoàn tất: tập là đơn giao xong hoặc hoàn trong kỳ; số đơn = thành công + hoàn; doanh số chỉ của đơn giao xong; cột Đơn lên, Hủy ẩn. Đơn thiếu kênh vào "Không xác định", không tự gán vào Facebook.'
                    : 'Tỷ lệ thành công = thành công ÷ (thành công + hoàn); chưa có đơn kết thúc thì hiện "—". Giá trị TB = doanh số ÷ đơn lên chưa hủy, làm tròn tới đồng.'}
                </p>
                <p className="small muted">
                  Doanh số = tiền hàng sau giảm giá, chưa gồm ship; chưa phải doanh thu kế toán.
                </p>
              </CalcNote>
            </>
          )}
        </div>
        {showPanel && (
          <DrilldownPanel
            cell={open}
            period={period}
            filter={filterQuery(filters)}
            {...(rowLabel === undefined ? {} : { label: rowLabel })}
            filterNote={hasFilters(filters) ? "theo bộ lọc của bảng" : "không lọc thêm"}
            backLabel="Báo cáo đơn"
            onClose={() => {
              const next = new URLSearchParams(sp);
              writeCell(next, null);
              setSp(next, { replace: true });
            }}
          />
        )}
      </div>
    </SalesReportPage>
  );
}
