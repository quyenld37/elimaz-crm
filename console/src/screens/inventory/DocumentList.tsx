// Màn Kho — danh sách phiếu kho (kế hoạch M1 Task 328; bố cục theo mockup docs/mockups/ux-1612 chủ shop chốt 16/12).
// Đầu trang: ô loại phiếu (bấm là tạo phiếu loại đó; chỉ các loại API có, không có "Chuyển kho"). Trạng thái là tab, tab
// Nháp có số phiếu nháp (đọc riêng status=draft, còn trang sau thì "+"). Lọc kho, trạng thái, loại gửi thẳng
// listStockDocuments; máy chủ chỉ trả phiếu của kho người xem được đọc. Loại phiếu có màu và mũi tên theo hướng hàng.
// Số cái, Giá trị (Task 696) do máy chủ gộp từ dòng phiếu; Giá trị chỉ có khi mọi dòng có giá nhập.
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  getMe,
  listStockDocuments,
  listWarehouses,
  type StockDocument,
  type StockDocumentKind,
  type StockDocumentStatus,
} from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { KINDS, KIND_LABEL, STATUSES, STATUS_LABEL, formatTime } from "./documentRules";
import { canAt } from "./stocktakeRules";
import { warehouseSearchHint } from "./WarehouseSelect";
import "./inventory.css";
import {
  DataTable,
  PageHeader,
  Select,
  Stack,
  StatusChip,
  Tabs,
  formatMoney,
  groupDigits,
  statusTone,
  type DataColumn,
  Tip,
} from "../../ui";
import { DOCUMENTS_GUIDE } from "./documentsGuide";

export const DOCS_PATH = "/kho/phieu";
export const NEW_DOC = "moi";
export const PAGE_SIZE = 50;

const isKind = (v: string): v is StockDocumentKind => KINDS.some((k) => k === v);
const isStatus = (v: string): v is StockDocumentStatus => STATUSES.some((s) => s === v);

/** Ô loại phiếu ở đầu trang: dấu hướng hàng, màu và câu "dùng khi nào" (mockup ux-1612). */
export const KIND_MAKE: Readonly<Record<StockDocumentKind, { sign: string; tone: string; when: string }>> = {
  import: { sign: "↓", tone: "in", when: "hàng mới về từ nhà cung cấp" },
  export: { sign: "↑", tone: "out", when: "tặng, dùng nội bộ, mất" },
  damage: { sign: "!", tone: "warn", when: "tách hàng lỗi khỏi hàng bán" },
  damage_export: { sign: "↑", tone: "warn", when: "bỏ hay trả hàng lỗi ra khỏi kho" },
  adjust: { sign: "±", tone: "adj", when: "sửa số sai sau khi ghi sổ" },
};
/** Trần số phiếu nháp đọc để đếm trên tab. */
const DRAFT_LIMIT = 200;

function KindTag({ kind }: { kind: StockDocumentKind }) {
  const m = KIND_MAKE[kind];
  return (
    <span className={`doc-kind doc-kind-${m.tone}`}>
      <span aria-hidden="true">{m.sign}</span> {KIND_LABEL[kind]}
    </span>
  );
}

