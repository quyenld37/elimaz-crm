// Hãng vận chuyển /bao-cao/van-chuyen (Task 240, M6-17; mockup docs/m6/mockup/van-chuyen.html; BC02). Vận đơn tạo trong
// kỳ theo hãng và tài khoản hãng (kể cả Tự giao), trạng thái là trạng thái hiện tại của vận đơn. Một dòng mỗi tài khoản
// như máy chủ trả (không có dòng tổng phụ theo hãng: tỷ lệ và trung bình không cộng được, màn không tự tính); dòng Tổng
// do máy chủ trả. Bấm tên hãng mở Báo cáo đơn nhóm theo Hãng, lọc đúng hãng, cùng kỳ.
import { Link } from "react-router";
import { getSalesCarriersReport, type SalesCarrierRow, type SalesCarriersReport } from "../../api";
import { DataTable, type DataColumn, Tip } from "../../ui";
import { unwrap } from "../../app/errors";
import { CalcNote } from "./CalcNote";
import { MoneyCell } from "./CellNumber";
import { PeriodReportFrame, ReportEmpty, ReportMeta } from "./ReportBlocks";
import { count, periodText, rate } from "./format";
import { writePeriod, type Period } from "./period";
import { carrierLabel, isCarriersReport } from "./salesTables";
import { useReport } from "./useReport";
import { useReportPeriod } from "./useReportPeriod";
import { useExportRun } from "./useRunNotice";

export const TEXT_EMPTY = "Chưa có vận đơn nào trong kỳ";
export const ORDERS_PATH = "/bao-cao/don";
const SUB = "Vận đơn theo hãng và tài khoản hãng, kể cả Tự giao. Tỷ lệ thành công tính trên vận đơn đã kết thúc.";

/** Đường tới Báo cáo đơn nhóm theo Hãng, lọc hãng này, cùng kỳ đang xem (cơ sở ngày lên đơn). */
export function ordersOfCarrier(period: Period, carrierKey: string): string {
  const sp = new URLSearchParams();
  writePeriod(sp, period);
  sp.set("tinh", "placed");
  sp.set("nhom", "carrier");
  sp.set("hang", carrierKey);
  return `${ORDERS_PATH}?${sp.toString()}`;
}

function CarrierTable({ d, period }: { d: SalesCarriersReport; period: Period }) {
  const t = d.totals;
  // Điện thoại: thẻ chỉ giữ vận đơn tạo, giao thất bại chờ xử lý, tỷ lệ thành công, tổng COD; cột khác xem trên laptop.
  const num = (
    key: string,
    header: string,
    pick: (r: SalesCarrierRow) => number,
    phone?: "hide",
  ): DataColumn<SalesCarrierRow> => ({
    key,
    header,
    align: "right",
    ...(phone === undefined ? {} : { phone }),
    footer: count(pick(t)),
    cell: (r) => count(pick(r)),
  });
  const money = (
    key: string,
    header: string,
    pick: (r: SalesCarrierRow) => number | null,
    phone?: "hide",
  ): DataColumn<SalesCarrierRow> => ({
    key,
    header,
    align: "right",
    ...(phone === undefined ? {} : { phone }),
    footer: <MoneyCell v={pick(t)} />,
    cell: (r) => <MoneyCell v={pick(r)} />,
  });
  const cols: DataColumn<SalesCarrierRow>[] = [
    {
      key: "carrier",
      header: "Hãng / tài khoản",
      phone: "title",
      footer: "Tổng",
      cell: (r) => (
        <>
          <Link className="cell-a bold" to={ordersOfCarrier(period, r.carrierKey)}>
            {carrierLabel(r.carrierKey)}
          </Link>
          {r.accountName !== undefined && r.accountName !== "" && (
            <>
              {" "}
              <Tip text={r.accountName}>
                <span className="nm muted">{r.accountName}</span>
              </Tip>
            </>
          )}
        </>
      ),
    },
    num("created", "Vận đơn tạo", (r) => r.created),
    num("cancelled", "Đã hủy", (r) => r.cancelled, "hide"),
    num("inProgress", "Đang đi", (r) => r.inProgress, "hide"),
    num("returning", "Đang hoàn", (r) => r.returning, "hide"),
    num("failed", "Giao thất bại chờ xử lý", (r) => r.deliveryFailed),
    num("delivered", "Thành công", (r) => r.delivered, "hide"),
    num("returned", "Hoàn", (r) => r.returned, "hide"),
    {
      key: "rate",
      header: "Tỷ lệ thành công",
      align: "right",
      footer: rate(t.successRateBp),
      cell: (r) => rate(r.successRateBp),
    },
    money("fee", "Tổng phí", (r) => r.feeTotal, "hide"),
    money("feeAvg", "Phí TB", (r) => r.feeAvg, "hide"),
    money("cod", "Tổng COD", (r) => r.codTotal),
  ];
  return (
    <DataTable<SalesCarrierRow>
      caption="Hãng vận chuyển"
      columns={cols}
      rows={d.rows}
      rowKey={(r) => `${r.carrierKey}|${r.carrierAccountId ?? ""}`}
    />
  );
}

export function CarriersReport() {
  const rp = useReportPeriod();
  const { period } = rp;
  const params = { from: period.from, to: period.to };
  const rep = useReport<SalesCarriersReport>({
    report: "carriers",
    params,
    load: () => unwrap(getSalesCarriersReport({ query: params })),
    parse: (v) => (isCarriersReport(v) ? v : null),
    enabled: rp.bad === null,
  });
  const exp = useExportRun({
    report: "carriers",
    params,
    title: `Hãng vận chuyển ${periodText(period.from, period.to)}`,
  });
  const data = rep.phase === "ready" ? rep.data : null;

  return (
    <PeriodReportFrame title="Hãng vận chuyển" tab="van-chuyen" sub={SUB} rep={rep} exp={exp} rp={rp}>
      {data !== null && rep.updatedAt !== null && (
        <>
          <ReportMeta updatedAt={rep.updatedAt}>
            Theo <b>ngày tạo vận đơn</b> · {periodText(period.from, period.to)}, giờ Việt Nam · trạng thái là trạng thái
            hiện tại của vận đơn
          </ReportMeta>
          {data.rows.length === 0 ? (
            <ReportEmpty title={TEXT_EMPTY} hint="Vận đơn tính theo ngày tạo. Chọn kỳ khác." />
          ) : (
            <CarrierTable d={data} period={period} />
          )}
          <CalcNote>
            <p className="xs muted">
              &quot;Vận đơn tạo&quot; = vận đơn tạo trong kỳ, trừ vận đơn đã hủy (= đang đi + đang hoàn + giao thất bại
              + thành công + hoàn). &quot;Giao thất bại chờ xử lý&quot; = hãng báo giao không được, shop chưa chọn giao
              lại hay hoàn. Tỷ lệ thành công = thành công ÷ (thành công + hoàn); vận đơn đang đi không tính. Phí TB =
              tổng phí ÷ vận đơn chưa hủy. Bấm tên hãng mở Báo cáo đơn nhóm theo Hãng, lọc đúng hãng đó.
            </p>
          </CalcNote>
        </>
      )}
    </PeriodReportFrame>
  );
}
