// Chi tiết Yêu cầu về đơn hàng /don/yeu-cau/:id (kế hoạch M5 Task 207, M5-24; mockup docs/mockups/m5/order-requests.html
// trạng thái B–F; HV04, HV05, HV07, HV08). Đơn và khách đọc thêm từ getOrder khi người xem có order.read. Biến thể muốn
// đổi sang kèm số còn ở kho của đơn, thẻ Lịch sử (Task 486). Ảnh mở bằng link ký có hạn 10 phút ở tab mới, không nhúng.
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { Order, OrderRequest } from "../../api";
import { errorMessage } from "../../app/errors";
import { shortTime } from "../../app/time";
import { Button, buttonClass, DataTable, DetailHead, Notice, PageHeader, Stack, StatusChip, Card } from "../../ui";
import { formatMoney } from "../products/productRules";
import { useRequest, useRequestOrder, usePerms } from "./requestData";
import {
  KIND_TITLE,
  STATUS_TEXT,
  isClosed,
  lineReasonText,
  reasonText,
  safeImageUrl,
  statusTone,
} from "./requestRules";
import { History } from "./History";
import { StatusPanel } from "./StatusPanel";
import { Thread } from "./Thread";
import "../don/don.css";
import "./order-requests.css";

function OrderCard({ r, o, canOrder }: { r: OrderRequest; o: Order | undefined; canOrder: boolean }) {
  return (
    <Card as="section">
      <h2>Đơn và khách</h2>
      <dl className="kv">
        <dt>Đơn</dt>
        <dd>
          {canOrder ? (
            <Link className="cell-a num" to={`/don/${r.orderId}`}>
              {r.orderCode}
            </Link>
          ) : (
            <span className="num">{r.orderCode}</span>
          )}
          {o !== undefined && (
            <>
              {" · "}
              <span className="money">{formatMoney(o.grandTotal)}</span>
            </>
          )}
        </dd>
        {o?.customer !== undefined && (
          <>
            <dt>Khách</dt>
            <dd>
              <span className="wrap-any">{o.customer.fullName}</span>
            </dd>
          </>
        )}
        <dt>Lý do</dt>
        <dd>{reasonText(r.reasonCode)}</dd>
      </dl>
    </Card>
  );
}

