// Màn Kho — tồn kho (kế hoạch M1 Task 51; chuyển sang src/ui ở Task 572, mockup ux-2911 mục 6, HV18, đối chiếu Nhanh 8).
// Mặc định gom theo mẫu (bấm ▸ mở các mã size-màu), "Theo mã" quay về mỗi dòng một mã để quét barcode. Cột: Tồn, Tồn trong
// kho (= Tồn − Đang giao), Lỗi, Tạm giữ, Đang giao, Có thể bán. Lọc "Thiếu so với phần giữ" (Q8) gửi onlyShort=true. Ô
// chọn kho chỉ có kho người xem được đọc (máy chủ lọc theo phạm vi; API vẫn kiểm từng yêu cầu).
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { getMe, listBalances, listWarehouses, type Balance, type Warehouse } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button, DataTable, PageHeader, SearchField, Segmented, Select, StatusChip, type DataColumn } from "../../ui";
import { groupByProduct, inShelf, type ProductGroup } from "./stockRules";
import { canAt } from "./stocktakeRules";
import "./inventory.css";

export const PAGE_SIZE = 50;
/** Chờ người gõ dừng rồi mới tìm (ms). */
export const SEARCH_DELAY_MS = 300;

export const TEXT_SHORT_TOGGLE = "Thiếu so với phần giữ";
export const TEXT_NO_SHORT = "Không có mã hàng nào thiếu so với phần giữ";
export const TEXT_NO_MATCH = "Không có mã hàng nào khớp";
export const TEXT_NO_WAREHOUSE = "Bạn chưa được xem kho nào";

/** "−2" với dấu trừ thật (U+2212) như mockup. */
export function signed(n: number): string {
  return n < 0 ? `−${String(-n)}` : String(n);
}

/** Ngừng bán khi mẫu hoặc biến thể ngừng bán. */
export function discontinued(b: Balance): boolean {
  return b.productStatus === "discontinued" || b.variantStatus === "discontinued";
}

/** Giá trị trễ ms sau lần đổi cuối (chờ người gõ dừng). */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => {
      setV(value);
    }, ms);
    return () => {
      clearTimeout(t);
    };
  }, [value, ms]);
  return v;
}

/** Phiếu mới (Task 328); "?kind=import" chọn sẵn phiếu nhập. */
const NEW_DOC_PATH = "/kho/phieu/moi";
const PERM_CREATE_DOC = "inventory.documents.create";

/** Một dòng của bảng: mẫu (gom) hoặc một mã size-màu. */
type Row = { kind: "group"; g: ProductGroup } | { kind: "variant"; b: Balance; indent: boolean };

const rowKey = (r: Row) => (r.kind === "group" ? `g:${r.g.code}` : `v:${r.b.variantId}`);

