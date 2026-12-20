// Gộp hai khách ngay trong khung hồ sơ (thay trang /khach/:id/gop cũ). Giữ đúng luật của màn cũ (Task M2-11): hồ sơ thứ
// hai lấy từ gợi ý trùng SĐT (matchedBy "phone") hay nhân viên tự tìm ("staff"); bắt buộc chọn hồ sơ đại diện, không chọn
// sẵn; hỏi lại lần hai mới gửi mergeCustomer lên hồ sơ đại diện. Hệ thống không bao giờ tự gộp.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Search } from "lucide-react";
import { useState } from "react";
import { listCustomers, mergeCustomer, type Customer, type MergeCandidate, type MergeCustomerRequest } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "cn";
import { ConfirmDialog, ErrorBlock, LoadingLines, Money, Num, OneLine, Section, formatDate } from "../../shared/khung";
import { CUSTOMER_TOPIC, headers, reloadCustomers, useCustomer } from "./customerData";

interface MergeReq {
  survivorId: string;
  body: MergeCustomerRequest;
}

const sendMerge = (key: string, r: MergeReq) =>
  unwrap(mergeCustomer({ path: { id: r.survivorId }, body: r.body, headers: headers(key) }));

export function MergePane({
  a,
  candidate,
  onCancel,
  onDone,
}: {
  a: Customer;
  /** Gợi ý trùng SĐT đã chọn; không có thì nhân viên tự tìm hồ sơ thứ hai. */
  candidate: MergeCandidate | undefined;
  onCancel: () => void;
  onDone: (survivorId: string) => void;
}) {
  const [otherId, setOtherId] = useState<string | null>(candidate?.rootId ?? null);
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
      <div className="flex min-w-0 items-center gap-2">
        <Button variant="ghost" size="icon" className="size-ctl" aria-label="Quay lại hồ sơ" onClick={onCancel}>
          <ArrowLeft />
        </Button>
        <h2 className="min-w-0 flex-1 text-xl font-semibold">Gộp khách</h2>
      </div>
      {otherId === null ? (
        <PickOther a={a} onPick={setOtherId} />
      ) : (
        <Compare
          a={a}
          otherId={otherId}
          matchedBy={candidate?.rootId === otherId ? "phone" : "staff"}
          onBack={
            candidate === undefined
              ? () => {
                  setOtherId(null);
                }
              : onCancel
          }
          onDone={onDone}
        />
      )}
    </div>
  );
}

function PickOther({ a, onPick }: { a: Customer; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const term = q.trim();
  const found = useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "merge-search", term),
    enabled: term.length >= 2,
    queryFn: () => unwrap(listCustomers({ query: { q: term, limit: 10 } })),
  });
  const mine = new Set([a.rootId, ...a.memberIds]);
  const rows = (found.data?.items ?? []).filter((r) => !mine.has(r.id));
  return (
    <Section title={`Chọn hồ sơ để gộp với ${a.code}`}>
      <div className="flex min-w-0 flex-col gap-3">
        <InputGroup className="h-ctl">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Tìm hồ sơ thứ hai"
            placeholder="Mã KH, SĐT hoặc tên"
            maxLength={100}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
            }}
          />
        </InputGroup>
        {term.length < 2 && <p className="text-sm text-muted-foreground">Gõ ít nhất 2 ký tự để tìm.</p>}
        {found.isFetching && rows.length === 0 && <LoadingLines rows={3} />}
        {found.isError && <ErrorBlock what="danh sách khách" onRetry={() => void found.refetch()} />}
        {found.isSuccess && rows.length === 0 && (
          <p className="text-sm text-muted-foreground">Không thấy hồ sơ nào khác khớp.</p>
        )}
        <ul className="flex min-w-0 flex-col divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex min-w-0 items-center gap-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <OneLine text={r.fullName} className="font-medium" />
                <span className="text-xs text-muted-foreground">
                  {r.code} · {r.stats.orderCount} đơn
                </span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onPick(r.id);
                }}
              >
                Chọn
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

