// Danh sách mã giảm giá /ma-giam-gia (kế hoạch M2 Task M2-30; mockup docs/mockups/m2/ma-giam-gia.html trạng thái A–C).
// Máy chủ trả mã mới nhất trước, lọc theo q (mã hoặc tên), status (active/disabled), batchId; hết hạn, hết lượt, chưa
// tới ngày là trạng thái hiện suy từ hạn và lượt. API chưa có danh sách đợt mã: ô "Đợt mã" chỉ có các đợt đang thấy
// trên trang (mã thuộc đợt) và đợt vừa tạo.
import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { countCoupons, getCouponBatch, listCoupons, type Coupon, type CouponBatch, type CouponPage } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { formatMoney } from "../products/productRules";
import {
  ActionMenu,
  Button,
  DataTable,
  Dialog,
  FilterBar,
  PageHeader,
  Progress,
  Select,
  Stack,
  StatusChip,
  Tabs,
  type ActionMenuItem,
  type DataColumn,
  type TabItem,
  Tip,
} from "../../ui";
import { BatchProgress, useBatchJob } from "./BatchForm";
import { copyCode } from "./copyCode";
import { batchKey, COUPON_TOPIC, PAGE, takeHandedBatch, usePerms } from "./couponData";
import { CouponDetail } from "./CouponDetail";
import { STATE_CHIP, conditionText, couponState, discountText, remainingText } from "./couponRules";
import "./ma-giam-gia.css";
import { COUPONS_GUIDE } from "./guide";

const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

/** Nhãn tình trạng của mockup đã chốt; key trùng tham số `state` của listCoupons ("" = tất cả). */
type StateKey = "" | "running" | "upcoming" | "nearly_used_up" | "ended" | "disabled";

const batchLabel = (b: CouponBatch | undefined) =>
  b === undefined ? undefined : `Đợt: ${b.name} (${NUM.format(b.quantity)} mã)`;

/** Cột "Đã dùng": có tổng lượt thì thanh tiến độ (đỏ khi còn dưới 10% lượt), không giới hạn thì chỉ số lượt. */
function UsedCell({ c }: { c: Coupon }) {
  if (c.maxUses === undefined) return <span className="num">{String(c.usedCount)}</span>;
  return <Progress value={c.usedCount} max={c.maxUses} />;
}

function columns(now: number, batchOf: Map<string, CouponBatch>): readonly DataColumn<Coupon>[] {
  return [
    {
      key: "code",
      header: "Mã",
      phone: "title",
      cell: (c) => (
        <div className="c-code">
          <Tip text={c.code}>
            <Link className="bold num" to={`/ma-giam-gia?ma=${c.id}`}>
              {c.code}
            </Link>
          </Tip>
          <span className="small muted ellip">
            {batchLabel(c.batchId === undefined ? undefined : batchOf.get(c.batchId)) ?? c.name}
          </span>
        </div>
      ),
    },
    { key: "discount", header: "Giảm", phone: "meta", cell: (c) => discountText(c) },
    { key: "condition", header: "Điều kiện", truncate: true, phone: "hide", cell: (c) => conditionText(c) },
    { key: "used", header: "Đã dùng", phone: "value", cell: (c) => <UsedCell c={c} /> },
    {
      key: "revenue",
      header: "Doanh số mang về",
      kind: "money",
      phone: "hide",
      cell: (c) => (c.revenue === undefined ? "—" : <span className="num">{formatMoney(c.revenue)}</span>),
    },
    {
      key: "state",
      header: "Trạng thái",
      phone: "badge",
      cell: (c) => {
        const chip = STATE_CHIP[couponState(c, now)];
        return <StatusChip tone={chip.tone}>{chip.label}</StatusChip>;
      },
    },
    {
      key: "left",
      header: "Còn",
      phone: "meta",
      cell: (c) => <span className="small num">{remainingText(c, now)}</span>,
    },
  ];
}

/** Menu "…" của một dòng: xem chi tiết, sao chép mã. */
function rowMenu(c: Coupon, open: (c: Coupon) => void): readonly ActionMenuItem[] {
  return [
    {
      label: "Xem chi tiết",
      icon: "view",
      onSelect: () => {
        open(c);
      },
    },
    {
      label: "Sao chép mã",
      icon: "copy",
      onSelect: () => {
        copyCode(c.code);
      },
    },
  ];
}

