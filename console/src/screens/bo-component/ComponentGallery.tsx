// Trang nội bộ "Bộ component" (Task 562, chỉ Chủ): mỗi component của src/ui ở các trạng thái chính, để soát mắt khi
// làm màn mới. Không gọi API.
import { useState } from "react";
import {
  ActionMenu,
  Avatar,
  Banner,
  Button,
  Count,
  EmptyState,
  ErrorState,
  ForbiddenState,
  IconButton,
  InfoList,
  LoadingState,
  Money,
  NotFoundState,
  Notice,
  ProductThumb,
  Progress,
  STATUS_TONE,
  StatusChip,
  toast,
  type StatusDomain,
  type Tone,
} from "../../ui";
import { ApiError } from "../../app/errors";

const DOMAINS: readonly { key: StatusDomain; title: string }[] = [
  { key: "order", title: "Đơn (nhãn)" },
  { key: "shipment", title: "Vận đơn" },
  { key: "stockDocument", title: "Phiếu kho" },
  { key: "coupon", title: "Mã giảm giá" },
  { key: "codStatement", title: "Bảng kê COD" },
  { key: "codMatch", title: "Dòng đối soát COD" },
  { key: "orderReturn", title: "Phiếu trả hàng" },
  { key: "carrierAccount", title: "Tài khoản hãng" },
  { key: "flashSale", title: "Flash sale" },
  { key: "channelAccount", title: "Kênh kết nối" },
  { key: "messageSend", title: "Gửi tin" },
  { key: "webCampaign", title: "Chiến dịch web" },
];

function toneRows(d: StatusDomain): [string, Tone][] {
  return Object.entries<Tone>(STATUS_TONE[d]);
}

