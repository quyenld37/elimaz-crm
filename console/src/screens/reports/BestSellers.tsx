// Bán chạy /bao-cao/ban-chay (Task 240, M6-17; mockup docs/m6/mockup/ban-chay.html; BC02). Sản phẩm bán nhiều nhất trong
// kỳ theo mã hàng (SKU) hay theo mẫu; cơ sở "đơn lên chưa hủy" (theo ngày lên đơn) hay "đơn thành công" (theo ngày hoàn
// tất). 50 dòng đầu; "Xem thêm" lấy tới 500 dòng bằng một lần gọi riêng (limit=500; tệp Excel có đủ mọi dòng). Hàng
// khách trả ở cột riêng, không trừ ngược vào kỳ bán. Thứ tự và số do máy chủ trả.
// Task 701 (mockup ux-1612 bao-cao-ban-chay, chủ shop chốt 16/12): ba ô tóm tắt (cái đã bán so kỳ trước, bán chạy sắp
// hết, mẫu không bán được) từ summary của máy chủ; người đọc được kho thì gửi kho đang hoạt động đầu tiên để có cột Còn
// và Đủ bán … ngày (còn ÷ đã bán × số ngày của kỳ, cover.ts: đỏ dưới 3, vàng dưới 10); mức mẫu có size bán dưới tên.
// Giữ kỳ và nút cơ sở đang có (chủ shop chọn), thêm 14 ngày, 30 ngày.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  getSalesBestSellers,
  listWarehouses,
  type SalesBestSellerRow,
  type SalesBestSellersReport,
  type SalesBestSellersSummary,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  Button,
  DataTable,
  EmptyState,
  Segmented,
  StatTile,
  StatTiles,
  StatusChip,
  type DataColumn,
  Tip,
} from "../../ui";
import { warehouseOptions } from "../products/productRules";
import { COVER_WARN, coverDays, coverText, coverTone } from "./cover";
import { Delta } from "./Delta";
import { daysBetween } from "./period";
import { useReportAccess } from "./reportAccess";
import { CalcNote } from "./CalcNote";
import { ExportButton } from "./ExportButton";
import { ReportBanners } from "./ReportBanners";
import { ReportPeriodPicker, SalesReportPage } from "./SalesReportPage";
import { clockTime, count, periodText, vnd } from "./format";
import { isBestSellers } from "./salesTables";
import { useReport } from "./useReport";
import { useReportPeriod } from "./useReportPeriod";
import { useExportRun } from "./useRunNotice";

export const FIRST_LIMIT = 50;
export const MAX_LIMIT = 500;
export const TEXT_EMPTY = "Chưa bán sản phẩm nào trong kỳ";
const SUB =
  "Sản phẩm bán nhiều nhất trong kỳ, theo mã hàng (SKU) hoặc theo mẫu. Hàng khách trả ở cột riêng, không trừ ngược vào kỳ bán.";

type Level = SalesBestSellersReport["level"];
type Basis = SalesBestSellersReport["basis"];
const parseLevel = (v: string | null): Level => (v === "product" ? "product" : "sku");
const parseBasis = (v: string | null): Basis => (v === "delivered" ? "delivered" : "placed");

function Name({ text }: { text: string }) {
  return (
    <Tip text={text}>
      <span className="nm is-wide">{text}</span>
    </Tip>
  );
}

/** "S 8 · M 31" (mức mẫu). */
const sizesText = (r: SalesBestSellerRow) => (r.sizes ?? []).map((z) => `${z.size} ${count(z.quantity)}`).join(" · ");

/** Ba ô đầu báo cáo (Task 701, ca 11–12): hai ô cần kho chỉ khi máy chủ có số. */
function Summary({ s, total, unit, days }: { s: SalesBestSellersSummary; total: number; unit: string; days: number }) {
  return (
    <StatTiles label="Tóm tắt bán chạy">
      <StatTile
        label="Cái đã bán"
        value={count(s.quantity)}
        sub={`${count(total)} ${unit} có bán`}
        delta={<Delta cur={s.quantity} prev={s.previousQuantity} />}
      />
      {s.lowCover !== undefined && (
        <StatTile
          label="Bán chạy sắp hết"
          value={`${count(s.lowCover)} ${unit}`}
          sub={`đủ bán dưới ${String(COVER_WARN)} ngày · nên nhập thêm`}
          attention={s.lowCover > 0}
        />
      )}
      {s.unsoldInStock !== undefined && (
        <StatTile
          label="Mẫu không bán được"
          value={count(s.unsoldInStock)}
          sub={`còn tồn, 0 cái trong ${String(days)} ngày`}
        />
      )}
    </StatTiles>
  );
}

