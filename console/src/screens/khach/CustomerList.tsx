// Danh sách khách /khach (kế hoạch M2 Task M2-29; mockup docs/mockups/m2/khach-danh-sach.html trạng thái A–C; HV26; rà UI
// 29/11 HV19, Task 573). Mỗi dòng là một khách gốc (các hồ sơ đã gộp là một dòng). Thẻ nhóm khách có số: Tất cả, bốn
// nhóm của Nhanh (Phổ thông, Mua thường xuyên, Mua nhiều, Lâu không mua), Tiềm năng, Hay hoàn (nhãn quy tắc) và Đã xóa
// (xóa mềm 30 ngày, Task 570). Tìm cùng luật như ô tìm khách ở Lên đơn (customerQuery: mã KH, SĐT đủ hay 4 số cuối trở
// lên, tên không dấu); đang tìm thì tìm trong mọi khách (máy chủ không cho nhóm đi cùng chuỗi tìm). Tải thêm theo con trỏ.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listCustomers, type CustomerListItem, type CustomerPage } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  Button,
  DataTable,
  FilterBar,
  Notice,
  PageHeader,
  Select,
  StatusChip,
  Tabs,
  type DataColumn,
  type TabItem,
} from "../../ui";
import { customerQuery, displayPhone, shortDate } from "../len-don/orderRules";
import { formatMoney } from "../products/productRules";
import { CreateCustomerDialog } from "./CreateCustomerDialog";
import { CUSTOMER_TOPIC, useCustomerCounts, usePerms, useTags } from "./customerData";
import {
  RETURNS_TAG,
  RETURN_WARN_BP,
  SEGMENT_TABS,
  isSegmentKey,
  markTail,
  receiveReturnText,
  segmentChips,
  segmentHint,
  type CustomerView,
} from "./customerRules";
import { DeletedCustomers } from "./DeletedCustomers";
import { ExportCustomersButton } from "./ExportCustomersButton";
import { ImportDialog } from "./ImportDialog";
import { SegmentSettingsDialog } from "./SegmentSettingsDialog";
import { TagsDialog } from "./TagRuleEditor";
import "../don/don.css";
import "./khach.css";

const PAGE = 50;

const MATCH_TEXT: Readonly<Record<NonNullable<CustomerListItem["matchedBy"]>, string>> = {
  code: "Mã khách",
  phone: "SĐT",
  phone_tail: "Đuôi SĐT",
  name: "Tên",
};

const digits = (s: string) => s.replace(/\D/g, "");

/** SĐT hiện trên dòng: số khớp lần tìm (nếu có) với đuôi đã khớp được đánh dấu; không thì số đầu tiên. */
function Phone({ c, q }: { c: CustomerListItem; q: string }) {
  const byPhone = c.matchedBy === "phone" || c.matchedBy === "phone_tail";
  const want = digits(q);
  const phone = (byPhone ? c.phones.find((p) => digits(p).endsWith(want)) : undefined) ?? c.phones[0];
  if (phone === undefined) return <span className="muted">Chưa có</span>;
  const shown = displayPhone(phone);
  if (!byPhone) return <>{shown}</>;
  const [head, tail] = markTail(shown, c.matchedBy === "phone" ? digits(shown).length : want.length);
  return (
    <>
      {head}
      <mark>{tail}</mark>
    </>
  );
}

type Open = "tags" | "import" | "create" | "segments" | null;

