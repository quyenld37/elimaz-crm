// Hồ sơ khách /khach/:id (kế hoạch M2 Task M2-29; mockup docs/mockups/m2/khach-ho-so.html trạng thái A, B; DH13, HV28).
// Hiện theo gốc: mở bằng mã hồ sơ con cũng ra hồ sơ của cả nhóm (getCustomer trả theo gốc). SĐT hiện đủ cho người có
// customer.read (màn nội bộ); màn không ghi gì vào log của trình duyệt. Nút ghi hiện theo quyền; máy chủ vẫn chặn.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  addCustomerIdentity,
  deleteCustomer,
  listCustomerMergeCandidates,
  removeCustomerIdentity,
  restoreCustomer,
  updateCustomer,
  type AddCustomerIdentityRequest,
  type Customer,
  type CustomerIdentity,
  type UpdateCustomerRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction, type WriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { VN_TIME_ZONE } from "../../app/time";
import { cleanPhone, displayPhone, shortDate } from "../len-don/orderRules";
import { formatMoney } from "../products/productRules";
import {
  ActionMenu,
  type ActionMenuItem,
  Button,
  DetailHead,
  FormDialog,
  StatTile,
  StatTiles,
  Tabs,
  type TabItem,
  LoadingState,
  Notice,
  DateField,
  PageHeader,
  Select,
  Stack,
  TextField,
  NotFoundState,
  ErrorState,
  StatusChip,
  confirmDelete,
  toast,
  type NoticeAction,
  Card,
} from "../../ui";
import { CUSTOMER_TOPIC, customerKey, headers, reloadCustomers, useCustomer, usePerms } from "./customerData";
import { isReturnsRisk, percentText } from "./customerRules";
import { NameField } from "./CreateCustomerDialog";
import { CustomerTimeline, NotesPanel } from "./NotesPanel";
import { TagsEditor } from "./TagsEditor";
import { CustomerFeedback } from "../feedback/CustomerFeedback";
import { usePhone } from "../inventory/m7Parts";
import "../don/don.css";
import "./khach.css";

const MAX_IDENTITY = 200;

const KIND_TEXT: Readonly<Record<CustomerIdentity["kind"], string>> = {
  phone: "SĐT",
  email: "Email",
  zalo_uid: "Zalo",
  fb_psid: "Facebook",
  web_account: "Tài khoản website",
};
const SOURCE_TEXT: Readonly<Record<CustomerIdentity["source"], string>> = {
  order: "từ đơn",
  chat: "từ chat",
  staff: "nhân viên thêm",
  web: "từ website",
  import: "nhập Excel",
};
/** Danh tính nhân viên gỡ được (fb_psid do M4 quản, web_account do website gửi). */
const REMOVABLE = new Set<CustomerIdentity["kind"]>(["phone", "email", "zalo_uid"]);
type AddKind = AddCustomerIdentityRequest["kind"];
const ADD_KINDS: readonly AddKind[] = ["phone", "email", "zalo_uid"];
const isAddKind = (v: string): v is AddKind => ADD_KINDS.some((k) => k === v);

const identityText = (i: CustomerIdentity) =>
  i.kind === "phone" ? displayPhone(i.value) : i.kind === "fb_psid" || i.kind === "web_account" ? "" : i.value;