function BestTable({ rows, level, days }: { rows: readonly SalesBestSellerRow[]; level: Level; days: number }) {
  const sku = level === "sku";
  const stock = rows.some((r) => r.available !== undefined);
  const cols: DataColumn<SalesBestSellerRow & { rank: number }>[] = [
    { key: "rank", header: "#", align: "right", phone: "hide", cell: (r) => r.rank },
    ...(sku
      ? [{ key: "sku", header: "SKU", phone: "meta" as const, cell: (r: SalesBestSellerRow) => r.sku ?? "—" }]
      : []),
    {
      key: "name",
      header: sku ? "Tên" : "Mẫu",
      truncate: true,
      phone: "title",
      cell: (r) =>
        sku || sizesText(r) === "" ? (
          <Name text={r.name} />
        ) : (
          <span className="bs-nm">
            <Name text={r.name} />
            <span className="xs muted">{sizesText(r)}</span>
          </span>
        ),
    },
    ...(sku
      ? [
          {
            key: "variant",
            header: "Màu / size",
            phone: "meta" as const,
            cell: (r: SalesBestSellerRow) =>
              [r.color, r.size].filter((x) => x !== undefined && x !== "").join(" / ") || "—",
          },
        ]
      : []),
    { key: "qty", header: "Số lượng", align: "right", cell: (r) => count(r.quantity) },
    { key: "orders", header: "Số đơn", align: "right", phone: "hide", cell: (r) => count(r.orders) },
    {
      key: "goods",
      header: "Doanh số",
      align: "right",
      cell: (r) => <span className="money">{vnd(r.goodsAmount)}</span>,
    },
    { key: "ret", header: "Hàng khách trả", align: "right", phone: "hide", cell: (r) => count(r.returnedQuantity) },
    ...(stock
      ? [
          {
            key: "avail",
            header: "Còn",
            align: "right" as const,
            cell: (r: SalesBestSellerRow) => (r.available === undefined ? "—" : count(r.available)),
          },
          {
            key: "cover",
            header: "Đủ bán",
            phone: "badge" as const,
            cell: (r: SalesBestSellerRow) => {
              if (r.available === undefined) return "—";
              const d = coverDays(r.available, r.quantity, days);
              return <StatusChip tone={coverTone(d)}>{coverText(r.available, d)}</StatusChip>;
            },
          },
        ]
      : []),
  ];
  return (
    <DataTable<SalesBestSellerRow & { rank: number }>
      caption="Bán chạy"
      columns={cols}
      rows={rows.map((r, i) => ({ ...r, rank: i + 1 }))}
      rowKey={(r) => `${r.productId}|${r.variantId ?? ""}`}
    />
  );
}

interface Expanded {
  /** Khóa của lần tải đầu mà bản 500 dòng này thuộc về (tải lại, đổi tham số thì bản này bị bỏ). */
  forKey: string;
  data: SalesBestSellersReport;
}