export function ComponentGallery() {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState("");
  return (
    <div className="ui-gallery">
      <h1>Bộ component</h1>
      <p className="muted">
        Trang nội bộ cho Chủ: mọi màn chỉ lắp từ bộ này. Mockup: docs/mockups/ux-2911/bo-component.html.
      </p>

      <section aria-labelledby="g-nut">
        <h2 id="g-nut">1. Nút</h2>
        <div className="ui-gallery-row">
          <Button variant="primary">Lưu sản phẩm</Button>
          <Button>Hủy</Button>
          <Button variant="danger">Xóa vĩnh viễn</Button>
          <Button variant="danger-line">Hủy đơn</Button>
          <Button variant="text">Bỏ lọc</Button>
          <Button size="sm">Sửa</Button>
          <IconButton label="Mở" icon="↗" size="sm" />
        </div>
        <div className="ui-gallery-row">
          <Button
            variant="primary"
            loading={busy}
            loadingLabel="Đang lưu…"
            onClick={() => {
              setBusy(true);
              setTimeout(() => {
                setBusy(false);
              }, 1500);
            }}
          >
            Bấm để thử đang lưu
          </Button>
          <Button variant="primary" disabledReason="Chưa đủ thông tin">
            Lưu
          </Button>
          <ActionMenu
            label="Thao tác mẫu"
            items={[
              {
                label: "Sửa",
                onSelect: () => {
                  setPicked("Sửa");
                },
              },
              {
                label: "Đổi địa chỉ giao",
                onSelect: () => {
                  setPicked("Đổi");
                },
                disabledReason: "Đơn đã gửi hãng",
              },
              {
                label: "Xóa",
                danger: true,
                onSelect: () => {
                  setPicked("Xóa");
                },
              },
            ]}
          />
          {picked !== "" && <span className="small muted">Đã chọn: {picked}</span>}
        </div>
      </section>

      <section aria-labelledby="g-hien">
        <h2 id="g-hien">3. Hiển thị</h2>
        <div className="ui-gallery-row">
          <StatusChip tone="new">Mới</StatusChip>
          <StatusChip tone="current">Đang chọn</StatusChip>
          <StatusChip tone="success">Thành công</StatusChip>
          <StatusChip tone="danger">Cần xử lý</StatusChip>
          <StatusChip tone="off">Đã tắt</StatusChip>
          <Count n={18} />
          <Count n={12} alert />
          <Count n={150} />
          <Avatar name="Trần Thị Hương" />
          <Avatar name="" />
          <ProductThumb alt="Chưa có ảnh" />
          <ProductThumb src="data:," alt="Ảnh hỏng" />
        </div>
        <div className="ui-gallery-row">
          <Money amount={1_800_000} />
          <Money amount={289_000} was={350_000} sale />
          <Money amount={-300_000} />
          <Progress value={87} max={200} unit="lượt" />
          <Progress value={96} max={100} warnText="sắp hết" />
        </div>
        <InfoList
          items={[
            { label: "Mã khách", value: "KH000231" },
            { label: "Điện thoại", value: "0912 345 678" },
            { label: "Ghi chú", value: "" },
          ]}
        />
        <h3>Bảng trạng thái → tông</h3>
        <div className="ui-gallery-table">
          {DOMAINS.map(({ key: d, title }) => (
            <div key={d}>
              <h4>{title}</h4>
              <div className="ui-gallery-row">
                {toneRows(d).map(([k, tone]) => (
                  <StatusChip key={k} tone={tone}>
                    {k}
                  </StatusChip>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="g-bao">
        <h2 id="g-bao">5. Thông báo</h2>
        <Notice tone="info">Page mới vào ở chế độ chỉ xem: nhận tin, chưa gửi gì ra Facebook.</Notice>
        <Notice tone="ok">Đã đối soát 128 dòng, khớp hết.</Notice>
        <Notice tone="warn" title="Đơn đã gửi hãng.">
          Sửa địa chỉ ở đây không báo hãng.
        </Notice>
        <Notice
          tone="err"
          title="Không tải được tồn kho."
          action={{
            label: "Thử lại",
            onClick: () => {
              toast("Đã thử lại");
            },
          }}
        >
          Mất kết nối máy chủ.
        </Notice>
        <Banner
          action={{
            label: "Kết nối lại",
            onClick: () => {
              toast("Đang kết nối lại");
            },
          }}
        >
          Page ELIMAZ mất quyền: không gửi được tin.
        </Banner>
        <div className="ui-gallery-row">
          <Button
            onClick={() => {
              toast("Đã lưu sản phẩm DAM0123");
            }}
          >
            Toast thường
          </Button>
          <Button
            onClick={() => {
              toast("Đã xóa 3 mã giảm giá", {
                action: {
                  label: "Hoàn tác",
                  onClick: () => {
                    toast("Đã hoàn tác");
                  },
                },
              });
            }}
          >
            Toast Hoàn tác
          </Button>
          <Button
            onClick={() => {
              toast("Chưa lưu được: mất mạng", {
                tone: "err",
                action: {
                  label: "Thử lại",
                  onClick: () => {
                    toast("Đã lưu");
                  },
                },
              });
            }}
          >
            Toast lỗi
          </Button>
        </div>
      </section>

      <section aria-labelledby="g-trang">
        <h2 id="g-trang">7. Trạng thái của cả trang</h2>
        <EmptyState
          title="Chưa có nhà cung cấp"
          text="Thêm nhà cung cấp để ghi phiếu nhập và biết hàng nhập từ đâu."
          action={{
            label: "+ Thêm nhà cung cấp",
            onClick: () => {
              toast("Mở form thêm");
            },
          }}
          secondary={{
            label: "Nhập Excel",
            onClick: () => {
              toast("Mở nhập Excel");
            },
          }}
        />
        <LoadingState active label="Đang tải mẫu" kind="table" rows={3} cols={4} />
        <ErrorState
          error={new ApiError({ status: 503, code: "retry_later", requestId: "7f3a2c", details: {} })}
          title="Không tải được danh sách"
          onRetry={() => {
            toast("Đã thử lại");
          }}
        />
        <ForbiddenState what="xem báo cáo doanh số" permissionName="Báo cáo bán hàng" />
        <NotFoundState
          title="Không có đơn DH0009999"
          text="Có thể đơn đã bị gộp hoặc gõ nhầm mã."
          back={{ label: "Về danh sách đơn", to: "/don" }}
        />
      </section>
    </div>
  );
}