export function CouponList() {
  const perms = usePerms();
  const navigate = useNavigate();
  // Chi tiết mã mở ngay trên danh sách (khung bên phải, chủ shop 12/12): ?ma=<id>, quay lại không mất chỗ đang xem.
  const [params, setParams] = useSearchParams();
  const openId = params.get("ma");
  const openCoupon = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id === null) next.delete("ma");
    else next.set("ma", id);
    setParams(next, { replace: id === null });
  };
  const job = useBatchJob();
  // Trang "Tạo đợt mã" trao thân đã kiểm sang đây (couponData.handOffBatch): gửi một lần.
  useEffect(() => {
    const b = takeHandedBatch();
    if (b !== null) void job.start(b);
    // Chỉ một lần khi mở danh sách; job.start đổi theo mỗi lần vẽ nhưng không được gửi lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [q, setQ] = useState("");
  const [state, setState] = useState<StateKey>("running");
  const [batchId, setBatchId] = useState("");
  const [now] = useState(() => Date.now());
  // Đổi khóa để dựng lại ô tìm (ô giữ chữ riêng) khi "Bỏ mọi bộ lọc".
  const [filterKey, setFilterKey] = useState(0);

  const query = {
    ...(q === "" ? {} : { q }),
    ...(state === "" ? {} : { state }),
    ...(batchId === "" ? {} : { batchId }),
    limit: PAGE,
  };
  const list = useInfiniteQuery({
    queryKey: queryKey(COUPON_TOPIC, "list", query),
    initialPageParam: "",
    getNextPageParam: (last: CouponPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listCoupons({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const counts = useQuery({
    queryKey: queryKey(COUPON_TOPIC, "counts"),
    queryFn: () => unwrap(countCoupons()),
  });
  const rows = list.data?.pages.flatMap((p) => p.items);

  // Đợt đang thấy: đợt của các dòng, đợt đang lọc, đợt vừa tạo (mỗi đợt một lần đọc getCouponBatch).
  const ids = [
    ...new Set([
      ...(rows ?? []).flatMap((c) => (c.batchId === undefined ? [] : [c.batchId])),
      ...(batchId === "" ? [] : [batchId]),
      ...(job.done === null ? [] : [job.done.id]),
    ]),
  ];
  const batches = useQueries({
    queries: ids.map((id) => ({
      queryKey: batchKey(id),
      queryFn: () => unwrap(getCouponBatch({ path: { batchId: id } })),
    })),
  });
  const batchOf = new Map<string, CouponBatch>();
  for (const b of batches) if (b.data !== undefined) batchOf.set(b.data.id, b.data);
  const canManage = perms.can("promotion.manage");
  // Chưa có mã nào (đếm = 0) thì không phải kết quả lọc: hiện "Chưa có mã giảm giá nào" kèm nút Tạo mã, không "Bỏ mọi bộ lọc".
  const none = counts.data?.total === 0 && q === "" && batchId === "";
  const filtered = !none && (q !== "" || state !== "" || batchId !== "");

  /** Bấm vào dòng (trừ liên kết, nút, ô nhập trong dòng) mở chi tiết mã của dòng đó. */
  const openRow = (e: MouseEvent<HTMLElement>, list: readonly Coupon[] | undefined) => {
    if (!(e.target instanceof Element) || e.target.closest("a, button, input, select, [role=menu]") !== null) return;
    const tr = e.target.closest("tbody tr");
    if (tr === null || list === undefined) return;
    const i = [...(tr.parentElement?.children ?? [])].indexOf(tr);
    const c = list[i];
    if (c !== undefined) openCoupon(c.id);
  };

  const n = counts.data;
  const tabs: TabItem[] = [
    { key: "running", label: "Đang chạy", ...(n === undefined ? {} : { count: n.running }) },
    { key: "upcoming", label: "Sắp bắt đầu", ...(n === undefined ? {} : { count: n.upcoming }) },
    { key: "nearly_used_up", label: "Sắp hết lượt", ...(n === undefined ? {} : { count: n.nearlyUsedUp }) },
    { key: "ended", label: "Đã kết thúc", ...(n === undefined ? {} : { count: n.ended }) },
    { key: "disabled", label: "Đã tắt", ...(n === undefined ? {} : { count: n.disabled }) },
    { key: "", label: "Tất cả", ...(n === undefined ? {} : { count: n.total }) },
  ];
  const onTab = (key: string) => {
    setState(
      key === "running" || key === "upcoming" || key === "nearly_used_up" || key === "ended" || key === "disabled"
        ? key
        : "",
    );
  };

  const actions = canManage && (
    <>
      {/* H3: nút phụ hiện đủ trên laptop; điện thoại gom vào menu "…". */}
      <span className="c-desk">
        <Button
          disabled={job.act.pending}
          onClick={() => {
            void navigate("/ma-giam-gia/tao-dot");
          }}
        >
          Tạo mã riêng hàng loạt
        </Button>
      </span>
      <span className="c-phone">
        <ActionMenu
          label="Thao tác khác với mã giảm giá"
          disabled={job.act.pending}
          items={[
            {
              label: "Tạo mã riêng hàng loạt",
              onSelect: () => {
                void navigate("/ma-giam-gia/tao-dot");
              },
            },
          ]}
        />
      </span>
      <Button
        variant="primary"
        onClick={() => {
          void navigate("/ma-giam-gia/tao");
        }}
      >
        Tạo mã chung
      </Button>
    </>
  );

  return (
    <Stack gap="lg">
      <PageHeader
        guide={COUPONS_GUIDE}
        title="Mã giảm giá"
        actions={actions}
        meta="Mỗi đơn dùng tối đa một mã. Lượt dùng trừ khi tạo đơn, trả lại khi đơn bị hủy trước khi giao."
      />

      <BatchProgress job={job} onShow={setBatchId} />

      <Stack gap="md">
        <Tabs label="Tình trạng mã" tabs={tabs} value={state} onChange={onTab} />

        <FilterBar
          key={filterKey}
          search={{
            label: "Tìm mã",
            placeholder: "Tìm theo mã hoặc tên",
            onSearch: (v) => {
              setQ(v.trim());
            },
          }}
          extra={
            <div className="c-batch-pick">
              <Select
                label="Đợt mã"
                placeholder="Mọi đợt mã"
                value={batchId}
                onChange={setBatchId}
                options={[...batchOf.values()].map((b) => ({ value: b.id, label: b.name }))}
              />
            </div>
          }
        />

        {/* W1: bấm chỗ nào trên dòng cũng mở chi tiết (DataTable chưa có onRowClick: ghi ở "Việc phát hiện thêm"). */}
        <div
          className="c-list"
          onClick={(e) => {
            openRow(e, rows);
          }}
        >
          <DataTable
            caption="Danh sách mã giảm giá"
            columns={columns(now, batchOf)}
            rowActions={(c) =>
              rowMenu(c, (x) => {
                openCoupon(x.id);
              })
            }
            actionsLabel={(c) => `Thao tác với mã ${c.code}`}
            rows={rows}
            rowKey={(c) => c.id}
            loading={list.isPending}
            error={list.isError ? list.error : undefined}
            onRetry={() => void list.refetch()}
            empty={{
              title: "Chưa có mã giảm giá nào",
              ...(canManage
                ? {
                    action: {
                      label: "Tạo mã chung",
                      onClick: () => {
                        void navigate("/ma-giam-gia/tao");
                      },
                    },
                  }
                : {}),
            }}
            filtered={filtered}
            filteredText="Không có mã nào khớp"
            onClearFilters={() => {
              setQ("");
              setState("");
              setBatchId("");
              setFilterKey((k) => k + 1);
            }}
            more={
              rows === undefined || rows.length === 0
                ? undefined
                : {
                    shown: rows.length,
                    hasMore: list.hasNextPage,
                    noun: filtered ? "mã khớp" : "mã mới nhất",
                    onMore: () => void list.fetchNextPage(),
                    loading: list.isFetchingNextPage,
                  }
            }
          />
        </div>
      </Stack>
      <Dialog
        wide
        open={openId !== null}
        title="Mã giảm giá"
        onClose={() => {
          openCoupon(null);
        }}
      >
        {openId !== null && <CouponDetail id={openId} inPanel />}
      </Dialog>
    </Stack>
  );
}
