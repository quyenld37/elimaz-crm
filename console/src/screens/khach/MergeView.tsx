// Gộp khách /khach/:id/gop (kế hoạch M2 Task M2-29; mockup docs/mockups/m2/khach-gop.html trạng thái A–C; HV29, HV30,
// DH13, DH14). Hồ sơ thứ hai lấy từ ?voi= (nút "So sánh và gộp" của gợi ý trùng SĐT), hoặc chọn ở trang này từ gợi ý
// hay ô tìm khách (?theo=staff: nhân viên tự chọn). Phải chọn hồ sơ giữ lại làm đại diện (không chọn sẵn) rồi xác nhận
// lần hai mới gửi mergeCustomer. Hệ thống không bao giờ tự gộp. Chỉ người có customer.merge thấy phần gộp; các lần gộp
// (MergeHistory) ai xem được khách cũng xem được.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import {
  listCustomerMergeCandidates,
  listCustomers,
  mergeCustomer,
  type Customer,
  type MergeCustomerRequest,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { VN_TIME_ZONE } from "../../app/time";
import { SEARCH_DELAY_MS, useDebounced } from "../inventory/Balances";
import { customerQuery, displayPhone } from "../len-don/orderRules";
import { formatMoney } from "../products/productRules";
import {
  ActionBar,
  Button,
  ErrorState,
  FormDialog,
  LoadingState,
  Notice,
  PageHeader,
  SearchField,
  ShadRadioGroup,
  ShadRadioGroupItem,
  Stack,
  StatusChip,
} from "../../ui";
import { CUSTOMER_TOPIC, headers, reloadCustomers, useCustomer, usePerms } from "./customerData";
import { undoDeadline } from "./customerRules";
import { MergeHistory } from "./MergeHistory";
import "../don/don.css";
import "./khach.css";

const SEARCH_LIMIT = 8;
const digits = (s: string) => s.replace(/\D/g, "");

