// Số liệu trực tiếp của một đợt đã lên lịch, đang mở hay đã đóng (kế hoạch M5 Task 206; mockup
// docs/mockups/m5/flash-sales.html trạng thái E, F, G): sáu ô tổng, bảng từng món (suất, còn trống, đang giữ, đã bán, đã
// trả, người mua) với thanh chia phần. Màn không hiện tên, SĐT khách. Đang tải hay lỗi không vẽ như số 0.
import type { FlashItem, FlashLiveItem, FlashSaleStatus } from "../../api";
import { errorMessage } from "../../app/errors";
import { Button, DataTable, LoadingState, Notice, Stack, StatTile, StatTiles, type DataColumn, Tip } from "../../ui";
import { formatMoney } from "../products/productRules";
import { barPercents, liveTotals } from "./flashRules";
import { RetryBox } from "./RetryBox";

const num = (n: number) => new Intl.NumberFormat("vi-VN").format(n);

function Kpi(o: { label: string; value: number; of?: number }) {
  return <StatTile label={o.label} value={o.of === undefined ? num(o.value) : `${num(o.value)} / ${num(o.of)}`} />;
}

function liveColumns(o: {
  status: FlashSaleStatus;
  byId: ReadonlyMap<string, FlashLiveItem>;
  canAddSlots: boolean;
  onAddSlots: (i: FlashItem) => void;
}): DataColumn<FlashItem>[] {
  const out = (i: FlashItem) => o.status === "open" && o.byId.get(i.id)?.available === 0;
  const cell = (
    key: string,
    header: string,
    pick: (i: FlashItem, l: FlashLiveItem | undefined) => number | undefined,
  ) => ({
    key,
    header,
    align: "right" as const,
    cell: (i: FlashItem) => {
      const v = pick(i, o.byId.get(i.id));
      const text = v === undefined ? "—" : num(v);
      return <span className={key === "available" && out(i) ? "num err-text" : "num"}>{text}</span>;
    },
  });
  return [
    {
      key: "name",
      header: "Món",
      phone: "title",
      cell: (i) => {
        const l = o.byId.get(i.id);
        const bar = l === undefined ? null : barPercents(l);
        return (
          <div className="fs-hold">
            <div className="sp">
              <Tip text={i.name}>
                <span className="nm ellip">{i.name}</span>
              </Tip>
              <span className="code">
                <span>{i.sku}</span>
                {" · "}
                <span className="money">{formatMoney(i.salePrice)}</span>
              </span>
              <span className="small muted">{`Mỗi khách ${String(i.perCustomerLimit)} · giữ ${String(i.holdMinutes)} phút`}</span>
            </div>
            {l !== undefined && bar !== null && (
              <span
                className="fs-bar"
                role="img"
                aria-label={`Đã bán ${String(l.sold)}, đang giữ ${String(l.held)}, còn trống ${String(l.available)} trên ${String(l.quantity)}`}
              >
                <i className="is-sold" style={{ width: `${String(bar.sold)}%` }} />
                <i className="is-held" style={{ width: `${String(bar.held)}%` }} />
              </span>
            )}
          </div>
        );
      },
    },
    cell("quantity", "Suất", (i, l) => l?.quantity ?? i.quantity),
    cell("available", "Còn trống", (_i, l) => l?.available),
    cell("held", "Đang giữ", (_i, l) => l?.held),
    cell("sold", "Đã bán", (_i, l) => l?.sold),
    cell("released", "Đã trả", (_i, l) => l?.released),
    cell("buyers", "Người mua", (_i, l) => l?.buyers),
    {
      key: "act",
      header: "Thao tác",
      cell: (i) =>
        o.canAddSlots && (
          <Button
            variant="text"
            size="sm"
            onClick={() => {
              o.onAddSlots(i);
            }}
          >
            Thêm suất
          </Button>
        ),
    },
  ];
}

export function FlashSaleLive(o: {
  status: FlashSaleStatus;
  items: readonly FlashItem[];
  live: readonly FlashLiveItem[] | undefined;
  error: unknown;
  canAddSlots: boolean;
  onRetry: () => void;
  onAddSlots: (i: FlashItem) => void;
}) {
  if (o.live === undefined) {
    return o.error === null || o.error === undefined ? (
      <LoadingState active label="Đang tải số liệu" kind="lines" rows={2} />
    ) : (
      <RetryBox title="Chưa tải được số liệu trực tiếp." text={errorMessage(o.error)} onRetry={o.onRetry} />
    );
  }
  const t = liveTotals({ items: [...o.live] });
  const byId = new Map(o.live.map((l) => [l.itemId, l]));
  const stale = o.error !== null && o.error !== undefined;
  return (
    <Stack gap="lg">
      {stale && (
        <Notice
          tone="err"
          title="Chưa làm mới được số liệu trực tiếp."
          action={{ label: "Thử lại", onClick: o.onRetry }}
        >
          {errorMessage(o.error)} Đang hiện số liệu đã tải trước đó, đừng dựa vào nó để đóng sớm hay thêm suất.
        </Notice>
      )}
      {/* Ô số: một hàng trên laptop; điện thoại hai cột, ô đầu chiếm cả hàng để không ô nào nằm lẻ (5 ô, 3 ô). */}
      <div className={o.status === "closed" ? "fs-tiles" : "fs-tiles fs-lead"}>
        <StatTiles label="Số liệu tổng của đợt">
          {o.status !== "closed" && <Kpi label="Còn trống" value={t.available} />}
          {o.status !== "closed" && <Kpi label="Suất đang giữ" value={t.held} />}
          {o.status === "closed" ? (
            <Kpi label="Đã bán" value={t.sold} />
          ) : (
            <Kpi label="Suất đã bán" value={t.sold} of={t.quantity} />
          )}
          <Kpi label="Đã trả về bán thường" value={t.released} />
          <Kpi label="Người mua (cộng theo món)" value={t.buyers} />
        </StatTiles>
      </div>
      {o.status !== "closed" && (
        <Stack gap="sm">
          <DataTable
            caption="Số liệu từng món"
            columns={liveColumns({ status: o.status, byId, canAddSlots: o.canAddSlots, onAddSlots: o.onAddSlots })}
            rows={o.items}
            rowKey={(i) => i.id}
          />
          <p className="small muted">
            <span className="fs-key is-sold" /> Đã bán · <span className="fs-key is-held" /> Đang giữ ·{" "}
            <span className="fs-key" /> Còn trống. "Người mua" đếm số khách đã lấy suất (đang giữ hoặc đã bán) của từng
            món; khách mua hai món tính ở cả hai. Màn không hiện tên, SĐT khách.
          </p>
        </Stack>
      )}
    </Stack>
  );
}