export function DocumentList() {
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  // Máy chủ kiểm quyền soạn theo kho của phiếu: nút chỉ hiện khi soạn được ở ít nhất một kho đang dùng.
  const canCreate = (warehouses.data ?? []).some(
    (w) => w.status === "active" && canAt(me.data?.grants ?? [], "inventory.documents.create", w.id),
  );
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState<StockDocumentStatus | "">("");
  const [kind, setKind] = useState<StockDocumentKind | "">("");

  // Phiếu đổi khi tồn đổi (ghi sổ): khóa bắt đầu bằng chủ đề số dư để báo hiệu inventory.balance tải lại danh sách.
  const docs = useInfiniteQuery({
    queryKey: queryKey(TOPICS.balance, "documents", { warehouseId, status, kind }),
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        listStockDocuments({
          query: {
            limit: PAGE_SIZE,
            ...(warehouseId !== "" && { warehouseId }),
            ...(status !== "" && { status }),
            ...(kind !== "" && { kind }),
            ...(pageParam !== "" && { cursor: pageParam }),
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });

  // Số phiếu nháp (theo kho, loại đang lọc) cho tab Nháp: nháp ít nên đọc một trang là đủ, còn trang sau thì "+".
  const drafts = useQuery({
    queryKey: queryKey(TOPICS.balance, "documents", "draft-count", { warehouseId, kind }),
    queryFn: () =>
      unwrap(
        listStockDocuments({
          query: {
            limit: DRAFT_LIMIT,
            status: "draft",
            ...(warehouseId !== "" && { warehouseId }),
            ...(kind !== "" && { kind }),
          },
        }),
      ),
  });
  const draftCount = drafts.data?.items.length;

  const list = warehouses.data ?? [];
  const warehouseName = (id: string) => list.find((w) => w.id === id)?.name ?? "—";
  const rows = docs.data?.pages.flatMap((p) => p.items);
  const filtered = status !== "" || kind !== "" || warehouseId !== "";

  const columns: readonly DataColumn<StockDocument>[] = [
    {
      key: "code",
      header: "Phiếu",
      phone: "title",
      cell: (d) => (
        <Link className="bold cell-a" to={`${DOCS_PATH}/${encodeURIComponent(d.id)}`}>
          {d.code}
        </Link>
      ),
    },
    { key: "kind", header: "Loại", phone: "meta", cell: (d) => <KindTag kind={d.kind} /> },
    { key: "warehouse", header: "Kho", phone: "meta", truncate: true, cell: (d) => warehouseName(d.warehouseId) },
    {
      key: "supplier",
      header: "Nhà cung cấp",
      phone: "hide",
      truncate: true,
      cell: (d) => (d.supplierName === "" ? <span className="muted">—</span> : d.supplierName),
    },
    { key: "units", header: "Số cái", kind: "number", cell: (d) => units(d.totalUnits) },
    {
      key: "value",
      header: "Giá trị",
      kind: "money",
      phone: "hide",
      cell: (d) => (d.totalValue === undefined ? <span className="muted">—</span> : formatMoney(d.totalValue)),
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (d) => <StatusChip tone={statusTone("stockDocument", d.status)}>{STATUS_LABEL[d.status]}</StatusChip>,
    },
    {
      key: "created",
      header: "Tạo",
      kind: "date",
      phone: "value",
      cell: (d) => (
        <span className="small">
          <span className="num">{formatTime(d.createdAt)}</span>
          {d.createdBy !== undefined && (
            <span className="muted doc-who">
              {" · "}
              <Tip text={d.createdBy.name}>
                <span className="doc-by">{d.createdBy.name}</span>
              </Tip>
            </span>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="doc-list">
      <Stack gap="lg">
        <PageHeader guide={DOCUMENTS_GUIDE} title="Phiếu kho" meta="Mọi lần hàng vào, ra kho và tách hàng lỗi" />
        {canCreate && (
          <div className="doc-makes" role="group" aria-label="Tạo phiếu">
            {KINDS.map((k) => (
              <Link key={k} className="doc-make" to={`${DOCS_PATH}/${NEW_DOC}?kind=${k}`}>
                <span className={`doc-make-i doc-kind-${KIND_MAKE[k].tone}`} aria-hidden="true">
                  {KIND_MAKE[k].sign}
                </span>
                <span className="doc-make-l">{`+ ${KIND_LABEL[k]}`}</span>
                <span className="xs muted">{KIND_MAKE[k].when}</span>
              </Link>
            ))}
          </div>
        )}

        <Stack gap="md">
          <Tabs
            label="Trạng thái phiếu"
            tabs={[
              { key: "", label: "Tất cả" },
              ...STATUSES.map((st) => ({
                key: st,
                label: STATUS_LABEL[st],
                ...(st === "draft" && draftCount !== undefined && draftCount > 0 ? { count: draftCount } : {}),
              })),
            ]}
            value={status}
            onChange={(v) => {
              setStatus(isStatus(v) ? v : "");
            }}
          />
          <div className="inv-filters inv-nolbl">
            <Select
              label="Kho"
              placeholder={warehouseSearchHint(list.length + 1)}
              value={warehouseId}
              options={[
                { value: "", label: "Kho · Mọi kho" },
                ...list.map((w) => ({ value: w.id, label: `Kho · ${w.name}` })),
              ]}
              onChange={setWarehouseId}
            />
            <Select
              label="Loại phiếu"
              value={kind}
              options={[
                { value: "", label: "Loại · Mọi loại" },
                ...KINDS.map((k) => ({ value: k, label: `Loại · ${KIND_LABEL[k]}` })),
              ]}
              onChange={(v) => {
                setKind(isKind(v) ? v : "");
              }}
            />
          </div>

          <DataTable
            caption="Phiếu kho"
            columns={columns}
            rows={rows}
            rowKey={(d) => d.id}
            rowClass={rowClass}
            loading={docs.isPending}
            loadingLabel="Đang tải phiếu kho"
            refreshing={docs.isFetching && !docs.isFetchingNextPage && rows !== undefined}
            error={docs.isError ? docs.error : undefined}
            onRetry={() => void docs.refetch()}
            empty={{
              title: "Chưa có phiếu kho nào",
              text: "Phiếu nhập làm tồn kho tăng khi ghi sổ.",
              action: canCreate ? { label: "+ Nhập hàng", to: `${DOCS_PATH}/${NEW_DOC}?kind=import` } : undefined,
            }}
            filtered={filtered}
            filteredText="Đổi hoặc bỏ bớt bộ lọc để xem thêm."
            onClearFilters={() => {
              setWarehouseId("");
              setStatus("");
              setKind("");
            }}
            more={
              rows === undefined
                ? undefined
                : {
                    shown: rows.length,
                    hasMore: docs.hasNextPage,
                    noun: "phiếu mới nhất",
                    step: PAGE_SIZE,
                    onMore: () => void docs.fetchNextPage(),
                    loading: docs.isFetchingNextPage,
                  }
            }
          />
        </Stack>
      </Stack>
    </div>
  );
}

/** Tổng số cái của phiếu (Task 696): cộng có dấu, âm dùng dấu trừ thật U+2212 như chênh kiểm kho. */
const units = (n: number | undefined) =>
  n === undefined ? <span className="muted">—</span> : n < 0 ? `−${groupDigits(-n)}` : groupDigits(n);

const rowClass = (d: StockDocument) => (d.status === "cancelled" ? "is-muted" : undefined);