function dateText(d: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

function Side({ c, same, picked }: { c: Customer; same: ReadonlySet<string>; picked: boolean }) {
  const phones = c.identities.filter((i) => i.kind === "phone").map((i) => i.value);
  const addr = c.addresses.find((a) => a.isDefault) ?? c.addresses[0];
  const s = c.stats;
  const phone = (p: string) =>
    same.has(digits(p)) ? (
      <span className="same num nowrap">
        {displayPhone(p)} <StatusChip tone="danger">trùng</StatusChip>
      </span>
    ) : (
      <span className="num nowrap">{displayPhone(p)}</span>
    );
  return (
    <div className={picked ? "side-c is-pick" : "side-c"}>
      <label className="check">
        <ShadRadioGroupItem value={c.rootId} /> <b>Giữ hồ sơ này làm đại diện</b>
      </label>
      <div className="k-side-h">
        <h2>{c.fullName}</h2>
        <span className="small muted num">{c.code}</span>
      </div>
      <dl className="kv">
        <dt>SĐT</dt>
        <dd>
          {phones.length === 0
            ? "Chưa có"
            : phones.map((p, i) => (
                <span key={p}>
                  {i > 0 && " · "}
                  {phone(p)}
                </span>
              ))}
        </dd>
        <dt>Địa chỉ giao gần đây</dt>
        <dd>
          {addr === undefined ? (
            "—"
          ) : (
            <>
              {addr.address.name} · {phone(addr.address.phone)}
            </>
          )}
        </dd>
        <dt>Đơn</dt>
        <dd>{`${String(s.orderCount)} (${String(s.deliveredCount)} thành công, ${String(s.returnedCount)} hoàn)`}</dd>
        <dt>Đã chi</dt>
        <dd>
          <span className="money">{formatMoney(s.totalSpent)}</span>
        </dd>
        <dt>Nhãn</dt>
        <dd>{c.tags.length === 0 ? "—" : c.tags.map((t) => t.tag.name).join(", ")}</dd>
        <dt>Hồ sơ trong nhóm</dt>
        <dd>{c.memberIds.length}</dd>
      </dl>
    </div>
  );
}

/** Chọn hồ sơ thứ hai khi trang mở không có ?voi=: gợi ý trùng SĐT hoặc tìm khách. */
function PickOther({ c, onPick }: { c: Customer; onPick: (id: string, byStaff: boolean) => void }) {
  const [text, setText] = useState("");
  const typed = customerQuery(text);
  const term = useDebounced(typed.kind === "query" ? typed.q : "", SEARCH_DELAY_MS);
  const cands = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "merge-candidates", c.rootId),
    queryFn: () => unwrap(listCustomerMergeCandidates({ path: { id: c.rootId } })),
  });
  const found = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "search", term),
    enabled: term !== "",
    queryFn: () => unwrap(listCustomers({ query: { q: term, limit: SEARCH_LIMIT } })),
  });
  const hits = term === "" ? [] : (found.data?.items ?? []).filter((x) => x.id !== c.rootId);
  const picks = (cands.data?.items ?? []).filter((m) => m.rootId !== c.rootId && m.code !== c.code);
  return (
    <div className="card">
      <h2>Chọn khách để gộp với {c.code}</h2>
      {picks.length > 0 && (
        <div className="stack-sm">
          <p className="small muted">Có thể là cùng một khách (trùng SĐT):</p>
          <div className="k-picks">
            {picks.map((m) => (
              <Button
                key={m.rootId}
                onClick={() => {
                  onPick(m.rootId, false);
                }}
              >
                {`${m.code} · ${m.fullName}`}
              </Button>
            ))}
          </div>
        </div>
      )}
      <p className="hint">Hệ thống không bao giờ tự gộp, kể cả khi trùng SĐT.</p>
      <SearchField
        label="Tìm khách để gộp"
        placeholder="4 số cuối SĐT trở lên, tên không dấu hoặc mã KH"
        debounceMs={0}
        onSearch={(v) => {
          setText(v.slice(0, 100));
        }}
      />
      {typed.kind === "short" && <p className="field-err">{typed.text}</p>}
      {(cands.isError || found.isError) && (
        <Notice tone="err">{errorMessage(cands.isError ? cands.error : found.error)}</Notice>
      )}
      {found.isSuccess && term !== "" && hits.length === 0 && <p className="muted">Không tìm thấy khách khác.</p>}
      {hits.length > 0 && (
        <div className="k-picks">
          {hits.map((h) => (
            <Button
              key={h.id}
              variant="text"
              onClick={() => {
                onPick(h.id, true);
              }}
            >
              {`Chọn ${h.code} · ${h.fullName}${h.phones[0] === undefined ? "" : ` · ${displayPhone(h.phones[0])}`}`}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function Compare({ a, otherId, byStaff }: { a: Customer; otherId: string; byStaff: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const other = useCustomer(otherId);
  const cands = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "merge-candidates", a.rootId),
    queryFn: () => unwrap(listCustomerMergeCandidates({ path: { id: a.rootId } })),
  });
  const [keep, setKeep] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const merge = useWriteAction((key, b: { id: string; body: MergeCustomerRequest }) =>
    unwrap(mergeCustomer({ path: { id: b.id }, body: b.body, headers: headers(key) })),
  );
  const [now] = useState(() => Date.now());

  if (other.isError) {
    return (
      <ErrorState
        error={other.error}
        onRetry={() => {
          void other.refetch();
        }}
      />
    );
  }
  const b = other.data;
  if (b === undefined) return <LoadingState active label="Đang tải hồ sơ để so sánh" kind="lines" />;
  if (b.rootId === a.rootId) return <Notice tone="info">Hai hồ sơ đã là một khách.</Notice>;

  const candidate = (cands.data?.items ?? []).find((m) => m.rootId === b.rootId);
  const same = new Set((candidate?.matchedPhones ?? []).map(digits));
  const phonesA = new Set(a.identities.filter((i) => i.kind === "phone").map((i) => digits(i.value)));
  for (const i of b.identities) if (i.kind === "phone" && phonesA.has(digits(i.value))) same.add(digits(i.value));
  const matchedBy: MergeCustomerRequest["matchedBy"] = !byStaff && candidate !== undefined ? "phone" : "staff";

  const survivor = keep === null ? null : keep === a.rootId ? a : b;
  const merged = survivor === null ? null : survivor === a ? b : a;

  const back = () => {
    setConfirm(false);
  };
  const submit = async () => {
    if (survivor === null || merged === null) return;
    const r = await merge.run({ id: survivor.rootId, body: { mergedId: merged.rootId, matchedBy } });
    if (!r.ok) return;
    setConfirm(false);
    reloadCustomers(qc);
    void navigate(`/khach/${survivor.rootId}`);
  };

  return (
    <>
      {/* Chọn hồ sơ đại diện = RadioGroup của shadcn; mỗi bên là thẻ của màn bọc quanh mục chọn. */}
      <ShadRadioGroup
        className="split w-auto gap-0"
        aria-label="Hồ sơ đại diện"
        value={keep ?? ""}
        onValueChange={setKeep}
      >
        {[a, b].map((c) => (
          <Side key={c.rootId} c={c} same={same} picked={keep === c.rootId} />
        ))}
      </ShadRadioGroup>
      <section className="card" aria-label="Sau khi gộp">
        <h2>Sau khi gộp</h2>
        <dl className="kv">
          <dt>Tên, mã KH, ngày sinh</dt>
          <dd>{`Lấy theo hồ sơ đại diện${survivor === null ? "" : ` (${survivor.code})`}`}</dd>
          <dt>SĐT, email, Facebook, địa chỉ</dt>
          <dd>Giữ cả hai</dd>
          <dt>Đơn, ghi chú, hội thoại, góp ý</dt>
          <dd>Giữ cả hai, xem chung</dd>
          <dt>Nhãn</dt>
          <dd>Giữ cả hai</dd>
          <dt>Số đơn, đã chi, tỷ lệ hoàn</dt>
          <dd>Tính lại cho cả nhóm</dd>
        </dl>
        <p className="hint">Không dữ liệu nào bị xóa. Muốn đổi tên sau khi gộp thì dùng "Sửa" ở hồ sơ.</p>
      </section>
      <ActionBar>
        <Button to={`/khach/${a.rootId}`}>Không gộp</Button>
        <Button
          variant="primary"
          disabled={survivor === null}
          onClick={() => {
            merge.reset();
            setConfirm(true);
          }}
        >
          {survivor === null ? "Chọn hồ sơ giữ lại" : `Gộp vào ${survivor.code}…`}
        </Button>
      </ActionBar>
      {survivor !== null && merged !== null && (
        <FormDialog
          open={confirm}
          title={`Gộp ${merged.code} vào ${survivor.code}?`}
          onClose={back}
          onSubmit={() => {
            void submit();
          }}
          submitLabel="Gộp"
          cancelLabel="Quay lại"
          busy={merge.pending}
        >
          <p>
            {`Sau khi gộp: hồ sơ, đơn, SĐT, địa chỉ của ${merged.fullName} hiện chung ở hồ sơ ${survivor.fullName}; chỉ số tính lại cho cả nhóm. Không dữ liệu nào bị xóa.`}
          </p>
          <p className="small muted">
            {`Hoàn tác được tới ${dateText(undoDeadline(new Date(now).toISOString()))} nếu chưa có lần gộp nào khác chạm hai hồ sơ này.`}
          </p>
          {merge.message !== null && <Notice tone="err">{merge.message}</Notice>}
        </FormDialog>
      )}
    </>
  );
}

export function MergeView() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const voi = params.get("voi");
  const byStaff = params.get("theo") === "staff";
  const perms = usePerms();
  const q = useCustomer(id);
  const canMerge = perms.can("customer.merge");
  if (q.isError) {
    return (
      <ErrorState
        error={q.error}
        onRetry={() => {
          void q.refetch();
        }}
      />
    );
  }
  const a = q.data;
  if (a === undefined) return <LoadingState active label="Đang tải hồ sơ khách" kind="lines" />;

  return (
    <div className="k-page">
      <Stack gap="lg">
        <PageHeader
          title="Gộp hai khách"
          crumbs={[
            { label: "Khách hàng", to: "/khach" },
            { label: a.code, to: `/khach/${a.rootId}` },
            { label: "Gộp" },
          ]}
          meta="Gộp không dời đơn hay hội thoại: hai hồ sơ thành một nhóm, xem chung một chỗ. Hoàn tác được trong 30 ngày."
        />
        {canMerge && (
          <div className="stack">
            {voi === null ? (
              <PickOther
                c={a}
                onPick={(other, staff) => {
                  setParams(staff ? { voi: other, theo: "staff" } : { voi: other });
                }}
              />
            ) : (
              <Compare key={voi} a={a} otherId={voi} byStaff={byStaff} />
            )}
          </div>
        )}
        <MergeHistory customer={a} canMerge={canMerge} />
      </Stack>
    </div>
  );
}