export function Balances() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const grants = me.data?.grants ?? [];
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  // Máy chủ kiểm quyền soạn theo kho: nút đầu trang khi soạn được ở ít nhất một kho đang dùng.
  const canCreateDoc = (warehouses.data ?? []).some(
    (w) => w.status === "active" && canAt(grants, PERM_CREATE_DOC, w.id),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const [onlyShort, setOnlyShort] = useState(false);
  const [view, setView] = useState<"model" | "code">("model");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const list = warehouses.data ?? [];
  const wh: Warehouse | undefined = list.find((w) => w.id === picked) ?? list[0];

  const balances = useInfiniteQuery({
    queryKey: queryKey(TOPICS.balance, "list", { warehouseId: wh?.id, q: term, onlyShort }),
    enabled: wh !== undefined,
    // "" là trang đầu (không gửi cursor).
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        listBalances({
          query: {
            warehouseId: wh?.id ?? "",
            limit: PAGE_SIZE,
            ...(term !== "" && { q: term }),
            ...(onlyShort && { onlyShort: true }),
            ...(pageParam !== "" && { cursor: pageParam }),
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });

  const loaded = balances.data?.pages.flatMap((p) => p.items);
  const rows = useMemo<Row[] | undefined>(() => {
    if (loaded === undefined) return undefined;
    if (view === "code") return loaded.map((b) => ({ kind: "variant", b, indent: false }));
    return groupByProduct(loaded).flatMap<Row>((g) => [
      { kind: "group", g },
      ...(open.has(g.code) ? g.variants.map((b): Row => ({ kind: "variant", b, indent: true })) : []),
    ]);
  }, [loaded, view, open]);
  const name = wh?.name ?? "";
  const toggle = (code: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(code)) next.add(code);
      return next;
    });
  };

  const columns: DataColumn<Row>[] = [
    {
      key: "item",
      header: view === "model" ? "Mẫu" : "Mã hàng",
      cell: (r) =>
        r.kind === "group" ? (
          <GroupCell g={r.g} open={open.has(r.g.code)} onToggle={toggle} />
        ) : (
          <VariantCell b={r.b} indent={r.indent} />
        ),
    },
    ...(["onHand", "inShelf", "damaged", "held", "inTransit"] as const).map<DataColumn<Row>>((k) => ({
      key: k,
      header: COLUMN_TITLE[k],
      align: "right",
      cell: (r) => <span className="num">{r.kind === "group" ? r.g[k] : variantNumber(r.b, k)}</span>,
    })),
    {
      key: "available",
      header: "Có thể bán",
      align: "right",
      cell: (r) => <AvailableCell n={r.kind === "group" ? r.g.available : r.b.available} strong={r.kind === "group"} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Tồn kho"
        actions={
          canCreateDoc ? (
            <Button variant="primary" to={NEW_DOC_PATH}>
              Tạo phiếu kho
            </Button>
          ) : undefined
        }
      />
      <p className="muted">
        Có thể bán = Tồn − Lỗi − Tạm giữ − Đang giao · Tồn trong kho = Tồn − Đang giao · số tự cập nhật khi có phiếu,
        đơn, kiểm kho
      </p>

      {warehouses.isPending && <p className="muted">Đang tải…</p>}
      {warehouses.isError && (
        <div className="box box-err" role="alert">
          {errorMessage(warehouses.error)}
        </div>
      )}
      {warehouses.isSuccess && wh === undefined && (
        <div className="empty">
          <h2>{TEXT_NO_WAREHOUSE}</h2>
          <p className="muted">Nhờ Chủ shop gán vai trò có quyền xem kho.</p>
        </div>
      )}

      {wh !== undefined && (
        <>
          <div className="stk-bar">
            <Select
              label="Kho"
              value={wh.id}
              options={list.map((w) => ({
                value: w.id,
                label: w.status === "closed" ? `${w.name} (đã đóng)` : w.name,
              }))}
              onChange={setPicked}
            />
            <SearchField
              label="Tìm mã hàng"
              placeholder="Tìm theo SKU, barcode, mã mẫu, tên"
              onSearch={(q) => {
                setTerm(q.trim().slice(0, 100));
              }}
            />
            <Segmented
              label="Cách xem"
              value={view}
              onChange={(v) => {
                setView(v === "code" ? "code" : "model");
              }}
              options={[
                { value: "model", label: "Theo mẫu" },
                { value: "code", label: "Theo mã" },
              ]}
            />
            <Button
              variant={onlyShort ? "primary" : "secondary"}
              aria-pressed={onlyShort}
              onClick={() => {
                setOnlyShort(!onlyShort);
              }}
            >
              {onlyShort ? `${TEXT_SHORT_TOGGLE} ×` : TEXT_SHORT_TOGGLE}
            </Button>
          </div>
          {onlyShort && (rows?.length ?? 0) > 0 && (
            <div className="box box-soft" style={{ marginBottom: 16 }}>
              <b>Các mã dưới đang thiếu so với hàng đã giữ cho đơn.</b> Các đơn đã giữ vẫn giữ nguyên. Cần nhập thêm
              hàng, hoặc báo khách đổi mẫu và hủy phần giữ ở đơn.
            </div>
          )}
          {view === "model" && balances.hasNextPage && (
            <p className="xs muted">Số cộng theo mẫu chỉ tính các mã đã tải; bấm "Tải thêm" để đủ mã của mẫu.</p>
          )}
          <DataTable
            caption="Tồn kho"
            columns={columns}
            rows={rows}
            rowKey={rowKey}
            loading={balances.isPending}
            refreshing={balances.isFetching && !balances.isFetchingNextPage && rows !== undefined}
            error={balances.isError ? balances.error : undefined}
            onRetry={() => void balances.refetch()}
            empty={emptyOf({
              name,
              onlyShort,
              searching: term !== "",
              canCreate: canAt(grants, PERM_CREATE_DOC, wh.id),
              clearShort: () => {
                setOnlyShort(false);
              },
            })}
            more={
              loaded === undefined
                ? undefined
                : {
                    shown: loaded.length,
                    hasMore: balances.hasNextPage,
                    noun: `mã hàng ở ${name}`,
                    step: PAGE_SIZE,
                    onMore: () => void balances.fetchNextPage(),
                    loading: balances.isFetchingNextPage,
                  }
            }
          />
        </>
      )}
    </>
  );
}

const COLUMN_TITLE = {
  onHand: "Tồn",
  inShelf: "Tồn trong kho",
  damaged: "Lỗi",
  held: "Tạm giữ",
  inTransit: "Đang giao",
} as const;

function variantNumber(b: Balance, k: keyof typeof COLUMN_TITLE): number {
  return k === "inShelf" ? inShelf(b) : b[k];
}

function emptyOf(p: {
  name: string;
  onlyShort: boolean;
  searching: boolean;
  canCreate: boolean;
  clearShort: () => void;
}) {
  if (p.onlyShort) return { title: TEXT_NO_SHORT, action: { label: "Tắt lọc", onClick: p.clearShort } };
  if (p.searching) return { title: TEXT_NO_MATCH };
  return {
    title: `${p.name} chưa có hàng`,
    text: "Tồn kho tăng khi ghi sổ phiếu nhập.",
    action: p.canCreate ? { label: "Tạo phiếu nhập", to: `${NEW_DOC_PATH}?kind=import` } : undefined,
  };
}

function GroupCell({ g, open, onToggle }: { g: ProductGroup; open: boolean; onToggle: (code: string) => void }) {
  return (
    <span className="v-cell">
      <button
        type="button"
        className="ui-btn ui-btn-text ui-btn-sm"
        aria-expanded={open}
        aria-label={`${open ? "Thu gọn" : "Mở"} ${g.code}`}
        onClick={() => {
          onToggle(g.code);
        }}
      >
        {open ? "▾" : "▸"}
      </button>{" "}
      <b>{g.name}</b>
      <span className="sku">
        {g.code} · {g.variants.length} mã{g.shortCount > 0 ? ` · ${String(g.shortCount)} mã thiếu` : ""}
      </span>
      {g.discontinuedAll && <StatusChip tone="off">Ngừng bán</StatusChip>}
    </span>
  );
}

function VariantCell({ b, indent }: { b: Balance; indent: boolean }) {
  const off = discontinued(b);
  return (
    <span className="v-cell" style={indent ? { paddingLeft: 28 } : undefined}>
      <span className="sku">
        {b.sku} · {b.barcode}
      </span>
      <span>
        {indent ? `${b.color} · ${b.size}` : `${b.productName} · ${b.color} · ${b.size}`}
        {off && (
          <>
            {" "}
            <StatusChip tone="off">Ngừng bán</StatusChip>
          </>
        )}
      </span>
    </span>
  );
}

function AvailableCell({ n, strong }: { n: number; strong: boolean }) {
  if (n < 0) {
    return (
      <span className="err-text">
        <b className="num">{signed(n)}</b>
        <br />
        <span className="xs">{`Thiếu ${String(-n)} so với phần giữ`}</span>
      </span>
    );
  }
  if (n === 0) {
    return (
      <span>
        <b className="num">0</b> <span className="xs muted">Hết hàng</span>
      </span>
    );
  }
  return strong ? <b className="num">{n}</b> : <span className="num">{n}</span>;
}