/** "03/2026" theo giờ Việt Nam. */
function monthYear(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIME_ZONE,
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const part = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${part("month")}/${part("year")}`;
}

/** "1990-08-12" → "12/08". */
const birthdayText = (d: string) => d.split("-").slice(1).reverse().join("/");

function EditDialog({ c, onClose }: { c: Customer; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(c.fullName);
  const [birthday, setBirthday] = useState(c.birthday ?? "");
  const save = useWriteAction((key, b: { id: string; body: UpdateCustomerRequest }) =>
    unwrap(updateCustomer({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const body: UpdateCustomerRequest = {
    version: c.version,
    ...(name.trim() !== c.fullName ? { fullName: name.trim() } : {}),
    ...(birthday !== (c.birthday ?? "") ? (birthday === "" ? { clearBirthday: true } : { birthday }) : {}),
  };
  const changed = Object.keys(body).length > 1;
  const conflict = save.error instanceof ApiError && save.error.code === "version_conflict";
  const submit = async () => {
    const r = await save.run({ id: c.rootId, body });
    if (!r.ok) return;
    reloadCustomers(qc);
    onClose();
  };
  return (
    <FormDialog
      open
      title="Sửa hồ sơ khách"
      onClose={onClose}
      onSubmit={() => {
        if (changed && name.trim() !== "" && !save.pending) void submit();
      }}
      submitLabel="Lưu"
      submitDisabledReason={!changed || name.trim() === "" ? "Sửa tên hoặc ngày sinh trước" : undefined}
      busy={save.pending}
      dirty={changed}
    >
      <div className="stack-sm">
        <NameField value={name} onChange={setName} />
        <DateField label="Ngày sinh" value={birthday} onChange={setBirthday} />
        {conflict ? (
          <Notice
            tone="err"
            title="Hồ sơ đã thay đổi, tải lại."
            action={{
              label: "Tải lại hồ sơ",
              onClick: () => {
                void qc.invalidateQueries({ queryKey: customerKey(c.rootId) });
                reloadCustomers(qc);
                onClose();
              },
            }}
          >
            Có người vừa lưu hồ sơ này. Phần bạn đang sửa chưa được lưu.
          </Notice>
        ) : (
          save.message !== null && <Notice tone="err">{save.message}</Notice>
        )}
      </div>
    </FormDialog>
  );
}

function Contacts({ c, canWrite }: { c: Customer; canWrite: boolean }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<AddKind>("phone");
  const [value, setValue] = useState("");
  const remove = useWriteAction((key, b: { id: string; identityId: string }) =>
    unwrap(removeCustomerIdentity({ path: b, headers: headers(key) })),
  );
  const add = useWriteAction((key, b: { id: string; body: AddCustomerIdentityRequest }) =>
    unwrap(addCustomerIdentity({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const owner = add.error instanceof ApiError && add.error.code === "identity_taken" ? add.error.details.ownerId : null;
  // K7: gỡ ngay, toast "Hoàn tác" 10 giây thêm lại đúng loại và giá trị (nguồn ghi "nhân viên thêm").
  const doRemove = async (i: CustomerIdentity, shown: string) => {
    const r = await remove.run({ id: c.rootId, identityId: i.id });
    if (!r.ok) return;
    reloadCustomers(qc);
    const rootId = c.rootId;
    const kind = i.kind;
    const value = i.value;
    if (kind !== "phone" && kind !== "email" && kind !== "zalo_uid") return;
    toast(`Đã gỡ ${shown === "" ? KIND_TEXT[kind] : shown}`, {
      action: {
        label: "Hoàn tác",
        onClick: () => {
          unwrap(
            addCustomerIdentity({ path: { id: rootId }, body: { kind, value }, headers: headers(crypto.randomUUID()) }),
          ).then(
            () => {
              reloadCustomers(qc);
            },
            (e: unknown) => {
              toast(errorMessage(e), { tone: "err" });
            },
          );
        },
      },
    });
  };
  const doAdd = async () => {
    const v = kind === "phone" ? cleanPhone(value) : value.trim();
    if (v === "") return;
    const r = await add.run({ id: c.rootId, body: { kind, value: v } });
    if (!r.ok) return;
    setValue("");
    setAdding(false);
    reloadCustomers(qc);
  };
  const message = remove.message ?? add.message;

  return (
    <Card>
      <h2>Liên hệ</h2>
      <div className="stack-sm">
        {c.identities.length === 0 && <p className="muted">Chưa có SĐT hay email.</p>}
        <div className="idl">
          {c.identities.map((i) => {
            const shown = identityText(i);
            const meta = [
              KIND_TEXT[i.kind],
              SOURCE_TEXT[i.source],
              ...(i.customerId === c.rootId ? [] : ["hồ sơ đã gộp"]),
            ].join(" · ");
            return (
              <div className="idr" key={i.id}>
                <span className="grow">
                  <b className={i.kind === "phone" ? "num" : undefined}>{shown === "" ? KIND_TEXT[i.kind] : shown}</b>
                  <br />
                  <span className="xs muted">{meta}</span>
                </span>
                {canWrite && REMOVABLE.has(i.kind) && (
                  <Button
                    variant="text"
                    size="sm"
                    aria-label={`Gỡ ${shown}`}
                    disabled={remove.pending}
                    onClick={() => {
                      void doRemove(i, shown);
                    }}
                  >
                    Gỡ
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        {canWrite && !adding && (
          <div>
            <Button
              variant="text"
              size="sm"
              onClick={() => {
                setAdding(true);
              }}
            >
              + Thêm SĐT hoặc email
            </Button>
          </div>
        )}
        {adding && (
          <div className="k-frow">
            <div className="k-f-sm">
              <Select
                label="Loại liên hệ"
                value={kind}
                options={ADD_KINDS.map((k) => ({ value: k, label: KIND_TEXT[k] }))}
                onChange={(v) => {
                  if (isAddKind(v)) setKind(v);
                }}
              />
            </div>
            <div className="k-f-grow">
              <TextField label="Liên hệ mới" maxLength={MAX_IDENTITY} value={value} onChange={setValue} />
            </div>
            <Button
              size="sm"
              onClick={() => {
                setAdding(false);
                add.reset();
              }}
            >
              Hủy
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={add.pending}
              disabled={value.trim() === ""}
              onClick={() => {
                void doAdd();
              }}
            >
              Thêm
            </Button>
          </div>
        )}
        {message !== null && (
          <p className="err-text" role="alert">
            {message}
            {typeof owner === "string" && (
              <>
                {" "}
                <Link className="cell-a" to={`/khach/${owner}`}>
                  Mở hồ sơ khách đó
                </Link>
              </>
            )}
          </p>
        )}
      </div>
    </Card>
  );
}

function Addresses({ c }: { c: Customer }) {
  return (
    <Card>
      <h2>Địa chỉ</h2>
      <div className="stack-sm">
        {c.addresses.length === 0 && <p className="muted">Chưa có địa chỉ.</p>}
        <div className="idl">
          {c.addresses.map((a) => (
            <div className="idr" key={a.id}>
              <span className="grow">
                <span className="k-addr-h">
                  <b>
                    {a.address.name} · <span className="num">{displayPhone(a.address.phone)}</span>
                  </b>
                  {a.isDefault && <StatusChip tone="off">Mặc định</StatusChip>}
                </span>
                <span className="small">
                  {[a.address.line, a.address.wardName, a.address.provinceName].filter(Boolean).join(", ")}
                </span>
              </span>
            </div>
          ))}
        </div>
        <p className="hint">Địa chỉ mới được lưu khi lên đơn cho khách.</p>
      </div>
    </Card>
  );
}

function Members({ c }: { c: Customer }) {
  if (c.memberIds.length < 2) return null;
  const phonesOf = (id: string) =>
    c.identities
      .filter((i) => i.customerId === id && i.kind === "phone")
      .map((i) => displayPhone(i.value))
      .join(", ");
  return (
    <Card>
      <h2>Hồ sơ đã gộp</h2>
      <div className="stack-sm">
        <div className="idl">
          {[c.rootId, ...c.memberIds.filter((m) => m !== c.rootId)].map((m) => (
            <div className="idr" key={m}>
              <span className="grow">
                {m === c.rootId ? (
                  <>
                    <b>{c.code}</b> · {c.fullName}
                    <br />
                    <span className="xs muted">Hồ sơ đại diện</span>
                  </>
                ) : (
                  <>
                    <b>Hồ sơ đã gộp</b>
                    <br />
                    <span className="xs muted">{phonesOf(m) === "" ? "Không có SĐT riêng" : `SĐT ${phonesOf(m)}`}</span>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
        <div>
          <Button variant="text" size="sm" to={`/khach/${c.rootId}/gop#lan-gop`}>
            Các lần gộp
          </Button>
        </div>
      </div>
    </Card>
  );
}

