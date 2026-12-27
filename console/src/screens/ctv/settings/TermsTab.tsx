// Tab Điều khoản: các phiên bản, soạn bản mới (lưu nháp), phát hành. Phát hành rồi không sửa được.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Eye, FilePlus2, FileText, Plus, Send } from "lucide-react";
import {
  createAffiliateTerms,
  listAffiliateTerms,
  publishAffiliateTerms,
  type AffiliateTerms,
  type CreateTermsRequest,
} from "../../../api";
import { ApiError, unwrap } from "../../../app/errors";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyBlock,
  ErrorBlock,
  INPUT,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  formatDate,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
} from "../../../shared/khung";
import { TERMS_TEXT, termsState, todayVN, validateTerms } from "./settingsRules";
import { useSettingsWrite } from "./useSettingsWrite";

export function TermsTab() {
  const { can } = usePerms();
  const manage = can("affiliate.settings.manage");
  const terms = useQuery({ queryKey: queryKey("affiliate", "terms"), queryFn: () => unwrap(listAffiliateTerms()) });
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<AffiliateTerms | null>(null);
  const [publishing, setPublishing] = useState<AffiliateTerms | null>(null);

  if (terms.data === undefined || terms.isError) {
    return terms.isError ? (
      <ErrorBlock error={terms.error} what="điều khoản" onRetry={() => void terms.refetch()} />
    ) : (
      <Section title="Điều khoản" outer="max-w-3xl">
        <LoadingLines n={6} />
      </Section>
    );
  }
  const { items, currentId } = terms.data;
  const add = manage && (
    <Button
      className="h-10 max-md:h-11"
      onClick={() => {
        setAdding(true);
      }}
    >
      <Plus /> Soạn bản mới
    </Button>
  );

  return (
    <>
      <Card className="max-w-3xl gap-0 py-0">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <p className="mr-auto min-w-0 text-foreground-mid">CTV chấp nhận bản Đang dùng thì mới được chi.</p>
          {add}
        </div>
        {items.length === 0 ? (
          <EmptyBlock icon={FileText} title="Chưa có điều khoản nào" text="Soạn nháp, đọc lại rồi phát hành." />
        ) : (
          <ul className="divide-y">
            {items.map((t) => {
              const state = termsState(t, currentId);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-semibold break-words">{t.title}</p>
                    <p className="text-xs text-foreground-mid tabular-nums">
                      Phiên bản {t.version} ·{" "}
                      {t.publishedAt === undefined
                        ? `soạn ${formatDate(t.createdAt)}`
                        : `phát hành ${formatDate(t.publishedAt)}`}
                    </p>
                  </div>
                  <StatusBadge hue={state === "current" ? "green" : state === "draft" ? "amber" : "gray"}>
                    {TERMS_TEXT[state]}
                  </StatusBadge>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-md:h-9"
                      onClick={() => {
                        setViewing(t);
                      }}
                    >
                      <Eye /> Xem
                    </Button>
                    {state === "draft" && manage && (
                      <Button
                        size="sm"
                        className="max-md:h-9"
                        disabled={terms.isFetching}
                        onClick={() => {
                          setPublishing(t);
                        }}
                      >
                        <Send /> Phát hành
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {adding && (
        <TermsForm
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
      {viewing !== null && (
        <Popup
          icon={FileText}
          size="lg"
          title={viewing.title}
          text={`Phiên bản ${viewing.version}`}
          onClose={() => {
            setViewing(null);
          }}
        >
          <PopupBody>
            <p className="break-words whitespace-pre-wrap">{viewing.body}</p>
          </PopupBody>
          <PopupFooter
            cancel="Đóng"
            onCancel={() => {
              setViewing(null);
            }}
          />
        </Popup>
      )}
      {publishing !== null && (
        <PublishPopup
          terms={publishing}
          onClose={() => {
            setPublishing(null);
          }}
        />
      )}
    </>
  );
}

function PublishPopup({ terms, onClose }: { terms: AffiliateTerms; onClose: () => void }) {
  const write = useSettingsWrite(
    (key, id: string) => unwrap(publishAffiliateTerms({ path: { id }, headers: { "Idempotency-Key": key } })),
    { done: "Đã phát hành điều khoản", failed: "Chưa phát hành được" },
  );
  return (
    <Popup
      icon={Send}
      tone="warning"
      title="Phát hành điều khoản?"
      text={`${terms.title} · phiên bản ${terms.version}`}
      busy={write.busy}
      onClose={onClose}
    >
      <PopupBody className="gap-2">
        <p className="font-semibold">Mọi CTV phải chấp nhận lại bản này.</p>
        <p>Ai chưa chấp nhận thì kỳ chi sau bị chặn.</p>
        <p className="text-foreground-mid">Phát hành rồi không sửa được.</p>
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Phát hành"
        icon={Send}
        busy={write.busy}
        onCancel={onClose}
        onConfirm={() =>
          void write.run(terms.id).then((ok) => {
            if (ok) onClose();
          })
        }
      />
    </Popup>
  );
}

/** Các ý một bản điều khoản cần có (plan việc 6, việc 11). */
const TERMS_HINT = [
  "Ai được tham gia, đơn nào được tính, tỷ lệ, ngày duyệt, ngày trả.",
  "CTV mua hàng thì đơn đó không được hoa hồng, kể cả mua qua mã của CTV khác.",
  "Đơn có thể bị giữ để kiểm tra trước khi tính hoa hồng.",
  "Mỗi CCCD chỉ dùng cho một tài khoản CTV.",
].join("\n");

function TermsForm({ onClose }: { onClose: () => void }) {
  const [start] = useState(() => ({ version: todayVN(), title: "", body: "" }));
  const [draft, setDraft] = useState(start);
  const [tried, setTried] = useState(false);
  const leave = useLeaveGuard("Điều khoản");
  leave.setDirty(JSON.stringify(draft) !== JSON.stringify(start));
  useLeaveBlock(leave);
  // Lỗi trùng phiên bản chỉ đúng với số đã gửi.
  const [sent, setSent] = useState("");
  const [taken, setTaken] = useState(false);
  const write = useSettingsWrite(
    async (key, body: CreateTermsRequest) => {
      try {
        return await unwrap(createAffiliateTerms({ body, headers: { "Idempotency-Key": key } }));
      } catch (e) {
        if (e instanceof ApiError && e.code === "terms_exists") setTaken(true);
        throw e;
      }
    },
    { done: "Đã lưu nháp điều khoản", failed: "Chưa lưu được điều khoản" },
  );
  const busy = write.busy;
  const errors = validateTerms(draft);
  const shown = tried ? errors : {};
  const set = (patch: Partial<CreateTermsRequest>) => {
    write.reset();
    setDraft((d) => ({ ...d, ...patch }));
  };
  const close = () => {
    leave.guard(onClose);
  };
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    setSent(draft.version.trim());
    setTaken(false);
    const body = { version: draft.version.trim(), title: draft.title.trim(), body: draft.body.trim() };
    if (await write.run(body)) {
      leave.setDirty(false);
      onClose();
    }
  };
  const versionError =
    taken && draft.version.trim() === sent ? "Phiên bản này đã có. Thêm số sau, VD: 2026-12-25.2" : shown.version;
  return (
    <>
      <Popup
        icon={FilePlus2}
        size="lg"
        title="Soạn điều khoản mới"
        text="Lưu nháp. Nháp chưa sửa lại được: đọc kỹ rồi mới lưu."
        busy={busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
            <Field className="gap-1.5" data-invalid={versionError !== undefined}>
              <FieldLabel htmlFor="dk-ban">Phiên bản *</FieldLabel>
              <Input
                id="dk-ban"
                autoComplete="off"
                className={`tabular-nums ${INPUT}`}
                maxLength={13}
                placeholder="VD: 2026-12-25"
                disabled={busy}
                aria-invalid={versionError !== undefined}
                value={draft.version}
                onChange={(e) => {
                  set({ version: e.target.value });
                }}
              />
              {versionError !== undefined && <FieldError>{versionError}</FieldError>}
            </Field>
            <Field className="gap-1.5" data-invalid={shown.title !== undefined}>
              <FieldLabel htmlFor="dk-ten">Tiêu đề *</FieldLabel>
              <Input
                id="dk-ten"
                autoComplete="off"
                className={INPUT}
                maxLength={160}
                placeholder="VD: Điều khoản cộng tác viên ELIMAZ"
                disabled={busy}
                aria-invalid={shown.title !== undefined}
                value={draft.title}
                onChange={(e) => {
                  set({ title: e.target.value });
                }}
              />
              {shown.title !== undefined && <FieldError>{shown.title}</FieldError>}
            </Field>
          </div>
          <Field className="gap-1.5" data-invalid={shown.body !== undefined}>
            <FieldLabel htmlFor="dk-noi-dung">Nội dung *</FieldLabel>
            <Textarea
              id="dk-noi-dung"
              className="min-h-64"
              maxLength={50000}
              placeholder={TERMS_HINT}
              disabled={busy}
              aria-invalid={shown.body !== undefined}
              value={draft.body}
              onChange={(e) => {
                set({ body: e.target.value });
              }}
            />
            {shown.body !== undefined && <FieldError>{shown.body}</FieldError>}
          </Field>
          {write.message !== null && !taken && <PopupError>{write.message}</PopupError>}
        </PopupBody>
        <PopupFooter confirm="Lưu nháp" busy={busy} onCancel={close} onConfirm={() => void save()} />
      </Popup>
      {leave.ask}
    </>
  );
}
