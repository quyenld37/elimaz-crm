// Danh sách mã giảm giá /ma-giam-gia (kế hoạch M2 Task M2-30; mockup docs/mockups/m2/ma-giam-gia.html trạng thái A–C).
// Máy chủ trả mã mới nhất trước, lọc theo q (mã hoặc tên), status (active/disabled), batchId; hết hạn, hết lượt, chưa
// tới ngày là trạng thái hiện suy từ hạn và lượt. API chưa có danh sách đợt mã: ô "Đợt mã" chỉ có các đợt đang thấy
// trên trang (mã thuộc đợt) và đợt vừa tạo.
import { useInfiniteQuery, useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { countCoupons, getCouponBatch, listCoupons, type Coupon, type CouponBatch, type CouponPage } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { formatMoney } from "../products/productRules";
import {
  ActionMenu,
  Button,
  DataTable,
  FilterBar,
  PageHeader,
  Progress,
  Select,
  StatusChip,
  Tabs,
  toast,
  type DataColumn,
  type TabItem,
} from "../../ui";
import { BatchDialog, BatchProgress, useBatchJob } from "./BatchForm";
import { batchKey, COUPON_TOPIC, PAGE, usePerms } from "./couponData";
import { CreateCouponDialog } from "./CouponForm";
import { STATE_CHIP, conditionText, couponState, discountText, remainingText } from "./couponRules";
import "./ma-giam-gia.css";

const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
type Open = "create" | "batch" | null;

/** Nhãn tình trạng của mockup đã chốt; key trùng tham số `state` của listCoupons ("" = tất cả). */
type StateKey = "" | "running" | "upcoming" | "nearly_used_up" | "ended" | "disabled";

const batchLabel = (b: CouponBatch | undefined) =>
  b === undefined ? undefined : `Đợt: ${b.name} (${NUM.format(b.quantity)} mã)`;

/** Cột "Đã dùng": có tổng lượt thì thanh tiến độ (đỏ khi còn dưới 10% lượt), không giới hạn thì chỉ số lượt. */
function UsedCell({ c }: { c: Coupon }) {
  if (c.maxUses === undefined) return <span className="num">{String(c.usedCount)}</span>;
  return <Progress value={c.usedCount} max={c.maxUses} />;
}

/** Chép mã vào clipboard; trang không an toàn (không có navigator.clipboard) thì báo bằng toast, không ném. */
function copyCode(code: string) {
  const fail = () => {
    toast(`Trình duyệt không cho chép; mã: ${code}`, { tone: "err" });
  };
  try {
    navigator.clipboard.writeText(code).then(() => {
      toast(`Đã chép mã ${code}`);
    }, fail);
  } catch {
    fail(); // trang không an toàn: navigator.clipboard không có
  }
}

function columns(
  now: number,
  batchOf: Map<string, CouponBatch>,
  open: (c: Coupon) => void,
): readonly DataColumn<Coupon>[] {
  return [
    {
      key: "code",
      header: "Mã",
      cell: (c) => (
        <div className="c-code">
          <Link className="bold num" to={`/ma-giam-gia/${c.id}`}>
            {c.code}
          </Link>
          <span className="small muted ellip">
            {batchLabel(c.batchId === undefined ? undefined : batchOf.get(c.batchId)) ?? c.name}
          </span>
        </div>
      ),
    },
    { key: "discount", header: "Giảm", cell: (c) => discountText(c) },
    { key: "condition", header: "Điều kiện", cell: (c) => conditionText(c) },
    { key: "used", header: "Đã dùng", cell: (c) => <UsedCell c={c} /> },
    {
      key: "revenue",
      header: "Doanh số mang về",
      align: "right",
      cell: (c) => (c.revenue === undefined ? "—" : <span className="num">{formatMoney(c.revenue)}</span>),
    },
    {
      key: "state",
      header: "Trạng thái",
      cell: (c) => {
        const chip = STATE_CHIP[couponState(c, now)];
        return <StatusChip tone={chip.tone}>{chip.label}</StatusChip>;
      },
    },
    { key: "left", header: "Còn", cell: (c) => <span className="small num">{remainingText(c, now)}</span> },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      cell: (c) => (
        <ActionMenu
          label={`Thao tác với mã ${c.code}`}
          items={[
            {
              label: "Xem chi tiết",
              onSelect: () => {
                open(c);
              },
            },
            {
              label: "Sao chép mã",
              onSelect: () => {
                copyCode(c.code);
              },
            },
          ]}
        />
      ),
    },
  ];
}

export function CouponList() {
  const perms = usePerms();
  const navigate = useNavigate();
  const job = useBatchJob();
  const [q, setQ] = useState("");
  const [state, setState] = useState<StateKey>("running");
  const [batchId, setBatchId] = useState("");
  const [open, setOpen] = useState<Open>(null);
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
      <Button
        disabled={job.act.pending}
        onClick={() => {
          setOpen("batch");
        }}
      >
        Tạo đợt mã
      </Button>
      <Button
        variant="primary"
        onClick={() => {
          setOpen("create");
        }}
      >
        Tạo mã
      </Button>
    </>
  );

  return (
    <div>
      <PageHeader title="Mã giảm giá" actions={actions} />
      <p className="sub">
        Mỗi đơn dùng tối đa một mã. Lượt dùng trừ khi tạo đơn, trả lại khi đơn bị hủy trước khi giao.
      </p>

      <BatchProgress job={job} onShow={setBatchId} />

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
      />
      <Select
        label="Đợt mã"
        placeholder="Mọi đợt"
        value={batchId}
        onChange={setBatchId}
        options={[...batchOf.values()].map((b) => ({ value: b.id, label: b.name }))}
      />

      <DataTable
        caption="Danh sách mã giảm giá"
        columns={columns(now, batchOf, (c) => {
          void navigate(`/ma-giam-gia/${c.id}`);
        })}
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
                  label: "Tạo mã",
                  onClick: () => {
                    setOpen("create");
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

      {open === "create" && (
        <CreateCouponDialog
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {open === "batch" && (
        <BatchDialog
          onClose={() => {
            setOpen(null);
          }}
          onSubmit={(b) => {
            setOpen(null);
            void job.start(b);
          }}
        />
      )}
    </div>
  );
}