export function CustomerList() {
  const perms = usePerms();
  const tags = useTags();
  const counts = useCustomerCounts();
  const [q, setQ] = useState("");
  const [typedText, setTypedText] = useState("");
  const [tagId, setTagId] = useState("");
  const [view, setView] = useState<CustomerView>("all");
  const [open, setOpen] = useState<Open>(null);

  const typed = customerQuery(typedText);
  const returnsTag = (tags.data?.items ?? []).find((t) => t.name === RETURNS_TAG);
  const searching = q !== "";
  // Thẻ "Hay hoàn" lọc theo nhãn cùng tên; bộ lọc nhãn riêng chỉ dùng ở các thẻ khác.
  const effectiveTag = view === "returns" ? (returnsTag?.id ?? "") : tagId;
  const segment = !searching && isSegmentKey(view) ? view : undefined;

  const query = {
    ...(q === "" ? {} : { q }),
    ...(effectiveTag === "" ? {} : { tagId: effectiveTag }),
    ...(segment === undefined ? {} : { segment }),
    limit: PAGE,
  };
  const list = useInfiniteQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "list", query),
    initialPageParam: "",
    getNextPageParam: (last: CustomerPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listCustomers({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
    enabled: view !== "deleted",
  });
  const rows = list.isSuccess ? list.data.pages.flatMap((p) => p.items) : undefined;
  const canImport = perms.can("customer.import") && perms.can("files.upload");
  const canCreate = perms.can("customer.write");
  const canSegments = perms.can("order.settings.manage");

  const c = counts.data;
  const returnsCount = c?.tags.find((t) => t.tagId === returnsTag?.id)?.count;
  const tabs: TabItem[] = [
    { key: "all", label: "Tất cả", count: c?.total },
    ...SEGMENT_TABS.map((s) => ({
      key: s.key,
      label: s.label,
      count: c === undefined ? undefined : segmentCount(c, s.key),
      disabled: searching,
    })),
    ...(returnsTag === undefined ? [] : [{ key: "returns", label: RETURNS_TAG, count: returnsCount }]),
    { key: "deleted", label: "Đã xóa" },
  ];
  const shownView: CustomerView = searching && isSegmentKey(view) ? "all" : view;
  const hint = segmentHint(shownView, c?.thresholds);
  const filtered = searching || effectiveTag !== "" || segment !== undefined;

  const now = new Date();
  const columns: DataColumn<CustomerListItem>[] = [
    {
      key: "name",
      header: "Khách",
      cell: (r) => (
        <div className="c-cus">
          <Link className="cell-a bold clamp2" to={`/khach/${r.id}`}>
            {r.fullName}
          </Link>
          <span className="small muted num">{r.code}</span>
        </div>
      ),
    },
    { key: "phone", header: "SĐT", cell: (r) => <Phone c={r} q={q} /> },
    ...(searching
      ? [
          {
            key: "match",
            header: "Khớp theo",
            cell: (r: CustomerListItem) => (r.matchedBy === undefined ? "—" : MATCH_TEXT[r.matchedBy]),
          },
        ]
      : []),
    {
      key: "tags",
      header: "Nhãn",
      cell: (r) => {
        const chips = segmentChips(r.stats, c?.thresholds, now);
        return chips.length === 0 ? (
          <span className="muted">—</span>
        ) : (
          <span className="k-chips">
            {chips.map((x) => (
              <StatusChip key={x.label} tone={x.tone}>
                {x.label}
              </StatusChip>
            ))}
          </span>
        );
      },
    },
    { key: "orders", header: "Đơn", align: "right", cell: (r) => r.stats.orderCount },
    {
      key: "receive",
      header: "Nhận / hoàn",
      cell: (r) => (
        <span className={r.stats.returnRateBp >= RETURN_WARN_BP ? "k-return-hi" : undefined}>
          {receiveReturnText(r.stats)}
        </span>
      ),
    },
    { key: "spent", header: "Đã chi", align: "right", cell: (r) => formatMoney(r.stats.totalSpent) },
    {
      key: "last",
      header: "Mua gần nhất",
      cell: (r) => (r.stats.lastOrderAt === undefined ? "—" : shortDate(r.stats.lastOrderAt)),
    },
  ];

  const actions = (
    <>
      {canImport && (
        <Button
          onClick={() => {
            setOpen("import");
          }}
        >
          Nhập Excel
        </Button>
      )}
      <ExportCustomersButton />
      {canCreate && (
        <Button
          variant="primary"
          onClick={() => {
            setOpen("create");
          }}
        >
          Thêm khách
        </Button>
      )}
    </>
  );
  const rowsEmptyTitle =
    searching || effectiveTag !== "" || segment !== undefined ? "Không có khách nào khớp" : "Chưa có khách nào";

  return (
    <div>
      <PageHeader
        title="Khách hàng"
        actions={
          <>
            {perms.can("customer.tags.manage") && (
              <Button
                onClick={() => {
                  setOpen("tags");
                }}
              >
                Nhãn
              </Button>
            )}
            {canSegments && (
              <Button
                onClick={() => {
                  setOpen("segments");
                }}
              >
                Ngưỡng nhóm
              </Button>
            )}
            {actions}
          </>
        }
      />
      <p className="sub">Mỗi dòng là một khách (các hồ sơ đã gộp tính là một)</p>

      <Tabs
        label="Nhóm khách"
        tabs={tabs}
        value={shownView}
        onChange={(k) => {
          setView(k === "all" || k === "returns" || k === "deleted" || isSegmentKey(k) ? k : "all");
          setTagId("");
          // Thẻ Đã xóa gỡ ô tìm khỏi màn: bỏ luôn chữ đã gõ, không để danh sách lọc ngầm khi quay lại.
          if (k === "deleted") {
            setQ("");
            setTypedText("");
          }
        }}
      />
      {counts.isError && (
        <Notice tone="warn">
          Chưa tải được số khách theo nhóm; danh sách vẫn dùng được. Tải lại trang để thử lại.
        </Notice>
      )}
      {hint !== "" && (
        <p className="muted small" style={{ margin: "8px 0" }}>
          {hint}
        </p>
      )}

      {view !== "deleted" && (
        <>
          <FilterBar
            search={{
              label: "Tìm khách",
              placeholder: "4 số cuối SĐT trở lên, tên không dấu hoặc mã KH",
              onSearch: (text) => {
                setTypedText(text);
                const t = customerQuery(text);
                setQ(t.kind === "query" ? t.q : "");
              },
            }}
          />
          {view !== "returns" && (tags.data?.items.length ?? 0) > 0 && (
            <Select
              label="Nhãn"
              placeholder="Mọi nhãn"
              value={tagId}
              onChange={setTagId}
              options={(tags.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }))}
            />
          )}
          {typed.kind === "short" && (
            <p className="field-err" style={{ marginBottom: 12 }}>
              {typed.text}
            </p>
          )}
          {searching && isSegmentKey(view) && (
            <p className="muted small">Đang tìm trong mọi khách; xóa chữ tìm để quay lại nhóm.</p>
          )}
          <DataTable
            caption="Danh sách khách"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={list.isError ? list.error : undefined}
            onRetry={() => void list.refetch()}
            empty={{
              title: rowsEmptyTitle,
              text:
                view === "all" && !filtered
                  ? "Khách tự có khi lên đơn, hoặc nhập từ Excel."
                  : "Tên tìm không dấu, đủ mọi từ. Thử tìm bằng 4 số cuối SĐT.",
            }}
            filtered={filtered && q !== ""}
            filteredText={`Không tìm thấy "${q}". Tên tìm không dấu, đủ mọi từ. Thử tìm bằng 4 số cuối SĐT.`}
            more={
              rows === undefined
                ? undefined
                : {
                    shown: rows.length,
                    hasMore: list.hasNextPage,
                    noun: "khách",
                    step: PAGE,
                    onMore: () => void list.fetchNextPage(),
                    loading: list.isFetchingNextPage,
                  }
            }
          />
        </>
      )}
      {view === "deleted" && <DeletedCustomers canRestore={canCreate} />}

      {open === "tags" && (
        <TagsDialog
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {open === "import" && (
        <ImportDialog
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {open === "create" && (
        <CreateCustomerDialog
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {open === "segments" && (
        <SegmentSettingsDialog
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}

function segmentCount(
  c: { common: number; frequent: number; bigSpender: number; lapsed: number; prospect: number },
  key: (typeof SEGMENT_TABS)[number]["key"],
): number {
  switch (key) {
    case "common":
      return c.common;
    case "frequent":
      return c.frequent;
    case "big_spender":
      return c.bigSpender;
    case "lapsed":
      return c.lapsed;
    case "prospect":
      return c.prospect;
  }
}
