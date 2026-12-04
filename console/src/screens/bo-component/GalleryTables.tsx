// Mục "4. Bảng" và "8. Khung trang" của trang Bộ component (Task 569): mỗi thành phần ở trạng thái chính. Không gọi API.
import { useState } from "react";
import {
  BulkBar,
  DataTable,
  FilterBar,
  PageHeader,
  Pager,
  ActionBar,
  Button,
  RemovableChip,
  SaveBar,
  Segmented,
  Stack,
  StatusChip,
  Steps,
  Tabs,
  toast,
  useLongPress,
  type DataColumn,
} from "../../ui";

interface Model {
  id: string;
  name: string;
  sku: string;
  price: string;
  stock: number;
  on: boolean;
}

const MODELS: Model[] = [
  {
    id: "m1",
    name: "Đầm suông công sở cổ vuông tay lỡ phối nút ngọc trai dáng dài qua gối màu be sữa",
    sku: "DAM0123",
    price: "350.000 – 420.000 đ",
    stock: 46,
    on: true,
  },
  { id: "m2", name: "Áo sơ mi lụa cổ đức tay dài", sku: "AO0456", price: "289.000 đ", stock: 12, on: true },
  { id: "m3", name: "Quần âu ống đứng cạp cao", sku: "QU0789", price: "320.000 đ", stock: -2, on: false },
];

const COLS: DataColumn<Model>[] = [
  { key: "name", header: "Mẫu", cell: (m) => m.name, truncate: true, footer: "Tổng 3 mẫu" },
  { key: "price", header: "Giá bán", cell: (m) => m.price, align: "right", sortable: true },
  { key: "stock", header: "Có thể bán", cell: (m) => <b>{m.stock}</b>, align: "right", footer: "56" },
  {
    key: "st",
    header: "Trạng thái",
    cell: (m) => <StatusChip tone={m.on ? "success" : "danger"}>{m.on ? "Đang bán" : "Thiếu hàng"}</StatusChip>,
  },
];

/** Thẻ đơn kiểu điện thoại (D5): giữ lâu để chọn, chạm để mở. */
function LongPressCard() {
  const bind = useLongPress();
  return (
    <div
      className="ui-gallery-card"
      role="button"
      tabIndex={0}
      onClick={() => {
        toast("Mở đơn DH1024");
      }}
      {...bind(() => {
        toast("Đã chọn đơn DH1024 (nhấn lâu)");
      })}
    >
      Thẻ đơn DH1024 — giữ lâu trên điện thoại để chọn
    </div>
  );
}

