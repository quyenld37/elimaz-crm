// Danh sách khách /khach (kế hoạch M2 Task M2-29; mockup docs/mockups/m2/khach-danh-sach.html trạng thái A–C; HV26; rà UI
// 29/11 HV19, Task 573). Mỗi dòng là một khách gốc (các hồ sơ đã gộp là một dòng). Thẻ nhóm khách có số: Tất cả, bốn
// nhóm của Nhanh (Phổ thông, Mua thường xuyên, Mua nhiều, Lâu không mua), Tiềm năng, Hay hoàn (nhãn quy tắc) và Đã xóa
// (xóa mềm 30 ngày, Task 570). Tìm cùng luật như ô tìm khách ở Lên đơn (customerQuery: mã KH, SĐT đủ hay 4 số cuối trở
// lên, tên không dấu); đang tìm thì tìm trong mọi khách (máy chủ không cho nhóm đi cùng chuỗi tìm). Tải thêm theo con trỏ.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { listCustomers, type CustomerListItem, type CustomerPage } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  ActionMenu,
  Avatar,
  Button,
  DataTable,
  FilterBar,
  Notice,
  PageHeader,
  Select,
  Stack,
  StatusChip,
  Tabs,
  type ActionMenuItem,
  type DataColumn,
  type TabItem,
  deletedStatusOptions,
  Bar,
  cn,
  Tip,
  DetailDialog,
  useDetailParam,
} from "../../ui";
import { customerQuery, displayPhone, shortDate } from "../len-don/orderRules";
import { formatMoney } from "../products/productRules";
import { usePhone } from "../inventory/m7Parts";
import { CreateCustomerDialog } from "./CreateCustomerDialog";
import { CustomerProfile } from "./CustomerProfile";
import { CUSTOMER_TOPIC, useCustomerCounts, useDeletedCustomers, usePerms, useTags } from "./customerData";
import {
  RETURNS_TAG,
  isReturnsRisk,
  SEGMENT_TABS,
  isSegmentKey,
  markTail,
  receiveReturnText,
  segmentChips,
  segmentHint,
  type CustomerView,
} from "./customerRules";
import { DeletedCustomers } from "./DeletedCustomers";
import { ExportCustomersDialog, useCanExportCustomers } from "./ExportCustomersDialog";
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
  const byPhone = q !== "" && (c.matchedBy === "phone" || c.matchedBy === "phone_tail");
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

type Open = "tags" | "import" | "create" | "segments" | "export" | null;

