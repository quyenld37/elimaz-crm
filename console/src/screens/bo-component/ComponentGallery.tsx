// Trang nội bộ "Bộ component" (Task 562, chỉ Chủ): mỗi component của src/ui ở các trạng thái chính, để soát mắt khi
// làm màn mới. Không gọi API.
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import {
  ActionMenu,
  Avatar,
  Banner,
  Button,
  confirm,
  confirmDelete,
  Count,
  DetailDialog,
  PageHeader,
  DetailHead,
  Drawer,
  EmptyState,
  ErrorState,
  ForbiddenState,
  FormDialog,
  GuideButton,
  IconButton,
  InfoList,
  Input,
  LoadingState,
  Money,
  NotFoundState,
  Notice,
  ProductThumb,
  Progress,
  RateBar,
  StatTile,
  StatTiles,
  STATUS_TONE,
  StatusChip,
  type StatusDomain,
  toast,
  type Tone,
  Label,
} from "../../ui";
import { ApiError } from "../../app/errors";
import { GalleryFields } from "./GalleryFields";
import { GalleryTables } from "./GalleryTables";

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
  const [form, setForm] = useState(false);
  const [name, setName] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [detail, setDetail] = useState(false);
  return (
    <div className="ui-gallery grid gap-6 [&>section]:grid [&>section]:gap-4 [&>section]:border-t [&>section]:border-rule [&>section]:pt-4">
      <h1>Bộ component</h1>
      <p className="muted">
        Trang nội bộ cho Chủ: mọi màn chỉ lắp từ bộ này. Mockup: docs/mockups/ux-2911/bo-component.html.
      </p>

      <section aria-labelledby="g-nut">
        <h2 id="g-nut">1. Nút</h2>
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
          <Button variant="primary">Lưu sản phẩm</Button>
          <Button>Hủy</Button>
          <Button variant="danger">Xóa vĩnh viễn</Button>
          <Button variant="danger-line">Hủy đơn</Button>
          <Button variant="text">Bỏ lọc</Button>
          <Button size="sm">Sửa</Button>
          <IconButton label="Mở" icon={<ExternalLinkIcon />} size="sm" />
        </div>
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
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
          <ActionMenu
            label="Trạng thái mẫu"
            triggerText="Đang mở"
            items={[
              { label: "Đang mở", current: true, onSelect: () => undefined },
              {
                label: "Xong",
                onSelect: () => {
                  setPicked("Xong");
                },
              },
            ]}
          />
          {picked !== "" && <span className="small muted">Đã chọn: {picked}</span>}
        </div>
      </section>

      <GalleryFields />
      <GalleryTables />

      <section aria-labelledby="g-hien">
        <h2 id="g-hien">3. Hiển thị</h2>
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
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
        <StatTiles label="Ô tóm tắt mẫu">
          <StatTile label="Doanh số hôm nay" value="18.450.000 ₫" sub="ô chính: featured" featured />
          <StatTile label="Có thể bán" value="2.418" sub="cái · 1.062 mã" />
          <StatTile label="Hết hàng" value="41" sub="mã" onClick={() => undefined} />
          <StatTile
            label="Thiếu so với phần giữ"
            value="2"
            sub="mã · cần nhập hoặc hủy giữ"
            alert
            onClick={() => undefined}
          />
        </StatTiles>
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
          <Money amount={1_800_000} />
          <Money amount={289_000} was={350_000} sale />
          <Money amount={-300_000} />
          <Progress value={87} max={200} unit="lượt" />
          <Progress value={96} max={100} warnText="sắp hết" />
        </div>
        {/* Thanh nhận/hoàn (Task 646): danh sách khách, hồ sơ khách, thẻ Khách trong chi tiết đơn. */}
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
          <RateBar received={9} returned={2} rateBp={1818} />
          <RateBar received={6} returned={4} rateBp={4000} alert />
          <RateBar received={0} returned={0} rateBp={0} />
          <RateBar received={21} returned={1} rateBp={454} showText={false} />
        </div>
        <InfoList
          items={[
            { label: "Mã khách", value: "KH000231" },
            { label: "Điện thoại", value: "0912 345 678" },
            { label: "Ghi chú", value: "" },
          ]}
        />
        <h3>Bảng trạng thái → tông</h3>
        <div className="ui-gallery-table grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-4 gap-y-2">
          {DOMAINS.map(({ key: d, title }) => (
            <div key={d}>
              <h4>{title}</h4>
              <div className="ui-gallery-row flex flex-wrap items-center gap-2">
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
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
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

      <section aria-labelledby="g-hop">
        <h2 id="g-hop">6. Hộp thoại</h2>
        <p className="muted">
          Esc hoặc bấm nền để đóng (trừ khi đang lưu hay có chữ chưa lưu). Dưới 760px thành tấm trượt từ đáy.
        </p>
        <div className="ui-gallery-row flex flex-wrap items-center gap-2">
          <Button
            onClick={() => {
              void confirm({
                title: "Xác nhận 3 đơn?",
                body: "Đơn chuyển sang “Đã xác nhận” và giữ hàng trong kho.",
                confirmLabel: "Xác nhận 3 đơn",
              }).then((ok) => toast(ok ? "Đã xác nhận" : "Đã hủy"));
            }}
          >
            Xác nhận
          </Button>
          <Button
            onClick={() => {
              void confirmDelete({
                title: "Xóa mã THU10?",
                body: "87 đơn đã dùng mã vẫn giữ giảm giá.",
                confirmLabel: "Xóa mã",
              }).then((ok) => toast(ok ? "Đã xóa" : "Không xóa"));
            }}
          >
            Xóa
          </Button>
          <Button
            onClick={() => {
              void confirmDelete({
                title: "Xóa vĩnh viễn 200 mã?",
                body: "Không hoàn tác được.",
                confirmLabel: "Xóa vĩnh viễn",
                typeToConfirm: "XOA 200 MA",
              }).then((ok) => toast(ok ? "Đã xóa" : "Không xóa"));
            }}
          >
            Xóa phải gõ chữ
          </Button>
          <Button
            onClick={() => {
              setForm(true);
            }}
          >
            Hộp có form
          </Button>
          <Button
            onClick={() => {
              setDrawer(true);
            }}
          >
            Khung bên
          </Button>
          <Button
            onClick={() => {
              setDetail(true);
            }}
          >
            Chi tiết trên danh sách
          </Button>
        </div>
        <FormDialog
          open={form}
          onClose={() => {
            setForm(false);
            setName("");
          }}
          title="Thêm nhà cung cấp"
          submitLabel="Thêm nhà cung cấp"
          submitDisabledReason={name.trim() === "" ? "Nhập tên nhà cung cấp" : undefined}
          dirty={name !== ""}
          onSubmit={() => {
            toast(`Đã thêm ${name}`);
            setForm(false);
            setName("");
          }}
        >
          <Label>
            Tên
            <Input
              className="ui-dlg-input block h-field w-full rounded-lg border border-input bg-background px-3 text-base text-ink"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </Label>
        </FormDialog>
        <Drawer
          open={drawer}
          onClose={() => {
            setDrawer(false);
          }}
          title="DH0001236 · Trần Thị Thu Hà"
          footer={
            <Button size="sm" variant="primary">
              Xác nhận
            </Button>
          }
        >
          <InfoList
            items={[
              { label: "Thu khách", value: <Money amount={1800000} /> },
              { label: "Món", value: "4 món" },
            ]}
          />
        </Drawer>
        {/* Task 714: chi tiết một bản ghi mở trên danh sách; đầu hộp là PageHeader của nội dung, ✕ đứng cuối. */}
        <DetailDialog
          open={detail}
          onClose={() => {
            setDetail(false);
          }}
          title="Hồ sơ khách"
        >
          <DetailHead>
            <PageHeader title="Trần Thị Thu Hà" meta="KH000231 · tạo 11/2026" actions={<Button>Sửa</Button>} />
          </DetailHead>
          <InfoList
            items={[
              { label: "Đã chi", value: <Money amount={8450000} /> },
              { label: "Đơn", value: "12 đơn" },
            ]}
          />
        </DetailDialog>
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

      <section aria-labelledby="g-huong-dan">
        <h2 id="g-huong-dan">8. Hướng dẫn sử dụng</h2>
        <p className="small muted">
          Mỗi màn khó truyền `guide` cho PageHeader; nút mở khung bên phải, không chặn trang.
        </p>
        <div>
          <GuideButton
            guide={{
              screen: "Phiếu kho",
              tasks: [
                {
                  label: "Nhập hàng",
                  steps: ["Bấm **Tạo phiếu nhập**.", "Bấm **Ghi sổ**."],
                  tip: "Chưa chắc thì lưu nháp.",
                },
                { label: "Chuyển kho", steps: ["Chọn kho đi, kho đến."] },
              ],
              note: "Phiếu đã ghi sổ không sửa được.",
            }}
          />
        </div>
      </section>
    </div>
  );
}
