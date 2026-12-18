// Bảng mảnh nhỏ của khung (Task 716) để chủ shop duyệt bằng ảnh: màu mọi trạng thái đơn và vận đơn, định dạng tiền /
// số / ngày / SĐT, ảnh thu nhỏ (không ảnh, dọc, ngang, lỗi), nhãn +N, khối trống / lỗi / 403 / đang tải / đang lưu,
// thanh phân trang ở các cỡ dữ liệu.
import type { ReactNode } from "react";
import type { ShipmentStatus } from "../api";
import { Button } from "@/components/ui/button";
import { LABEL_ORDER, LABEL_TEXT } from "../screens/don/labels";
import {
  Clamp,
  EmptyBlock,
  ErrorBlock,
  ForbiddenBlock,
  LoadingLines,
  Money,
  Num,
  OneLine,
  ORDER_HUE,
  Pager,
  Phone,
  Saving,
  SHIPMENT_HUE,
  StatusBadge,
  TagLine,
  Thumb,
  formatDate,
  formatDateTime,
} from "../shared/khung";
import { IMG_BROKEN, IMG_LANDSCAPE, IMG_PORTRAIT, IMG_SQUARE, NAME_120, NAME_EMOJI, NOSPACE_60, TAGS_12 } from "./data";

const SHIP_TEXT: Record<ShipmentStatus, string> = {
  creating: "Đang tạo vận đơn",
  awaiting_pickup: "Chờ lấy hàng",
  shipping: "Đang giao",
  delivery_failed: "Giao thất bại",
  delivered: "Đã giao",
  returning: "Đang hoàn",
  returned: "Đã hoàn",
  cancel_requested: "Đang yêu cầu hủy",
  cancelled: "Đã hủy",
};

const SHIP_ORDER: readonly ShipmentStatus[] = [
  "creating",
  "awaiting_pickup",
  "shipping",
  "delivery_failed",
  "delivered",
  "returning",
  "returned",
  "cancel_requested",
  "cancelled",
];

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const NOW = new Date(Date.UTC(2026, 11, 18, 7, 30));
const noop = () => undefined;

export function Pieces() {
  return (
    <div className="flex min-w-0 flex-col gap-4 p-3 md:p-5">
      <h1 className="text-xl font-semibold">Mảnh nhỏ của khung</h1>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <Block title="Trạng thái đơn (17 nhãn của máy chủ)">
          <div className="flex flex-wrap gap-2">
            {LABEL_ORDER.map((l) => (
              <StatusBadge key={l} hue={ORDER_HUE[l]}>
                {LABEL_TEXT[l]}
              </StatusBadge>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Vàng: chờ mình làm · Đỏ: phải xử lý ngay · Xanh dương: đang chạy · Tím: ở kho · Ngọc: ở hãng · Lá: xong ·
            Cam: hàng đi ngược · Xám: nháp, đã hủy, đã đóng.
          </p>
        </Block>
        <Block title="Trạng thái vận đơn">
          <div className="flex flex-wrap gap-2">
            {SHIP_ORDER.map((k) => (
              <StatusBadge key={k} hue={SHIPMENT_HUE[k]}>
                {SHIP_TEXT[k]}
              </StatusBadge>
            ))}
          </div>
        </Block>
        <Block title="Tiền, số, ngày, SĐT">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">0 đồng</dt>
            <dd className="text-right">
              <Money value={0} />
            </dd>
            <dt className="text-muted-foreground">Hoàn tiền</dt>
            <dd className="text-right">
              <Money value={-489_000} />
            </dd>
            <dt className="text-muted-foreground">Rất lớn</dt>
            <dd className="text-right">
              <Money value={1_234_567_890} />
            </dd>
            <dt className="text-muted-foreground">Số lượng 0 / 99.999</dt>
            <dd className="flex justify-end gap-4">
              <Num value={0} />
              <Num value={99_999} />
            </dd>
            <dt className="text-muted-foreground">Ngày · giờ</dt>
            <dd className="text-right tabular-nums">
              {formatDate(NOW)} · {formatDateTime(NOW, NOW)} · {formatDateTime("2026-12-17T02:15:00Z", NOW)} ·{" "}
              {formatDateTime("2025-11-02T02:15:00Z", NOW)}
            </dd>
            <dt className="text-muted-foreground">SĐT che</dt>
            <dd className="text-right">
              <Phone value="0912345678" />
            </dd>
          </dl>
        </Block>
        <Block title="Ảnh thu nhỏ: không ảnh · dọc · ngang · vuông · ảnh lỗi">
          <div className="flex flex-wrap items-end gap-3">
            {[undefined, IMG_PORTRAIT, IMG_LANDSCAPE, IMG_SQUARE, IMG_BROKEN].map((src, i) => (
              <span key={i} className="flex items-end gap-2">
                <Thumb src={src} alt={`Ảnh ${String(i + 1)}`} size="sm" />
                <Thumb src={src} alt={`Ảnh ${String(i + 1)}`} />
                <Thumb src={src} alt={`Ảnh ${String(i + 1)}`} size="lg" />
              </span>
            ))}
          </div>
        </Block>
        <Block title="Chữ khó: một dòng, hai dòng, nhãn +N">
          <div className="flex w-full max-w-sm min-w-0 flex-col gap-2 text-sm">
            <OneLine text={NAME_120} />
            <OneLine text={NOSPACE_60} />
            <Clamp text={NAME_120} className="font-medium" />
            <Clamp text={NOSPACE_60} className="font-medium" />
            <OneLine text={NAME_EMOJI} />
            <TagLine tags={TAGS_12} max={3} />
            <TagLine tags={TAGS_12.slice(0, 2)} />
          </div>
        </Block>
        <Block title="Nút: bình thường · đang lưu · khóa">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Lưu và xác nhận</Button>
            <Button variant="outline">Lưu nháp</Button>
            <Button disabled>Lưu thay đổi</Button>
            <Button variant="destructive">Hủy đơn</Button>
            <Saving />
          </div>
        </Block>
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <Block title="Trống">
          <EmptyBlock title="Không có đơn nào khớp bộ lọc" text="Thử bỏ bớt bộ lọc hoặc đổi khoảng ngày." />
        </Block>
        <Block title="Lỗi">
          <ErrorBlock what="danh sách đơn" requestId="7f3a-91c2" onRetry={noop} />
        </Block>
        <Block title="Không có quyền (403)">
          <ForbiddenBlock what="báo cáo lợi nhuận" />
        </Block>
        <Block title="Đang tải">
          <LoadingLines rows={4} />
        </Block>
      </div>
      <Block title="Thanh phân trang: có tổng · chưa biết tổng · một dòng · trống">
        <div className="flex flex-col gap-2 overflow-hidden rounded-md border">
          <Pager
            page={0}
            pageSize={50}
            rowsOnPage={50}
            total={1284}
            hasNext
            noun="đơn"
            onPage={noop}
            onPageSize={noop}
          />
          <Pager page={2} pageSize={25} rowsOnPage={25} hasNext noun="khách" onPage={noop} onPageSize={noop} />
          <Pager
            page={0}
            pageSize={100}
            rowsOnPage={1}
            total={1}
            hasNext={false}
            noun="sản phẩm"
            onPage={noop}
            onPageSize={noop}
          />
          <Pager
            page={0}
            pageSize={50}
            rowsOnPage={0}
            total={0}
            hasNext={false}
            noun="đơn"
            onPage={noop}
            onPageSize={noop}
          />
        </div>
      </Block>
    </div>
  );
}