function Lines({ r }: { r: OrderRequest }) {
  if (r.lines.length === 0) return null;
  const exchange = r.kind === "exchange";
  return (
    <Card as="section">
      <h2>{exchange ? "Món khách muốn đổi" : "Món trong yêu cầu"}</h2>
      <DataTable<OrderRequest["lines"][number]>
        caption={exchange ? "Món khách muốn đổi" : "Món trong yêu cầu"}
        rows={r.lines}
        rowKey={(l) => l.variantId}
        columns={[
          {
            key: "item",
            header: "Món đã mua",
            phone: "title",
            cell: (l) => (
              <span className="rq-sp">
                <span className="wrap-any">{l.name ?? "Biến thể"}</span>
                {l.sku !== undefined && <span className="small muted num">{l.sku}</span>}
              </span>
            ),
          },
          { key: "qty", header: "SL", kind: "number", phone: "value", cell: (l) => l.qty },
          {
            key: "reason",
            header: "Lý do",
            phone: "meta",
            cell: (l) => (
              <span className="rq-sp">
                <span>{lineReasonText(l.reason)}</span>
                {l.note !== undefined && l.note !== "" && <span className="small muted wrap-any">{l.note}</span>}
              </span>
            ),
          },
          ...(exchange
            ? [
                {
                  key: "want",
                  header: "Muốn đổi sang",
                  cell: (l: OrderRequest["lines"][number]) =>
                    l.wantVariantId === undefined || l.wantVariantId === l.variantId ? (
                      <span className="muted">Cùng biến thể</span>
                    ) : l.want === undefined ? (
                      <span>Biến thể khác (không còn trong danh mục)</span>
                    ) : (
                      <span className="rq-sp">
                        <span className="wrap-any">{`${l.want.color} / ${l.want.size}`}</span>
                        <span className="small muted num">{l.want.sku}</span>
                        {l.want.available !== undefined && l.want.warehouseName !== undefined && (
                          <span className={l.want.available > 0 ? "small" : "small err-text"}>
                            {l.want.available > 0
                              ? `còn ${String(l.want.available)} ở ${l.want.warehouseName}`
                              : `hết ở ${l.want.warehouseName}`}
                          </span>
                        )}
                      </span>
                    ),
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}

function Photos({ r }: { r: OrderRequest }) {
  if (r.files.length === 0) return null;
  return (
    <Card as="section">
      <h2>{`Ảnh khách gửi (${String(r.files.length)})`}</h2>
      <div className="rq-imgs">
        {r.files.map((f, i) => {
          const url = safeImageUrl(f);
          if (url !== null) {
            return (
              <div key={f.fileId} className="img-tile">
                <div className="img-ph">{`Ảnh ${String(i + 1)}`}</div>
                <div className="img-b">
                  <a className={buttonClass("text", "sm")} href={url} target="_blank" rel="noopener noreferrer">
                    Mở ảnh
                  </a>
                  <span className="xs muted">Mở ở tab mới · link có hạn 10 phút</span>
                </div>
              </div>
            );
          }
          const [cls, title, note] =
            f.status === "processing"
              ? ["img-ph is-proc", "Đang xử lý ảnh…", "Ảnh sẽ hiện khi xử lý xong"]
              : f.status === "rejected"
                ? ["img-ph is-bad", "Ảnh bị từ chối", "Tệp không phải ảnh hợp lệ, không mở được"]
                : f.status === "missing"
                  ? ["img-ph is-lost", "Ảnh không còn", "Tệp đã bị dọn hoặc hết hạn"]
                  : ["img-ph is-bad", `Ảnh ${String(i + 1)}`, "Không mở được"];
          return (
            <div key={f.fileId} className="img-tile">
              <div className={cls}>{title}</div>
              <div className="img-b">
                <span className={f.status === "rejected" ? "xs err-text" : "xs muted"}>{note}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/** Yêu cầu hủy đơn đã gửi hãng: thân trang có nút phụ "Mở đơn để hủy vận đơn" (nút chính duy nhất là nút xử lý), đầu trang không lặp nút mở đơn. */
const shippedCancel = (r: OrderRequest, o: Order | undefined): boolean =>
  r.kind === "cancel" && !isClosed(r.status) && o?.currentShipmentId !== undefined;

/** Hộp trạng thái đã đóng / hướng dẫn gửi trả / yêu cầu hủy đơn đã gửi hãng (mockup C, E). */
function StateBox({ r, o, canOrder }: { r: OrderRequest; o: Order | undefined; canOrder: boolean }) {
  return (
    <>
      {r.status === "cancelled" && (
        <Notice tone="info" title="Khách đã rút yêu cầu trên website">
          {r.resolvedAt === undefined ? "" : `lúc ${shortTime(r.resolvedAt)}`}. Không cần xử lý.
        </Notice>
      )}
      {(r.status === "resolved" || r.status === "rejected") && (
        <Notice tone="info" title="Yêu cầu đã đóng.">
          {r.resolvedAt === undefined ? "" : ` ${STATUS_TEXT[r.status]} lúc ${shortTime(r.resolvedAt)}.`}
          {r.outcome?.reason !== undefined && (
            <span className="wrap-any">{` Lý do khách thấy: "${r.outcome.reason}"`}</span>
          )}
          {r.outcome?.trackingCode !== undefined && ` Mã vận đơn đơn đổi: ${r.outcome.trackingCode}.`}
        </Notice>
      )}
      {r.shipBack !== undefined && (
        <Notice tone="info" title="Khách gửi hàng về">
          <dl className="kv">
            <dt>Địa chỉ</dt>
            <dd className="wrap-any">{r.shipBack.address}</dd>
            <dt>Mã trên kiện</dt>
            <dd className="num">{r.shipBack.packageCode}</dd>
            <dt>Gửi trước</dt>
            <dd className="num">{shortTime(r.shipBack.deadline)}</dd>
          </dl>
        </Notice>
      )}
      {shippedCancel(r, o) && (
        <Card as="section">
          <Stack gap="ms">
            <p>
              {`Đơn ${r.orderCode} `}
              <b>đã gửi hãng</b> nên website không tự hủy được; khách gửi yêu cầu hủy.
            </p>
            {canOrder && <Button to={`/don/${r.orderId}`}>Mở đơn để hủy vận đơn</Button>}
            <p className="hint">Hủy vận đơn ở màn Đơn, xong quay lại đây chọn Hoàn tất.</p>
          </Stack>
        </Card>
      )}
    </>
  );
}

function Body({ r, perms, inPanel }: { r: OrderRequest; perms: ReturnType<typeof usePerms>; inPanel: boolean }) {
  const canOrder = perms.can("order.read");
  const canManage = perms.can("order.requests.manage");
  const order = useRequestOrder(r.orderId, canOrder);
  const o = order.data;
  const [busy, setBusy] = useState(false);
  const closed = isClosed(r.status);
  const header = (
    <PageHeader
      title={`${KIND_TITLE[r.kind]} ${r.ref}`}
      {...(inPanel
        ? {}
        : {
            crumbs: [
              { label: "Đơn hàng", to: "/don" },
              { label: "Yêu cầu về đơn hàng", to: "/don/yeu-cau" },
              { label: r.ref },
            ],
          })}
      status={<StatusChip tone={statusTone(r.status)}>{STATUS_TEXT[r.status]}</StatusChip>}
      meta={`Gửi từ website lúc ${shortTime(r.createdAt)} · cập nhật ${shortTime(r.updatedAt)}`}
      {...(canOrder && !shippedCancel(r, o)
        ? { actions: <Button to={`/don/${r.orderId}`}>{`Mở đơn ${r.orderCode}`}</Button> }
        : {})}
    />
  );
  return (
    <div className="rq-detail">
      <Stack gap="lg">
        {inPanel ? <DetailHead>{header}</DetailHead> : header}
        <div className="cols">
          {/* Thẻ xử lý đứng đầu trong mã để điện thoại thấy nút ngay màn đầu; máy tính đặt cột phải bằng CSS. */}
          {!closed && canManage && <StatusPanel r={r} busy={busy} onPending={setBusy} />}
          {!closed && !canManage && (
            <Card as="section" className="rq-act">
              <h2>Xử lý yêu cầu</h2>
              <p className="small muted">
                Bạn chỉ có quyền xem yêu cầu (thiếu quyền &quot;Xử lý yêu cầu về đơn hàng&quot;). Không gửi tin, không
                đổi trạng thái được; nhờ Quản lý cấp quyền.
              </p>
            </Card>
          )}
          <div className="stack rq-main">
            <StateBox r={r} o={o} canOrder={canOrder} />
            <OrderCard r={r} o={o} canOrder={canOrder} />
            <Lines r={r} />
            <Photos r={r} />
            <Thread r={r} canWrite={canManage && !closed} busy={busy} onPending={setBusy} />
          </div>
          <History r={r} />
        </div>
      </Stack>
    </div>
  );
}

/** Một yêu cầu: trang riêng /don/yeu-cau/:id (link cũ) hoặc trong hộp chi tiết của danh sách (`inPanel`, Task 714). */
export function RequestDetail({ id: idProp, inPanel = false }: { id?: string; inPanel?: boolean } = {}) {
  const routeId = useParams().id ?? "";
  const id = idProp ?? routeId;
  const q = useRequest(id);
  const perms = usePerms();
  if (q.isError) {
    return (
      <Notice tone="err" title="Chưa tải được yêu cầu.">
        {errorMessage(q.error)} <Button to="/don/yeu-cau">Về danh sách yêu cầu</Button>
      </Notice>
    );
  }
  // Chờ cả quyền: không vẽ tạm như "chỉ xem" rồi mới hiện thẻ xử lý.
  if (q.data === undefined || !perms.loaded) return <p className="muted">Đang tải yêu cầu…</p>;
  return <Body r={q.data} perms={perms} inPanel={inPanel} />;
}