export function CustomerList() {
  const perms = usePerms();
  const tags = useTags();
  const counts = useCustomerCounts();
  const [q, setQ] = useState("");
  const [typedText, setTypedText] = useState("");
  const [tagId, setTagId] = useState("");
  const [view, setView] = useState<CustomerView>("all");
  const [open, setOpen] = useState<Open>(null);
  // Task 714: hồ sơ mở ngay trên danh sách, ?khach=<id> (ui/useDetailParam).
  const detail = useDetailParam("khach");
  const canExport = useCanExportCustomers();
  const deleted = useDeletedCustomers(true);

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
  ];
  const shownView: CustomerView = searching && isSegmentKey(view) ? "all" : view;
  const hint = segmentHint(shownView, c?.thresholds);
  const listTotal =
    searching || effectiveTag !== "" || c === undefined
      ? undefined
      : segment !== undefined
        ? segmentCount(c, segment)
        : c.total;
  const filtered = searching || effectiveTag !== "" || segment !== undefined;

  const now = new Date();
  const columns: DataColumn<CustomerListItem>[] = [
    {
      key: "name",
      header: "Khách",
      phone: "title",
      cell: (r) => (
        <div className="k-cus">
          <Avatar name={r.fullName} />
          <div className="c-cus">
            <Tip text={r.fullName}>
              <Link className="cell-a bold" to={detail.href(r.id)}>
                {r.fullName}
              </Link>
            </Tip>
            <span className="small muted num k-sub">
              <span>{r.code}</span>
              <span className="k-sep" aria-hidden="true">
                ·
              </span>
              <span className="k-ph">
                <Phone c={r} q={q} />
              </span>
            </span>
          </div>
        </div>
      ),
    },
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
      phone: "badge",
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
    { key: "orders", header: "Đơn", kind: "number", phone: "hide", cell: (r) => r.stats.orderCount },
    {
      key: "receive",
      header: "Nhận / hoàn",
      phone: "meta",
      cell: (r) => {
        // Chưa có đơn nào giao xong hay hoàn: chỉ một dòng chữ, không vẽ thanh tỷ lệ rỗng.
        if (r.stats.deliveredCount + r.stats.returnedCount === 0) return <span className="muted">Chưa có đơn</span>;
        const hi = isReturnsRisk(r.stats.returnRateBp);
        return (
          <span className={hi ? "k-rr k-return-hi" : "k-rr"}>
            <span>{receiveReturnText(r.stats)}</span>
            <Bar
              value={r.stats.returnRateBp / 100}
              className={cn(
                "k-bar h-1 rounded-lg bg-rule",
                hi && "k-bar-hi [&>[data-slot=progress-indicator]]:bg-warn",
              )}
            />
          </span>
        );
      },
    },
    { key: "spent", header: "Đã chi", kind: "money", phone: "value", cell: (r) => formatMoney(r.stats.totalSpent) },
    {
      key: "last",
      header: "Mua gần nhất",
      kind: "date",
      phone: "hide",
      cell: (r) => (r.stats.lastOrderAt === undefined ? "—" : shortDate(r.stats.lastOrderAt)),
    },
  ];

  const tools: ActionMenuItem[] = [
    ...(perms.can("customer.tags.manage")
      ? [
          {
            label: "Nhãn khách",
            onSelect: () => {
              setOpen("tags");
            },
          },
        ]
      : []),
    ...(canSegments
      ? [
          {
            label: "Ngưỡng nhóm",
            onSelect: () => {
              setOpen("segments");
            },
          },
        ]
      : []),
    ...(canImport
      ? [
          {
            label: "Nhập Excel",
            onSelect: () => {
              setOpen("import");
            },
          },
        ]
      : []),
    ...(canExport
      ? [
          {
            label: "Xuất danh sách khách",
            onSelect: () => {
              setOpen("export");
            },
          },
        ]
      : []),
  ];
  const rowsEmptyTitle =
    searching || effectiveTag !== "" || segment !== undefined ? "Không có khách nào khớp" : "Chưa có khách nào";

  const phone = usePhone();
  const navigate = useNavigate();
  const canOrder = perms.can("order.create");
  const openCreate = () => {
    setOpen("create");
  };
  // H3 (chủ shop duyệt 03/12): trên điện thoại nút phụ "Thêm khách" vào menu "…".
  // Điểm 2 (chủ shop giao tự chốt 04/12): "Lên đơn" giữ ở đầu trang; trên điện thoại cũng vào menu "…".
  const phoneTools: ActionMenuItem[] = [
    ...(canOrder ? [{ label: "Lên đơn", onSelect: () => void navigate("/don/moi") }] : []),
    ...(canCreate ? [{ label: "Thêm khách", onSelect: openCreate }] : []),
    ...tools,
  ];
  const openDeleted = () => {
    // Đã xóa gỡ ô tìm khỏi màn: bỏ luôn chữ đã gõ, không để danh sách lọc ngầm khi quay lại (K2).
    setView("deleted");
    setQ("");
    setTypedText("");
    setTagId("");
  };
  // Điểm 3: "Đã xóa" là một lựa chọn của ô lọc Trạng thái (trước là nút chữ cạnh ô Nhãn).
  const statusSelect = (
    <div className="k-fsel">
      <Select
        label="Trạng thái"
        value={view === "deleted" ? "deleted" : "active"}
        onChange={(v) => {
          if (v === "deleted") openDeleted();
          else setView("all");
        }}
        options={deletedStatusOptions(deleted.data?.length)}
      />
    </div>
  );
  const tagSelect = view !== "returns" && (tags.data?.items.length ?? 0) > 0;
  // Điện thoại: ô Nhãn, Trạng thái thu vào nút "Bộ lọc · n"; ô tìm giữ hiện.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const selects = (
    <>
      {tagSelect && (
        <div className="k-fsel">
          <Select
            label="Nhãn"
            placeholder="Mọi nhãn"
            value={tagId}
            onChange={setTagId}
            options={(tags.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }))}
          />
        </div>
      )}
      {statusSelect}
    </>
  );

  return (
    <div className="k-list">
      <Stack gap="lg">
        <PageHeader
          title="Khách hàng"
          meta="Mỗi dòng là một khách (các hồ sơ đã gộp tính là một)"
          actions={
            <>
              {phone ? (
                phoneTools.length > 0 && <ActionMenu label="Công cụ" items={phoneTools} />
              ) : (
                <>
                  {tools.length > 0 && <ActionMenu label="Công cụ" items={tools} />}
                  {canCreate && <Button onClick={openCreate}>Thêm khách</Button>}
                </>
              )}
              {canOrder && !phone && (
                <Button variant="primary" to="/don/moi">
                  Lên đơn
                </Button>
              )}
            </>
          }
        />

        <Stack gap="md">
          <Tabs
            label="Nhóm khách"
            tabs={tabs}
            value={shownView}
            onChange={(k) => {
              setView(k === "all" || k === "returns" || isSegmentKey(k) ? k : "all");
              setTagId("");
            }}
          />
          {counts.isError && (
            <Notice
              tone="warn"
              action={{
                label: "Thử lại",
                onClick: () => {
                  void counts.refetch();
                },
              }}
            >
              Chưa tải được số khách theo nhóm; danh sách vẫn dùng được.
            </Notice>
          )}
          {hint !== "" && <p className="muted small">{hint}</p>}

          {view !== "deleted" && (
            <>
              <div className="k-fb">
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
                  {...(phone
                    ? {
                        filterCount: tagId !== "" ? 1 : 0,
                        filtersOpen,
                        onToggleFilters: () => {
                          setFiltersOpen(!filtersOpen);
                        },
                        panel: <div className="k-panel">{selects}</div>,
                      }
                    : { extra: selects })}
                />
              </div>
              {typed.kind === "short" && <p className="field-err">{typed.text}</p>}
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
                rowClass={() => "k-row"}
                more={
                  rows === undefined
                    ? undefined
                    : {
                        shown: rows.length,
                        ...(listTotal === undefined ? {} : { total: listTotal }),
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
          {view === "deleted" && (
            <>
              <div className="k-fb">{statusSelect}</div>
              <p className="muted small">
                Khách đã xóa khôi phục được trong 30 ngày; quá hạn thì không khôi phục được nữa, hồ sơ vẫn giữ nguyên.
              </p>
              <DeletedCustomers canRestore={canCreate} />
            </>
          )}
        </Stack>
      </Stack>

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
          onCreated={(id) => {
            setOpen(null);
            detail.open(id);
          }}
        />
      )}
      {open === "export" && (
        <ExportCustomersDialog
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
      <DetailDialog
        open={detail.id !== null}
        title="Hồ sơ khách"
        onClose={() => {
          detail.close();
        }}
      >
        {detail.id !== null && (
          <CustomerProfile
            id={detail.id}
            inPanel
            onClose={() => {
              detail.close();
            }}
          />
        )}
      </DetailDialog>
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
