// Popup thêm, sửa một mẫu trả lời: tên gọi tắt, tên, áp cho, nội dung có nút chèn từ khóa, xem trước.
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { MessageSquarePlus, Plus } from "lucide-react";
import { toast } from "sonner";
import { createReplyTemplate, updateReplyTemplate, type Grant, type ReplyTemplate } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  INPUT,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  PopupReload,
  isConflict,
} from "../../shared/khung";
import { templatesKey, useChannels, useTemplates } from "./TemplateTable";
import {
  TEMPLATE_BODY_MAX,
  canManageTemplate,
  counter,
  previewTemplate,
  shortcutError,
  templateBodyError,
  templatePatch,
  templateTitleError,
  type TemplateDraft,
} from "./kenhRules";
import { TemplateImages, useTemplateImages } from "./TemplateImages";

type TemplateText = Omit<TemplateDraft, "imageFileIds">;

const ALL = "all";
const KEYWORDS = [
  { name: "ten_khach", label: "Tên khách" },
  { name: "ma_don", label: "Mã đơn" },
  { name: "ma_van_don", label: "Mã vận đơn" },
];

export function TemplateDialog({
  template,
  grants,
  onClose,
}: {
  /** Không có: mẫu mới. */
  template: ReplyTemplate | undefined;
  grants: readonly Grant[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const channels = useChannels();
  const others = (useTemplates().data?.items ?? []).filter((t) => t.id !== template?.id).map((t) => t.shortcut);
  const pages = (channels.data?.items ?? []).filter((p) => canManageTemplate(grants, p.id));
  const common = canManageTemplate(grants, undefined);
  // Bản lúc mở popup: PATCH so với nó để chỉ gửi trường người dùng đổi.
  const [base] = useState(() =>
    template === undefined
      ? undefined
      : {
          shortcut: template.shortcut,
          title: template.title,
          body: template.body,
          pageId: template.pageId ?? "",
          imageFileIds: (template.images ?? []).map((x) => x.fileId),
          version: template.version,
        },
  );
  const [draft, setDraft] = useState<TemplateText>(base ?? { shortcut: "", title: "", body: "", pageId: "" });
  const images = useTemplateImages(template?.images ?? []);
  const [tried, setTried] = useState(false);
  /** Tên gọi tắt máy chủ vừa báo trùng. */
  const [taken, setTaken] = useState<string>();
  const body = useRef<HTMLTextAreaElement>(null);
  // Không được tạo mẫu chung thì mặc định là trang đầu tiên được sửa.
  const pageId = draft.pageId !== "" || common ? draft.pageId : (pages[0]?.id ?? "");
  const next: TemplateDraft = { ...draft, pageId, imageFileIds: images.fileIds };
  const opened = base ?? { shortcut: "", title: "", body: "", pageId: "" };
  const dirty =
    (["shortcut", "title", "body", "pageId"] as const).some((k) => draft[k] !== opened[k]) ||
    images.items.length !== (base?.imageFileIds.length ?? 0) ||
    images.fileIds.join() !== (base?.imageFileIds ?? []).join();

  const create = useWriteAction((key, b: TemplateDraft) =>
    unwrap(
      createReplyTemplate({
        body: {
          shortcut: b.shortcut.trim().toLowerCase(),
          title: b.title.trim(),
          body: b.body,
          ...(b.pageId === "" ? {} : { pageId: b.pageId }),
          ...(b.imageFileIds.length === 0 ? {} : { imageFileIds: [...b.imageFileIds] }),
        },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const update = useWriteAction((key, b: { id: string; patch: NonNullable<ReturnType<typeof templatePatch>> }) =>
    unwrap(updateReplyTemplate({ path: { id: b.id }, body: b.patch, headers: { "Idempotency-Key": key } })),
  );
  const pending = create.pending || update.pending;
  const write = template === undefined ? create : update;
  const conflict = isConflict(write.error);
  const duplicate = write.error instanceof ApiError && write.error.code === "already_exists";

  const shortcutProblem =
    taken !== undefined && taken === next.shortcut.trim().toLowerCase()
      ? "Tên gọi tắt này đã có."
      : shortcutError(next.shortcut, others);
  const titleProblem = templateTitleError(next.title);
  const bodyProblem = templateBodyError(next.body);
  const pageProblem = !common && pageId === "" ? "Chọn trang áp dụng." : null;
  /** Chưa bấm Lưu thì chỉ báo ô đã gõ. */
  const shown = (value: string, problem: string | null) => (tried || value !== "" ? problem : null);
  const errors = {
    shortcut: shown(draft.shortcut, shortcutProblem),
    title: shown(draft.title, titleProblem),
    body: shown(draft.body, bodyProblem),
  };

  const set = (patch: Partial<TemplateText>) => {
    setDraft((d) => ({ ...d, ...patch }));
    create.reset();
    update.reset();
  };

  const insert = (name: string) => {
    const el = body.current;
    const start = el?.selectionStart ?? draft.body.length;
    const end = el?.selectionEnd ?? start;
    const piece = `{${name}}`;
    set({ body: draft.body.slice(0, start) + piece + draft.body.slice(end) });
    setTimeout(() => {
      el?.focus();
      el?.setSelectionRange(start + piece.length, start + piece.length);
    });
  };

  const saved = async (message: string) => {
    toast.success(message);
    await qc.invalidateQueries({ queryKey: templatesKey });
    onClose();
  };

  const save = async () => {
    setTried(true);
    if ([shortcutProblem, titleProblem, bodyProblem, pageProblem].some((p) => p !== null)) return;
    let failed: unknown;
    if (template === undefined || base === undefined) {
      const r = await create.run(next);
      if (r.ok) return saved("Đã thêm mẫu trả lời");
      failed = r.error;
    } else {
      const patch = templatePatch(base, next);
      if (patch === null) {
        onClose();
        return;
      }
      const r = await update.run({ id: template.id, patch });
      if (r.ok) return saved("Đã lưu mẫu trả lời");
      failed = r.error;
    }
    if (failed instanceof ApiError && failed.code === "already_exists") {
      setTaken(next.shortcut.trim().toLowerCase());
    }
  };

  const options = [
    ...(common ? [{ id: ALL, name: "Mọi trang" }] : []),
    ...pages.map((p) => ({ id: p.id, name: p.name })),
  ];
  const count = counter(draft.body, TEMPLATE_BODY_MAX);

  return (
    <Popup
      icon={MessageSquarePlus}
      title={template === undefined ? "Thêm mẫu trả lời" : "Sửa mẫu trả lời"}
      text="Trong hộp chat gõ / rồi tên gọi tắt để chèn."
      size="md"
      busy={pending}
      dirty={dirty}
      onClose={onClose}
    >
      <PopupBody>
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
          <Field className="gap-1.5" data-invalid={errors.shortcut !== null}>
            <FieldLabel htmlFor="mau-tat">Tên gọi tắt</FieldLabel>
            <InputGroup className={INPUT}>
              <InputGroupAddon>
                <InputGroupText>/</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id="mau-tat"
                placeholder="VD: gia"
                maxLength={32}
                autoCapitalize="none"
                disabled={pending}
                aria-invalid={errors.shortcut !== null}
                value={draft.shortcut}
                onChange={(e) => {
                  set({ shortcut: e.target.value.toLowerCase() });
                }}
              />
            </InputGroup>
            {errors.shortcut !== null && <FieldError>{errors.shortcut}</FieldError>}
          </Field>
          <Field className="gap-1.5" data-invalid={errors.title !== null}>
            <FieldLabel htmlFor="mau-ten">Tên mẫu</FieldLabel>
            <Input
              id="mau-ten"
              placeholder="VD: Báo giá"
              className={INPUT}
              disabled={pending}
              aria-invalid={errors.title !== null}
              value={draft.title}
              onChange={(e) => {
                set({ title: e.target.value });
              }}
            />
            {errors.title !== null && <FieldError>{errors.title}</FieldError>}
          </Field>
        </div>
        <div className="flex flex-col gap-1.5">
          <PickField
            label="Áp cho"
            empty="Chọn trang"
            value={pageId === "" ? (common ? ALL : "") : pageId}
            options={options}
            disabled={pending}
            onChange={(v) => {
              set({ pageId: v === ALL ? "" : v });
            }}
          />
          {channels.isError && <p className="text-xs text-destructive">Chưa tải được danh sách trang.</p>}
          {tried && pageProblem !== null && <FieldError>{pageProblem}</FieldError>}
        </div>
        <Field className="gap-1.5" data-invalid={errors.body !== null}>
          <FieldLabel htmlFor="mau-noi-dung">Nội dung</FieldLabel>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Chèn từ khóa">
            {KEYWORDS.map((k) => (
              <Button
                key={k.name}
                variant="outline"
                size="xs"
                className="rounded-full px-2.5 max-md:h-9"
                disabled={pending}
                onClick={() => {
                  insert(k.name);
                }}
              >
                <Plus /> {k.label}
              </Button>
            ))}
          </div>
          <Textarea
            ref={body}
            id="mau-noi-dung"
            placeholder="VD: Dạ chào {ten_khach}, mẫu này giá 350.000đ ạ"
            className="max-h-48 min-h-24 resize-none"
            disabled={pending}
            aria-invalid={errors.body !== null}
            value={draft.body}
            onChange={(e) => {
              set({ body: e.target.value });
            }}
          />
          <div className="flex items-start justify-between gap-3">
            <div>{errors.body !== null && <FieldError>{errors.body}</FieldError>}</div>
            <span className={cn("text-xs text-muted-foreground tabular-nums", count.over && "text-destructive")}>
              {count.text}
            </span>
          </div>
        </Field>
        {draft.body.trim() !== "" && (
          <div role="group" aria-label="Xem trước" className="flex flex-col gap-1.5">
            <span className="text-small font-semibold text-foreground-mid">Xem trước (dữ liệu mẫu)</span>
            <p className="rounded-lg bg-muted px-3 py-2 break-words whitespace-pre-wrap">
              {previewTemplate(draft.body, pages.find((p) => p.id === pageId)?.name ?? pages[0]?.name ?? "ELIMAZ")}
            </p>
          </div>
        )}
        <TemplateImages images={images} disabled={pending} />
        {write.message !== null && !duplicate && <PopupError>{write.message}</PopupError>}
        {conflict && (
          <PopupReload onReload={() => void qc.invalidateQueries({ queryKey: templatesKey })} onClose={onClose} />
        )}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={pending}
        disabled={conflict || images.blocked}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