interface DeletedNote {
  title: string;
  text: string;
  action: NoticeAction | undefined;
}

interface CandidateItem {
  rootId: string;
  code: string;
  fullName: string;
  matchedPhones: readonly string[];
}

function CandidateList({ c, items, canMerge }: { c: Customer; items: readonly CandidateItem[]; canMerge: boolean }) {
  return (
    <ul className="k-cands">
      {items.map((m) => (
        <li key={m.rootId}>
          <span className="grow">{`${m.code} · ${m.fullName} · SĐT trùng ${[...new Set(m.matchedPhones.map(displayPhone))].join(", ")}`}</span>
          {canMerge && (
            <Button size="sm" to={`/khach/${c.rootId}/gop?voi=${m.rootId}`}>
              So sánh và gộp
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Khung báo đầu hồ sơ: "nằm trong Đã xóa" và "có thể là cùng một khách" cùng là vàng nên gộp MỘT khung có danh sách
 * (DESIGN.md mục Khung báo); nút "Khôi phục" ở khung. */
function Candidates({ c, canMerge, deleted }: { c: Customer; canMerge: boolean; deleted: DeletedNote | null }) {
  const q = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "merge-candidates", c.rootId),
    queryFn: () => unwrap(listCustomerMergeCandidates({ path: { id: c.rootId } })),
  });
  // Gợi ý không bao giờ là chính khách đang xem.
  const items = (q.data?.items ?? []).filter((m) => m.rootId !== c.rootId && m.code !== c.code);
  const gone =
    deleted === null ? null : (
      <Notice tone="warn" title={deleted.title} {...(deleted.action === undefined ? {} : { action: deleted.action })}>
        {deleted.text}
      </Notice>
    );
  if (q.isError) {
    return (
      <>
        {gone}
        <Notice tone="err">{`Chưa đọc được gợi ý "có thể là cùng một khách". ${errorMessage(q.error)}`}</Notice>
      </>
    );
  }
  if (items.length === 0) return gone;
  const lead =
    items.length === 1 ? "Có thể là cùng một khách:" : `Có thể là cùng một khách (${String(items.length)} hồ sơ):`;
  if (deleted === null) {
    return (
      <Notice tone="warn" title={lead}>
        <CandidateList c={c} items={items} canMerge={canMerge} />
      </Notice>
    );
  }
  return (
    <Notice tone="warn" title={deleted.title} {...(deleted.action === undefined ? {} : { action: deleted.action })}>
      {deleted.text} <b>{lead}</b>
      <CandidateList c={c} items={items} canMerge={canMerge} />
    </Notice>
  );
}

/** Số ngày giữ khách trong "Đã xóa" (HV23); máy chủ giữ restoreUntil, hồ sơ chỉ có deletedAt nên ghi "khoảng". */
const RESTORE_DAYS = 30;

function dateText(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(iso));
}

const restoreByText = (deletedAt: string) =>
  dateText(new Date(new Date(deletedAt).getTime() + RESTORE_DAYS * 86_400_000).toISOString());

/** Khôi phục một nhóm khách đã xóa (version của hồ sơ gốc). Gọi trực tiếp: dùng được cả khi màn đã đóng (Hoàn tác). */
const restoreRequest = (id: string, version: number, key: string) =>
  unwrap(restoreCustomer({ path: { id }, headers: headers(key), body: { version } }));

/**
 * Hồ sơ khách: trang riêng /khach/:id (liên kết từ màn khác) hoặc trong hộp chi tiết của danh sách (`inPanel`, Task 714:
 * không đường dẫn, thêm nút ✕; xóa xong thì đóng hộp, danh sách giữ nguyên chỗ đang xem).
 */
export function CustomerProfile({
  id: idProp,
  inPanel = false,
  onClose,
}: { id?: string; inPanel?: boolean; onClose?: () => void } = {}) {
  const routeId = useParams().id ?? "";
  const id = idProp ?? routeId;
  const perms = usePerms();
  const q = useCustomer(id);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const phone = usePhone();
  const [pane, setPane] = useState("activity");
  const del = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(deleteCustomer({ path: { id: b.id }, headers: headers(key), body: { version: b.version } })),
  );
  const restore = useWriteAction((key, b: { id: string; version: number }) => restoreRequest(b.id, b.version, key));
  // Ghi xong: lỗi → toast; được → tải lại danh sách khách.
  const runWrite = async <T,>(
    a: WriteAction<{ id: string; version: number }, T>,
    c: { rootId: string; version: number },
  ) => {
    const r = await a.run({ id: c.rootId, version: c.version });
    if (r.ok) reloadCustomers(qc);
    else toast(errorMessage(r.error), { tone: "err" });
    return r;
  };
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404;
    return gone ? (
      <NotFoundState
        title="Không có khách này, hoặc bạn không được xem."
        back={{ label: "Về danh sách khách", to: "/khach" }}
      />
    ) : (
      <ErrorState
        error={q.error}
        onRetry={() => {
          void q.refetch();
        }}
      />
    );
  }
  const c = q.data;
  if (c === undefined) return <LoadingState active label="Đang tải hồ sơ khách" kind="lines" />;
  const s = c.stats;
  const showFeedback = perms.can("customer.feedback.read");
  // K14: điện thoại chia thẻ; máy tính hiện đủ hai cột (lớp k-pane chỉ ẩn dưới 760px).
  const paneTabs: TabItem[] = [
    { key: "activity", label: "Hoạt động" },
    { key: "contact", label: "Liên hệ" },
    { key: "tags", label: "Nhãn" },
    ...(showFeedback ? [{ key: "feedback", label: "Góp ý" }] : []),
  ];
  const paneClass = (k: string) => (pane === k ? "k-pane is-on" : "k-pane");
  const deleted = c.deletedAt !== undefined;
  const mayWrite = perms.can("customer.write");
  // Khách đã xóa chỉ đọc: máy chủ từ chối sửa bằng 409 customer_deleted, nên màn không vẽ nút sửa nào.
  const canWrite = mayWrite && !deleted;
  const sub = [
    c.code,
    `tạo ${monthYear(c.createdAt)}`,
    ...(c.birthday === undefined ? [] : [`ngày sinh ${birthdayText(c.birthday)}`]),
  ];

  const doDelete = async () => {
    const ok = await confirmDelete({
      title: `Xóa khách ${c.code}?`,
      body: (
        <>
          <p>{`${c.fullName} và các hồ sơ đã gộp vào "Đã xóa" trong 30 ngày. SĐT của khách được nhả ra, khách khác dùng được ngay.`}</p>
          <p>Khôi phục được trong 30 ngày; quá hạn thì không khôi phục được nữa.</p>
        </>
      ),
      confirmLabel: "Xóa khách",
    });
    if (!ok) return;
    const r = await runWrite(del, c);
    if (!r.ok) return;
    const rootId = c.rootId;
    const version = r.data.version;
    toast("Đã chuyển vào Đã xóa", {
      action: {
        label: "Hoàn tác",
        onClick: () => {
          restoreRequest(rootId, version, crypto.randomUUID()).then(
            () => {
              reloadCustomers(qc);
              toast("Đã khôi phục khách");
            },
            (e: unknown) => {
              toast(errorMessage(e), { tone: "err" });
            },
          );
        },
      },
    });
    if (onClose !== undefined) onClose();
    else void navigate("/khach");
  };
  // K4: Gộp và Xóa gom vào ⋯; mục hiện theo quyền (gộp: customer.merge; xóa: customer.write).
  const more: ActionMenuItem[] = [
    ...(perms.can("customer.merge") && !deleted
      ? [{ label: "Gộp với khách khác", onSelect: () => void navigate(`/khach/${c.rootId}/gop`) }]
      : []),
    ...(canWrite
      ? [
          {
            label: "Xóa khách…",
            onSelect: () => {
              void doDelete();
            },
          },
        ]
      : []),
  ];
  const doRestore = async () => {
    if ((await runWrite(restore, c)).ok) toast("Đã khôi phục khách");
  };

  const lifecycle = (
    <StatusChip tone={c.lifecycle === "customer" ? "success" : "off"}>
      {c.lifecycle === "customer" ? "Đã mua" : "Tiềm năng"}
    </StatusChip>
  );
  const edit = () => {
    setEditing(true);
  };
  // H3 (chủ shop duyệt 03/12): trên điện thoại nút phụ "Sửa" vào menu "…" cùng Gộp, Xóa.
  const phoneMore: ActionMenuItem[] = [...(canWrite ? [{ label: "Sửa", onSelect: edit }] : []), ...more];

  const header = (
    <PageHeader
      title={c.fullName}
      {...(inPanel ? {} : { crumbs: [{ label: "Khách hàng", to: "/khach" }, { label: c.code }] })}
      status={lifecycle}
      meta={sub.join(" · ")}
      actions={
        <div className="k-acts">
          {phone ? (
            phoneMore.length > 0 && <ActionMenu label="Thêm thao tác" items={phoneMore} disabled={del.pending} />
          ) : (
            <>
              {canWrite && <Button onClick={edit}>Sửa</Button>}
              {more.length > 0 && <ActionMenu label="Thêm thao tác" items={more} disabled={del.pending} />}
            </>
          )}
          {perms.can("order.create") && !deleted && (
            <Button variant="primary" to={`/don/moi?khach=${c.rootId}`}>
              Lên đơn cho khách này
            </Button>
          )}
        </div>
      }
    />
  );

  return (
    <div className="k-page">
      <Stack gap="lg">
        {inPanel ? <DetailHead>{header}</DetailHead> : header}

        <div className="k-notices">
          <Candidates
            c={c}
            canMerge={perms.can("customer.merge") && !deleted}
            deleted={
              c.deletedAt === undefined
                ? null
                : {
                    title: `Khách này nằm trong Đã xóa từ ${dateText(c.deletedAt)}.`,
                    text: `Khôi phục được tới khoảng ${restoreByText(c.deletedAt)}, sau đó không khôi phục được nữa. Hồ sơ chỉ xem, chưa sửa được.`,
                    action:
                      mayWrite && !restore.pending
                        ? {
                            label: "Khôi phục",
                            onClick: () => {
                              void doRestore();
                            },
                          }
                        : undefined,
                  }
            }
          />
        </div>

        <StatTiles label="Số liệu của khách">
          <StatTile label="Đơn (trừ nháp, đã hủy)" value={s.orderCount} />
          <StatTile
            label="Thành công / hoàn"
            value={`${String(s.deliveredCount)} / ${String(s.returnedCount)}`}
            sub={`hoàn ${percentText(s.returnRateBp)}`}
            alert={isReturnsRisk(s.returnRateBp)}
          />
          <StatTile label="Đã chi (thành công trừ trả hàng)" value={formatMoney(s.totalSpent).replace(" ", "\u00a0")} />
          <StatTile label="Mua gần nhất" value={s.lastOrderAt === undefined ? "—" : shortDate(s.lastOrderAt)} />
        </StatTiles>

        <div className="k-body">
          <div className="k-mtabs">
            <Tabs label="Phần hồ sơ" tabs={paneTabs} value={pane} onChange={setPane} />
          </div>
          <div className="cols k-cols">
            <div className={paneClass("activity")}>
              <CustomerTimeline customer={c} composer={canWrite ? <NotesPanel customerId={c.rootId} /> : undefined} />
            </div>
            <div className="stack k-side">
              <div className={paneClass("tags")}>
                <TagsEditor customer={c} canWrite={canWrite} />
              </div>
              <div className={paneClass("contact")}>
                <div className="stack k-side">
                  <Contacts c={c} canWrite={canWrite} />
                  <Addresses c={c} />
                  <Members c={c} />
                </div>
              </div>
              {showFeedback && (
                <div className={paneClass("feedback")}>
                  <CustomerFeedback customerId={c.rootId} />
                </div>
              )}
            </div>
          </div>
        </div>
      </Stack>
      {editing && (
        <EditDialog
          c={c}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}
