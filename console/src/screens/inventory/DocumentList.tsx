// Phiếu kho /kho/phieu (Task 729 làm lại trên khung; chức năng từ màn cũ 41cddb47: M1 Task 328, ux-1612, Task 696).
// - Danh sách + khung phải (?mo=<id> mở phiếu, ?mo=moi&kind=… phiếu mới) như màn Đơn; /kho/phieu/:id cũ chuyển về đây.
// - Trạng thái là tab, tab Nháp có số phiếu nháp (đọc riêng status=draft, tối đa 200, còn trang sau thì "+"). Lọc kho,
//   loại gửi thẳng listStockDocuments; máy chủ chỉ trả phiếu của kho người xem được đọc.
// - Nút "Tạo phiếu" mở menu các loại (chỉ loại API có), mỗi loại một câu "dùng khi nào"; hiện khi soạn được ở ít nhất
//   một kho đang dùng.
// - Số cái, Giá trị do máy chủ gộp từ dòng phiếu; Giá trị chỉ có khi mọi dòng có giá nhập.
// Khác màn cũ: ô loại phiếu ở đầu trang thành menu của nút Tạo phiếu; "Tải thêm" thành phân trang con trỏ.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { Navigate, useParams, useSearchParams } from "react-router";
import { listStockDocuments, type StockDocument, type StockDocumentKind, type StockDocumentStatus } from "../../api";
import { ApiError, listState, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Code,
  DataTable,
  FilterBar,
  ListDetail,
  Money,
  NEW_ID,
  OneLine,
  PageHeader,
  StatusBadge,
  formatDateTime,
  useCursorPages,
  useOpenParam,
  type Column,
} from "../../shared/khung";
import { DocumentPanel, NewDocument } from "./DocumentPanel";
import { KINDS, KIND_LABEL, STATUSES, STATUS_HUE, STATUS_LABEL, formatUnits } from "./documentRules";
import { useInventoryPerms, useWarehouses } from "./inventoryData";

export const DOCS_PATH = "/kho/phieu";
/** Trần số phiếu nháp đọc để đếm trên tab. */
const DRAFT_LIMIT = 200;
const ALL = "tat-ca";

/** Dấu hướng hàng và câu "dùng khi nào" của từng loại phiếu (mockup ux-1612). */
export const KIND_MAKE: Readonly<Record<StockDocumentKind, { sign: string; when: string }>> = {
  import: { sign: "↓", when: "hàng mới về từ nhà cung cấp" },
  export: { sign: "↑", when: "tặng, dùng nội bộ, mất" },
  damage: { sign: "!", when: "tách hàng lỗi khỏi hàng bán" },
  damage_export: { sign: "↑", when: "bỏ hay trả hàng lỗi ra khỏi kho" },
  adjust: { sign: "±", when: "sửa số sai sau khi ghi sổ" },
};

const isKind = (v: string): v is StockDocumentKind => KINDS.some((k) => k === v);
const isStatus = (v: string): v is StockDocumentStatus => STATUSES.some((s) => s === v);
const kindText = (k: StockDocumentKind) => `${KIND_MAKE[k].sign} ${KIND_LABEL[k]}`;