function Compare({
  a,
  otherId,
  matchedBy,
  onBack,
  onDone,
}: {
  a: Customer;
  otherId: string;
  matchedBy: MergeCustomerRequest["matchedBy"];
  onBack: () => void;
  onDone: (survivorId: string) => void;
}) {
  const qc = useQueryClient();
  const other = useCustomer(otherId);
  const [keep, setKeep] = useState("");
  const [asking, setAsking] = useState(false);
  const merge = useWriteAction(sendMerge);
  if (other.isPending) return <LoadingLines rows={6} />;
  if (other.isError) return <ErrorBlock what="hồ sơ thứ hai" onRetry={() => void other.refetch()} />;
  const b = other.data;
  const survivor = keep === a.rootId ? a : keep === b.rootId ? b : null;
  const merged = survivor === null ? null : survivor === a ? b : a;
  const confirm = async () => {
    if (survivor === null || merged === null) return;
    const r = await merge.run({ survivorId: survivor.rootId, body: { mergedId: merged.rootId, matchedBy } });
    if (r.ok) {
      setAsking(false);
      reloadCustomers(qc);
      onDone(survivor.rootId);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Chọn hồ sơ giữ lại làm đại diện. Đơn, SĐT, địa chỉ, nhãn, ghi chú của cả hai hồ sơ đều giữ, hiện chung ở hồ sơ
        đại diện. Hoàn tác được trong 30 ngày.
      </p>
      <RadioGroup
        value={keep}
        onValueChange={setKeep}
        aria-label="Hồ sơ đại diện"
        className="grid gap-3 @2xl:grid-cols-2"
      >
        {[a, b].map((c) => (
          <Label
            key={c.rootId}
            htmlFor={`giu-${c.rootId}`}
            className={cn(
              "flex min-w-0 cursor-pointer flex-col items-stretch gap-2 rounded-lg border bg-card p-4 font-normal",
              keep === c.rootId && "border-primary bg-primary-soft",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <RadioGroupItem id={`giu-${c.rootId}`} value={c.rootId} />
              <span className="text-sm font-medium">Giữ hồ sơ này</span>
            </span>
            <span className="text-base font-semibold wrap-anywhere">{c.fullName}</span>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Mã</dt>
              <dd className="font-mono">{c.code}</dd>
              <dt className="text-muted-foreground">SĐT</dt>
              <dd className="min-w-0 font-mono wrap-anywhere">
                {c.identities
                  .filter((i) => i.kind === "phone")
                  .map((i) => i.value)
                  .join(", ") || "—"}
              </dd>
              <dt className="text-muted-foreground">Đơn</dt>
              <dd>
                <Num value={c.stats.orderCount} /> · <Money value={c.stats.totalSpent} />
              </dd>
              <dt className="text-muted-foreground">Địa chỉ</dt>
              <dd>{c.addresses.length}</dd>
              <dt className="text-muted-foreground">Tạo lúc</dt>
              <dd>{formatDate(c.createdAt)}</dd>
            </dl>
          </Label>
        ))}
      </RadioGroup>
      {merge.message !== null && !asking && (
        <Alert variant="destructive">
          <AlertDescription>{merge.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" className="h-ctl" onClick={onBack}>
          Chọn hồ sơ khác
        </Button>
        <Button
          className="h-ctl"
          disabled={survivor === null || merge.pending}
          onClick={() => {
            setAsking(true);
          }}
        >
          {survivor === null ? "Chọn hồ sơ giữ lại" : `Gộp vào ${survivor.code}…`}
        </Button>
      </div>
      {survivor !== null && merged !== null && (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={`Gộp ${merged.code} vào ${survivor.code}?`}
          text={`Hồ sơ, đơn, SĐT, địa chỉ của ${merged.fullName} hiện chung ở hồ sơ ${survivor.fullName}; chỉ số tính lại cho cả nhóm. Không dữ liệu nào bị xóa.`}
          confirmLabel="Gộp"
          busy={merge.pending}
          error={merge.message ?? undefined}
          onConfirm={() => void confirm()}
        />
      )}
    </div>
  );
}