export function GalleryTables() {
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set(["m1", "m2"]));
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "price", dir: "desc" });
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState("use");
  const [open, setOpen] = useState(false);
  const [chips, setChips] = useState([
    { key: "debt", label: "Có công nợ" },
    { key: "st", label: "Đang dùng" },
  ]);
  const [range, setRange] = useState("7d");
  const [dirty, setDirty] = useState(true);
  const [saved, setSaved] = useState<Date | undefined>(undefined);
  return (
    <>
      <section aria-labelledby="g-bang" className="ui-gallery-bulk">
        <h2 id="g-bang">4. Bảng</h2>
        <BulkBar
          count={sel.size}
          noun="mẫu"
          actions={[
            {
              label: "Ngừng bán",
              onClick: () => {
                toast("Ngừng bán");
              },
            },
            {
              label: "Xuất Excel",
              onClick: () => {
                toast("Xuất Excel");
              },
            },
            {
              label: "In nhãn",
              onClick: () => {
                toast("In nhãn");
              },
            },
          ]}
          onClear={() => {
            setSel(new Set());
          }}
        />
        <DataTable<Model>
          caption="Danh sách mẫu"
          columns={COLS}
          rows={MODELS}
          rowKey={(m) => m.id}
          // Bấm cả dòng mở chi tiết (Task 646); điện thoại: giữ lâu một dòng để chọn, đang chọn thì chạm là bật/tắt.
          onRowClick={(m) => {
            toast(`Mở ${m.sku}`);
          }}
          // Trạng thái dòng: m2 đang mở (is-open), m3 mờ vì ngừng bán (is-muted); is-err cho dòng lỗi.
          rowClass={(m) => (m.id === "m2" ? "is-open" : m.id === "m3" ? "is-muted" : undefined)}
          sort={sort}
          onSort={(key) => {
            setSort((s) => ({ key, dir: s.key === key && s.dir === "desc" ? "asc" : "desc" }));
          }}
          selection={{ selected: sel, onChange: setSel, rowLabel: (m) => `Chọn ${m.sku}` }}
          rowActions={() => [
            {
              label: "Xem",
              onSelect: () => {
                toast("Xem");
              },
            },
            {
              label: "Xóa",
              danger: true,
              onSelect: () => {
                toast("Xóa");
              },
            },
          ]}
          actionsLabel={(m) => `Thao tác ${m.sku}`}
          more={{
            shown: 3,
            total: 200,
            step: 50,
            noun: "mẫu",
            hasMore: true,
            onMore: () => {
              toast("Tải thêm");
            },
          }}
        />
        <LongPressCard />
        <DataTable<Model>
          caption="Đang tải"
          columns={COLS}
          rows={undefined}
          rowKey={(m) => m.id}
          loading
          loadingLabel="Đang tải mẫu"
        />
        <DataTable<Model>
          caption="Trống do lọc"
          columns={COLS}
          rows={[]}
          rowKey={(m) => m.id}
          filtered
          filteredText='Đang lọc: "Hết hàng", danh mục "Áo sơ mi". Bỏ bớt bộ lọc để xem thêm.'
          onClearFilters={() => {
            toast("Bỏ lọc");
          }}
        />
        <Pager
          page={page}
          pageCount={24}
          onPage={setPage}
          pageSize={50}
          pageSizes={[20, 50, 100]}
          onPageSize={() => undefined}
        />
      </section>
      <section aria-labelledby="g-khung">
        <h2 id="g-khung">8. Khung trang</h2>
        <PageHeader
          title="Nhà cung cấp"
          status={<StatusChip tone="success">Đang dùng</StatusChip>}
          meta="Cập nhật 14:22 · 24 nhà cung cấp"
        />
        <Stack gap="sm">
          <p className="small muted">
            Stack: khoảng cách giữa các khối theo thang xs 4 · sm 8 · ms 12 · md 16 · lg 24.
          </p>
          <div className="ui-ph-meta">
            <StatusChip tone="new">Mới</StatusChip>
            <StatusChip tone="current">Đang xác nhận</StatusChip>
            <StatusChip tone="attention">Chờ khách xác nhận</StatusChip>
            <StatusChip tone="danger">Chờ duyệt giảm giá</StatusChip>
            <StatusChip tone="success">Đã giao</StatusChip>
            <StatusChip tone="off">Nháp</StatusChip>
          </div>
        </Stack>
        <Tabs
          label="Trạng thái nhà cung cấp"
          tabs={[
            { key: "use", label: "Đang dùng", count: 24 },
            { key: "off", label: "Đã ngừng", count: 3 },
          ]}
          value={tab}
          onChange={setTab}
        />
        <FilterBar
          search={{ label: "Tìm nhà cung cấp", placeholder: "Tên, mã, SĐT nhà cung cấp", onSearch: () => undefined }}
          filterCount={chips.length}
          filtersOpen={open}
          onToggleFilters={() => {
            setOpen((v) => !v);
          }}
          panel={<p className="small muted">Khung lọc chi tiết do màn dựng.</p>}
          extra={
            <Segmented
              label="Kỳ"
              value={range}
              onChange={setRange}
              options={[
                { value: "today", label: "Hôm nay" },
                { value: "7d", label: "7 ngày" },
                { value: "month", label: "Tháng này" },
              ]}
            />
          }
          chips={chips}
          onRemoveChip={(k) => {
            setChips((c) => c.filter((x) => x.key !== k));
          }}
          onClearAll={() => {
            setChips([]);
          }}
        />
        <SaveBar
          dirty={dirty}
          dirtyCount={3}
          savedAt={saved}
          onSave={() => {
            setDirty(false);
            setSaved(new Date());
          }}
          onDiscard={() => {
            setDirty(false);
          }}
          extra={<Button>Xem trước</Button>}
        />
        <ActionBar note="Chọn hồ sơ giữ lại">
          <Button>Không gộp</Button>
          <Button variant="primary">Gộp</Button>
        </ActionBar>
        <RemovableChip removeLabel="Bỏ nhãn VIP" onRemove={() => undefined}>
          VIP
        </RemovableChip>
        <Steps label="Tiến trình đơn" steps={["Tạo đơn", "Xác nhận", "Gửi hãng", "Giao xong"]} current={1} />
      </section>
    </>
  );
}