export function DocumentList() {
  const perms = useInventoryPerms();
  const warehouses = useWarehouses();
  const [openId, setOpen] = useOpenParam();
  const [params, setParams] = useSearchParams();
  const [warehouseId, setWarehouseId] = useState("");
  const [status, setStatus] = useState<StockDocumentStatus | "">("");
  const [kind, setKind] = useState<StockDocumentKind | "">("");
  const [dirty, setDirty] = useState(false);
  const pages = useCursorPages("kho-phieu");
  const list = warehouses.data ?? [];
  const canCreate = list.some((w) => w.status === "active" && perms.canAt("inventory.documents.create", w.id));
  const whName = (id: string) => list.find((w) => w.id === id)?.name ?? "—";

  const query = {
    limit: pages.size,
    ...(warehouseId === "" ? {} : { warehouseId }),
    ...(status === "" ? {} : { status }),
    ...(kind === "" ? {} : { kind }),
    ...pages.cursorQuery,
  };
  // Phiếu đổi khi tồn đổi (ghi sổ): khóa bắt đầu bằng chủ đề số dư để báo hiệu inventory.balance tải lại danh sách.
  const docs = useQuery({
    queryKey: queryKey(TOPICS.balance, "documents", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listStockDocuments({ query })),
  });
  const drafts = useQuery({
    queryKey: queryKey(TOPICS.balance, "documents", "draft-count", { warehouseId, kind }),
    queryFn: () =>
      unwrap(
        listStockDocuments({
          query: {
            limit: DRAFT_LIMIT,
            status: "draft",
            ...(warehouseId === "" ? {} : { warehouseId }),
            ...(kind === "" ? {} : { kind }),
          },
        }),
      ),
  });
  const draftCount =
    drafts.data === undefined
      ? undefined
      : `${String(drafts.data.items.length)}${drafts.data.nextCursor === undefined ? "" : "+"}`;
  const rows = docs.data?.items ?? [];
  const filtered = warehouseId !== "" || kind !== "";
  const err = docs.error;

  const openNew = (k: StockDocumentKind) => {
    setDirty(false);
    const q = new URLSearchParams(params);
    q.set("mo", NEW_ID);
    q.set("kind", k);
    setParams(q, { state: { khungMoDong: true } });
  };
  const clearFilters = () => {
    setWarehouseId("");
    setKind("");
    setStatus("");
    pages.reset();
  };

  const columns: Column<StockDocument>[] = [
    {
      key: "code",
      header: "Phiếu",
      width: "w-36",
      pin: "left",
      cell: (d) => <Code className="font-medium">{d.code}</Code>,
    },
    { key: "kind", header: "Loại", width: "w-40", cell: (d) => <OneLine text={kindText(d.kind)} /> },
    { key: "warehouse", header: "Kho", cell: (d) => <OneLine text={whName(d.warehouseId)} /> },
    {
      key: "supplier",
      header: "Nhà cung cấp",
      hideBelow: "xl",
      cell: (d) =>
        d.supplierName === "" ? <span className="text-muted-foreground">—</span> : <OneLine text={d.supplierName} />,
    },
    {
      key: "units",
      header: "Số cái",
      width: "w-24",
      align: "right",
      className: "tabular-nums",
      cell: (d) => (d.totalUnits === undefined ? "—" : formatUnits(d.totalUnits)),
    },
    {
      key: "value",
      header: "Giá trị",
      width: "w-36",
      align: "right",
      hideBelow: "xl",
      cell: (d) =>
        d.totalValue === undefined ? <span className="text-muted-foreground">—</span> : <Money value={d.totalValue} />,
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "w-32",
      cell: (d) => <StatusBadge hue={STATUS_HUE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>,
    },
    {
      key: "created",
      header: "Tạo",
      width: "w-44",
      cell: (d) => (
        <span className="flex min-w-0 flex-col text-xs">
          <span className="tabular-nums">{formatDateTime(d.createdAt)}</span>
          {d.createdBy !== undefined && <OneLine text={d.createdBy.name} className="text-muted-foreground" />}
        </span>
      ),
    },
  ];

  const makeMenu = canCreate && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button>
          <Plus />
          Tạo phiếu
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {KINDS.map((k) => (
          <DropdownMenuItem
            key={k}
            className="flex-col items-start gap-0.5"
            onSelect={() => {
              openNew(k);
            }}
          >
            <span className="font-medium">{kindText(k)}</span>
            <span className="text-xs text-muted-foreground">{KIND_MAKE[k].when}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const tabs = (
    <Tabs
      value={status === "" ? ALL : status}
      onValueChange={(v) => {
        setStatus(isStatus(v) ? v : "");
        pages.reset();
      }}
    >
      <TabsList aria-label="Trạng thái phiếu" className="max-w-full justify-start">
        <TabsTrigger value={ALL} className="flex-none px-2.5">
          Tất cả
        </TabsTrigger>
        {STATUSES.map((st) => (
          <TabsTrigger key={st} value={st} className="flex-none gap-1.5 px-2.5">
            {STATUS_LABEL[st]}
            {st === "draft" && draftCount !== undefined && draftCount !== "0" && " "}
            {st === "draft" && draftCount !== undefined && draftCount !== "0" && (
              <span className="text-xs text-muted-foreground tabular-nums">{draftCount}</span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );

  return (
    <ListDetail
      rows={rows}
      rowId={(d) => d.id}
      openId={openId}
      onOpen={(id) => {
        setDirty(false);
        setOpen(id);
      }}
      noun="Phiếu"
      dirty={dirty}
      expandable
      wide={
        <>
          <PageHeader title="Phiếu kho" aside="Mọi lần hàng vào, ra kho và tách hàng lỗi" actions={makeMenu} />
          {tabs}
          <FilterBar>
            <Select
              value={warehouseId === "" ? ALL : warehouseId}
              onValueChange={(v) => {
                setWarehouseId(v === ALL ? "" : v);
                pages.reset();
              }}
            >
              <SelectTrigger className="w-52 max-w-full" aria-label="Kho">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Kho · Mọi kho</SelectItem>
                {list.map((w) => (
                  <SelectItem key={w.id} value={w.id}>{`Kho · ${w.name}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={kind === "" ? ALL : kind}
              onValueChange={(v) => {
                setKind(isKind(v) ? v : "");
                pages.reset();
              }}
            >
              <SelectTrigger className="w-52 max-w-full" aria-label="Loại phiếu">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Loại · Mọi loại</SelectItem>
                {KINDS.map((k) => (
                  <SelectItem key={k} value={k}>{`Loại · ${KIND_LABEL[k]}`}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterBar>
          <DataTable
            columns={columns}
            rows={rows}
            rowId={(d) => d.id}
            noun="phiếu"
            state={listState(docs)}
            onRetry={() => void docs.refetch()}
            requestId={err instanceof ApiError ? err.requestId : undefined}
            empty={
              filtered || status !== ""
                ? {
                    title: "Không có phiếu nào khớp bộ lọc",
                    action: (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        Bỏ mọi bộ lọc
                      </Button>
                    ),
                  }
                : {
                    title: "Chưa có phiếu kho nào",
                    text: "Phiếu nhập làm tồn kho tăng khi ghi sổ.",
                    ...(canCreate
                      ? {
                          action: (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                openNew("import");
                              }}
                            >
                              Nhập hàng
                            </Button>
                          ),
                        }
                      : {}),
                  }
            }
            card={(d) => (
              <div className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3 text-sm">
                <div className="flex min-w-0 items-center gap-2">
                  <Code className="font-medium">{d.code}</Code>
                  <span className="ml-auto">
                    <StatusBadge hue={STATUS_HUE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>
                  </span>
                </div>
                <OneLine
                  text={`${kindText(d.kind)} · ${whName(d.warehouseId)}${d.supplierName === "" ? "" : ` · ${d.supplierName}`}`}
                  className="text-xs text-muted-foreground"
                />
                <span className="flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span>{formatDateTime(d.createdAt)}</span>
                  <span>{d.totalUnits === undefined ? "" : `${formatUnits(d.totalUnits)} cái`}</span>
                </span>
              </div>
            )}
            pager={pages.pager(docs, rows.length)}
          />
        </>
      }
      compactHead={
        <div className="flex shrink-0 flex-col gap-2 border-b p-3">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold max-md:sr-only">Phiếu kho</h1>
            <span className="ml-auto">{makeMenu}</span>
          </div>
          {tabs}
        </div>
      }
      compactRow={(d) => (
        <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5 text-sm">
          <div className="flex min-w-0 items-center gap-2">
            <Code className="font-medium">{d.code}</Code>
            <span className="ml-auto">
              <StatusBadge hue={STATUS_HUE[d.status]}>{STATUS_LABEL[d.status]}</StatusBadge>
            </span>
          </div>
          <OneLine text={`${kindText(d.kind)} · ${whName(d.warehouseId)}`} className="text-xs text-muted-foreground" />
        </div>
      )}
      detail={(id) => <DocumentPanel key={id} id={id} onDirty={setDirty} />}
      {...(canCreate
        ? {
            create: (
              <NewDocument
                onSaved={(id) => {
                  setDirty(false);
                  setOpen(id);
                }}
              />
            ),
          }
        : {})}
    />
  );
}

/** /kho/phieu/:id cũ (liên kết từ màn khác) → danh sách mở phiếu ở khung phải; /kho/phieu/moi?kind= giữ loại. */
export function DocumentRedirect() {
  const { id = "" } = useParams();
  const [sp] = useSearchParams();
  const q = new URLSearchParams({ mo: id });
  const k = sp.get("kind");
  if (id === NEW_ID && k !== null) q.set("kind", k);
  return <Navigate replace to={`${DOCS_PATH}?${q.toString()}`} />;
}
