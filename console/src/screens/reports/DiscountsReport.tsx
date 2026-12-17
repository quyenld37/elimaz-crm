// Báo cáo chiết khấu /bao-cao/chiet-khau (Task 578, N5; rà UI 29/11 đối chiếu Nhanh). Tiền giảm của các đơn lên trong
// kỳ và chưa hủy, theo nguồn giảm: mã giảm giá, chiến dịch web, giảm tay và khác. Màn không tính số nào: tỷ lệ (làm
// tròn xuống), trung bình, tổng do máy chủ trả.
import { unwrap } from "../../app/errors";
import { getSalesDiscountsReport, type SalesDiscountRow, type SalesDiscountsReport } from "../../api";
import { DataTable, type DataColumn, Tip } from "../../ui";
import { CalcNote } from "./CalcNote";
import { MoneyCell } from "./CellNumber";
import { PeriodReportFrame, ReportEmpty, ReportMeta } from "./ReportBlocks";
import { count, periodText, rate } from "./format";
import { isDiscountsReport } from "./salesTables";
import { useReport } from "./useReport";
import { useReportPeriod } from "./useReportPeriod";
import { useExportRun } from "./useRunNotice";

export const TEXT_EMPTY = "Chưa có đơn nào giảm giá trong kỳ";
const SUB = "Tiền giảm của đơn lên trong kỳ (trừ đơn hủy) theo mã giảm giá, chiến dịch web và giảm tay.";
const KIND_LABEL: Readonly<Record<SalesDiscountRow["kind"], string>> = {
  coupon: "Mã giảm giá",
  campaign: "Chiến dịch web",
  manual: "Giảm tay và khác",
};

function SourceCell({ r }: { r: SalesDiscountRow }) {
  if (r.kind === "coupon") {
    return (
      <>
        <span className="bold">{r.key}</span>{" "}
        <Tip text={r.name}>
          <span className="nm muted">{r.name}</span>
        </Tip>
      </>
    );
  }
  if (r.kind === "campaign") {
    return r.name === "" ? (
      <span className="muted">Chiến dịch đã xóa</span>
    ) : (
      <Tip text={r.name}>
        <span className="nm">{r.name}</span>
      </Tip>
    );
  }
  return <>Giảm tay và giảm khác</>;
}

function DiscountTable({ d }: { d: SalesDiscountsReport }) {
  const t = d.totals;
  const cols: DataColumn<SalesDiscountRow>[] = [
    {
      key: "source",
      header: "Nguồn giảm",
      phone: "title",
      footer: "Tổng cả kỳ",
      truncate: true,
      cell: (r) => <SourceCell r={r} />,
    },
    { key: "kind", header: "Loại", phone: "badge", cell: (r) => KIND_LABEL[r.kind] },
    {
      key: "orders",
      header: "Số đơn",
      align: "right",
      phone: "hide",
      footer: count(t.orders),
      cell: (r) => count(r.orders),
    },
    {
      key: "goods",
      header: "Tiền hàng",
      align: "right",
      phone: "hide",
      footer: <MoneyCell v={t.goods} />,
      cell: (r) => <MoneyCell v={r.goods} />,
    },
    {
      key: "discount",
      header: "Tiền giảm",
      align: "right",
      footer: <MoneyCell v={t.discount} />,
      cell: (r) => <MoneyCell v={r.discount} />,
    },
    { key: "rate", header: "Tỷ lệ chiết khấu", align: "right", footer: rate(t.rateBp), cell: (r) => rate(r.rateBp) },
    {
      key: "avg",
      header: "Giảm TB mỗi đơn",
      align: "right",
      phone: "hide",
      footer: <MoneyCell v={t.avgDiscount} />,
      cell: (r) => <MoneyCell v={r.avgDiscount} />,
    },
  ];
  return (
    <DataTable<SalesDiscountRow>
      caption="Chiết khấu"
      columns={cols}
      rows={d.rows}
      rowKey={(r) => `${r.kind}|${r.key}`}
    />
  );
}

export function DiscountsReport() {
  const rp = useReportPeriod();
  const { period } = rp;
  const params = { from: period.from, to: period.to };
  const rep = useReport<SalesDiscountsReport>({
    report: "discounts",
    params,
    load: () => unwrap(getSalesDiscountsReport({ query: params })),
    parse: (v) => (isDiscountsReport(v) ? v : null),
    enabled: rp.bad === null,
  });
  const exp = useExportRun({
    report: "discounts",
    params,
    title: `Chiết khấu ${periodText(period.from, period.to)}`,
  });
  const data = rep.phase === "ready" ? rep.data : null;

  return (
    <PeriodReportFrame title="Chiết khấu" tab="chiet-khau" sub={SUB} rep={rep} exp={exp} rp={rp}>
      {data !== null && rep.updatedAt !== null && (
        <>
          <ReportMeta updatedAt={rep.updatedAt}>
            Theo <b>ngày lên đơn</b> · {periodText(period.from, period.to)}, giờ Việt Nam ·{" "}
            <b>{count(data.totals.discountedOrders)}</b> trên {count(data.totals.orders)} đơn có giảm
          </ReportMeta>
          {data.rows.length === 0 ? (
            <ReportEmpty title={TEXT_EMPTY} hint="Đơn tính theo ngày lên đơn. Chọn kỳ khác." />
          ) : (
            <DiscountTable d={data} />
          )}
          <CalcNote>
            <p className="xs muted">
              Tiền hàng là tiền hàng trước giảm. Tỷ lệ chiết khấu = tiền giảm ÷ tiền hàng. Một đơn dùng cả mã lẫn chiến
              dịch được tính ở cả hai dòng, nên cộng các dòng &quot;Số đơn&quot; có thể lớn hơn số đơn thật; dòng Tổng
              tính đúng theo từng đơn. &quot;Giảm tay và khác&quot; là phần giảm còn lại sau khi trừ mã và chiến dịch.
              Chiến dịch tính theo số giảm lúc tạo đơn; nhân viên sửa đơn sau đó chỉ làm đổi phần giảm tay và khác. Giảm
              TB ở dòng Tổng chia cho đơn có giảm.
            </p>
          </CalcNote>
        </>
      )}
    </PeriodReportFrame>
  );
}