export function BestSellers() {
  const rp = useReportPeriod();
  const { sp, setSp, period, bad } = rp;
  const level = parseLevel(sp.get("xem"));
  const basis = parseBasis(sp.get("tinh"));
  // Kho đang hoạt động đầu tiên người xem đọc được (như Tổng quan); chờ danh sách kho xong rồi mới tải báo cáo.
  const access = useReportAccess();
  const canStock = access.known && access.can("inventory.read");
  const whs = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: canStock,
  });
  const warehouseId = warehouseOptions(whs.data ?? []).at(0)?.id;
  const settled = access.known && (!canStock || !whs.isPending);
  const base = { from: period.from, to: period.to, level, basis };
  // Kho chỉ cho bản xem tại chỗ (lần chạy nền, tệp xuất không có cột tồn); khóa tải lại theo cả kho.
  const view = { ...base, ...(warehouseId === undefined ? {} : { warehouseId }) };
  const days = Math.max(1, daysBetween(period.from, period.to));

  const rep = useReport<SalesBestSellersReport>({
    report: "best_sellers",
    params: base,
    load: () => unwrap(getSalesBestSellers({ query: { ...view, limit: FIRST_LIMIT } })),
    parse: (v) => (isBestSellers(v) ? v : null),
    enabled: bad === null && settled,
  });
  const exp = useExportRun({
    report: "best_sellers",
    params: base,
    title: `Bán chạy ${periodText(period.from, period.to)}`,
  });

  const [expanded, setExpanded] = useState<Expanded | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const forKey = `${JSON.stringify(base)}|${String(rep.updatedAt?.getTime() ?? 0)}`;
  const full = expanded !== null && expanded.forKey === forKey ? expanded.data : null;

  const loadMore = () => {
    if (loadingMore) return;
    setLoadingMore(true);
    setMoreError(null);
    void unwrap(getSalesBestSellers({ query: { ...view, limit: MAX_LIMIT } })).then(
      (r) => {
        setLoadingMore(false);
        if (r.status === "ready") setExpanded({ forKey, data: r });
        else setMoreError("Báo cáo nặng, chưa lấy được thêm dòng. Thu hẹp kỳ rồi thử lại.");
      },
      (e: unknown) => {
        setLoadingMore(false);
        setMoreError(errorMessage(e));
      },
    );
  };

  const update = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(sp);
    change(next);
    setSp(next);
  };
  const loading = rep.phase === "loading" && bad === null;
  const shown = rep.phase === "ready" ? (full ?? rep.data) : null;
  const unit = level === "sku" ? "SKU" : "mẫu";

  return (
    <SalesReportPage title="Bán chạy" tab="ban-chay" sub={SUB} rep={rep} exp={exp} periodBad={bad !== null}>
      <ReportPeriodPicker rp={rp} disabled={loading} longer />
      <div className="rep-f">
        <Segmented
          label="Xem theo"
          value={level}
          options={[
            { value: "sku", label: "SKU" },
            { value: "product", label: "Mẫu" },
          ]}
          onChange={(v) => {
            update((n) => {
              n.set("xem", parseLevel(v));
            });
          }}
        />
        <Segmented
          label="Tính trên"
          value={basis}
          options={[
            { value: "placed", label: "Đơn lên chưa hủy" },
            { value: "delivered", label: "Đơn thành công" },
          ]}
          onChange={(v) => {
            update((n) => {
              n.set("tinh", parseBasis(v));
            });
          }}
        />
      </div>
      <ReportBanners rep={rep} failedHint="Thu hẹp kỳ, rồi bấm Tải lại." />
      {shown !== null && rep.updatedAt !== null && (
        <>
          <div className="meta">
            <span>
              Theo <b>{basis === "delivered" ? "ngày hoàn tất" : "ngày lên đơn"}</b> ·{" "}
              {periodText(period.from, period.to)}; hàng khách trả theo <b>ngày nhận trả</b>
            </span>
            <span>
              Cập nhật lúc <b>{clockTime(rep.updatedAt)}</b>
            </span>
          </div>
          {shown.summary !== undefined && <Summary s={shown.summary} total={shown.totalRows} unit={unit} days={days} />}
          {shown.rows.length === 0 ? (
            <EmptyState title={TEXT_EMPTY} text='Chọn kỳ khác hoặc đổi sang "Đơn lên chưa hủy".' />
          ) : (
            <>
              <BestTable rows={shown.rows} level={level} days={days} />
              <BestBar
                shown={shown.rows.length}
                total={shown.totalRows}
                unit={unit}
                busy={loadingMore}
                onMore={loadMore}
                exportButton={<ExportButton exp={exp} disabled={loading || bad !== null} />}
              />
              {moreError !== null && <p className="field-err">{moreError}</p>}
            </>
          )}
          <CalcNote>
            <p className="small muted">
              Doanh số = tiền hàng sau giảm giá, chưa gồm ship; chưa phải doanh thu kế toán.
            </p>
            {level === "product" && (
              <p className="xs muted">
                Xếp theo số lượng giảm dần; bằng nhau thì theo doanh số. Mức mẫu không có cột SKU, màu, size.
              </p>
            )}
          </CalcNote>
        </>
      )}
    </SalesReportPage>
  );
}

interface BarProps {
  shown: number;
  total: number;
  unit: string;
  busy: boolean;
  onMore: () => void;
  exportButton: React.ReactNode;
}

/** Hàng dưới bảng: còn dòng chưa hiện thì "Xem thêm" (tới 500); đã tới 500 mà còn nữa thì nói tệp Excel có đủ. */
function BestBar({ shown, total, unit, busy, onMore, exportButton }: BarProps) {
  if (shown >= total)
    return (
      <div className="more">
        <span>{`Đủ ${count(total)} ${unit} có bán trong kỳ`}</span>
      </div>
    );
  if (shown >= MAX_LIMIT) {
    return (
      <div className="more">
        <span>{`Đang hiện ${count(shown)} dòng (tối đa trên màn hình). Tệp Excel có đủ mọi dòng.`}</span>
        {exportButton}
      </div>
    );
  }
  return (
    <div className="more">
      <span>{`Đang hiện ${count(shown)} dòng đầu / ${count(total)} ${unit} có bán trong kỳ`}</span>
      <Button variant="text" loading={busy} loadingLabel="Đang tải thêm…" onClick={onMore}>
        {`Xem thêm (tới ${String(MAX_LIMIT)} dòng)`}
      </Button>
    </div>
  );
}
