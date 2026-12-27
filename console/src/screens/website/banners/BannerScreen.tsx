// Mục Banner của một website (docs/plan/website.md, việc 2): danh sách theo thứ tự trang chủ, ô soạn và xem trước. Sửa
// gì cũng vào bản nháp, bấm Lưu mới gửi cả danh sách.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Flame, ImageIcon, LayoutGrid, Percent, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  getBanners,
  previewBanners,
  saveBanners,
  type HomeBanner,
  type HomeBannerKind,
  type HomeBannerList,
  type SaveBannersRequest,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FieldSet } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  FormDialog,
  LoadingLines,
  Popup,
  PopupFooter,
  Section,
  StatusBadge,
  TEXT_CONFLICT_NOT_LOADED,
  failToast,
  formatDateTime,
  isConflict,
  thumbSrc,
  useDebounced,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
  type Hue,
} from "../../../shared/khung";
import { ConflictPopup } from "../ConflictPopup";
import { useCovers } from "../ProductPicker";
import { SaveBar } from "../SaveBar";
import { useListDraft } from "../useListDraft";
import { useWide } from "../useWide";
import { windowText } from "../WindowFields";
import type { BlockProps } from "../WebsiteShell";
import { BannerForm, type KnownProduct } from "./BannerForm";
import { BannerPreview } from "./BannerPreview";
import {
  HIDDEN_TEXT,
  KINDS,
  KIND_LONG,
  KIND_TEXT,
  MAX_BANNERS,
  THEME_TEXT,
  autoText,
  bannerErrors,
  blockReason,
  moveBanner,
  newBanner,
  sameBanners,
  toRequest,
} from "./bannerRules";
import { useBannerImages } from "./useBannerImages";

const ICON = { campaign: Percent, trending: Flame, new: Sparkles, category: LayoutGrid, image: ImageIcon } as const;
interface RowStatus {
  hue: Hue;
  text: string;
  /** Vì sao ẩn, còn thiếu gì. */
  why?: string | undefined;
}
const same = (a: HomeBanner, b: HomeBanner) => sameBanners([a], [b]);

export function BannerScreen({ site }: BlockProps) {
  const key = queryKey("content.banners", site.id);
  const list = useQuery({
    queryKey: key,
    queryFn: () => unwrap(getBanners()),
    // Ảnh đang xử lý: hỏi lại tới khi xong.
    refetchInterval: (q) =>
      q.state.data?.images.some((i) => ["awaiting_upload", "uploaded", "processing"].includes(i.status)) === true
        ? 4000
        : false,
  });
  const { can, loaded } = usePerms();
  if (list.data === undefined || !loaded) {
    return list.isError ? (
      <ErrorBlock error={list.error} what="banner" onRetry={() => void list.refetch()} />
    ) : (
      <LoadingLines n={9} />
    );
  }
  return (
    <Editor
      data={list.data}
      queryKeyOf={key}
      reload={async () => (await list.refetch()).data}
      canEdit={can("content.manage")}
      canPick={can("catalog.read")}
      canUpload={can("files.upload")}
    />
  );
}

function Editor({
  data,
  queryKeyOf: key,
  reload,
  canEdit,
  canPick,
  canUpload,
}: {
  data: HomeBannerList;
  queryKeyOf: readonly unknown[];
  reload: () => Promise<HomeBannerList | undefined>;
  canEdit: boolean;
  canPick: boolean;
  canUpload: boolean;
}) {
  const qc = useQueryClient();
  const wide = useWide();
  const draft = useListDraft({ revision: data.revision, items: data.banners }, same);
  const images = useBannerImages(data.images);
  const [selected, setSelected] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [found, setFound] = useState<ReadonlyMap<string, KnownProduct>>(new Map());
  const save = useWriteAction((k, body: SaveBannersRequest) =>
    unwrap(saveBanners({ body, headers: { "Idempotency-Key": k } })),
  );
  const leave = useLeaveGuard("Banner", "Bỏ các thay đổi chưa lưu?", {
    text: "Banner vừa sửa mà chưa bấm Lưu sẽ mất",
    leave: "Bỏ thay đổi",
  });
  useLeaveBlock(leave);
  useEffect(() => {
    leave.setDirty(draft.dirty);
  });

  const items = draft.items;
  // Lý do ẩn do máy chủ tính; banner chưa đủ ô bắt buộc thì chưa gửi được.
  const sendable = toRequest(items.map(images.ready).filter((b) => Object.keys(bannerErrors(b)).length === 0)).slice(
    0,
    MAX_BANNERS,
  );
  const asked = useDebounced(JSON.stringify(sendable), 400);
  const preview = useQuery({
    queryKey: queryKey("content.banners", "preview", asked),
    enabled: draft.dirty && asked === JSON.stringify(sendable) && sendable.length > 0,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(previewBanners({ body: { banners: sendable } })),
  });
  const statuses = draft.dirty ? preview.data?.statuses : data.statuses;

  const pinned = [...data.products, ...found.values()];
  const covers = useCovers(
    items
      .flatMap((b) => (b.kind === "image" ? (b.linkKind === "product" ? [b.linkId] : []) : (b.productIds ?? [])))
      .flatMap((id) => pinned.find((p) => p.id === id)?.code ?? []),
    canPick,
  );
  const product = (id: string): KnownProduct | undefined => {
    const p = pinned.find((x) => x.id === id);
    return p && { id: p.id, code: p.code, name: p.name, cover: covers.get(p.code) ?? found.get(id)?.cover };
  };
  const nameOf = (b: HomeBanner) =>
    b.kind === "campaign"
      ? data.campaigns.find((c) => c.id === b.campaignId)?.name
      : b.kind === "category"
        ? data.categories.find((c) => c.id === b.categoryId)?.name
        : undefined;
  const titleOf = (b: HomeBanner) => {
    const own = b.kind === "image" ? b.alt : b.title;
    if (own !== undefined && own.trim() !== "") return own;
    return b.kind === "image" ? "Ảnh chưa có mô tả" : autoText(b, nameOf(b)).title;
  };
  const line = (b: HomeBanner): RowStatus => {
    const [d, m] = [images.image(b, "desktop"), images.image(b, "mobile")];
    if (b.kind === "image") {
      if (d?.phase === "uploading" || m?.phase === "uploading") return { hue: "blue", text: "Đang tải ảnh lên" };
      if (d?.phase === "rejected" || m?.phase === "rejected") return { hue: "red", text: "Ảnh bị từ chối" };
      if (d?.phase === "processing" || m?.phase === "processing") return { hue: "blue", text: "Đang xử lý ảnh" };
    }
    const lack = Object.values(bannerErrors(b))[0];
    if (lack !== undefined) return { hue: "amber", text: "Chưa đủ", why: lack };
    const s = statuses?.find((x) => x.id === b.id);
    if (s === undefined) return { hue: "gray", text: preview.isError ? "Chưa kiểm được" : "Đang kiểm" };
    return s.shown
      ? { hue: "green", text: "Đang hiện" }
      : { hue: "gray", text: "Đang ẩn", why: s.reason && HIDDEN_TEXT[s.reason] };
  };

  const current = items.find((b) => b.id === selected) ?? (wide ? items[0] : undefined);
  const change = (id: string, fn: (b: HomeBanner) => HomeBanner) => {
    draft.change((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));
  };
  const add = (kind: HomeBannerKind) => {
    const b = newBanner(kind, crypto.randomUUID());
    draft.change((xs) => [...xs, b]);
    setSelected(b.id);
  };
  // Cả lúc đọc lại bản mới để gộp cũng khóa: sửa lúc đó sẽ bị bản gộp đè mất.
  const [saving, setSaving] = useState(false);
  const reason = blockReason(items, images.image);
  const submit = async () => {
    const r = await save.run({ revision: draft.revision, banners: toRequest(items.map(images.ready)) });
    if (r.ok) {
      qc.setQueryData(key, r.data);
      draft.reset();
      toast.success("Đã lưu banner");
      return;
    }
    if (!isConflict(r.error)) {
      failToast("Chưa lưu được banner", r.error);
      return;
    }
    const fresh = await reload();
    if (fresh === undefined || fresh.revision === draft.revision) failToast("Chưa lưu", TEXT_CONFLICT_NOT_LOADED);
    else if (draft.merge({ revision: fresh.revision, items: fresh.banners }))
      toast.info(`${fresh.updatedByName ?? "Người khác"} vừa lưu banner`, {
        description: "Đã gộp với phần bạn đang sửa. Kiểm lại rồi bấm Lưu.",
        duration: 10_000,
      });
  };

  const editor = (b: HomeBanner) => (
    <div className="flex min-w-0 flex-col gap-4">
      <Section title="Xem trước">
        <BannerPreview
          banner={b}
          images={images}
          campaign={data.campaigns.find((c) => c.id === b.campaignId)}
          name={nameOf(b)}
          pins={(b.productIds ?? []).map((id) => product(id)?.cover)}
        />
      </Section>
      {canEdit && (
        <FieldSet disabled={saving} className="min-w-0">
          <BannerForm
            key={b.id}
            banner={b}
            data={data}
            images={images}
            product={product}
            canPick={canPick}
            canUpload={canUpload}
            onChange={(fn) => {
              change(b.id, fn);
            }}
            onProduct={(p) => {
              setFound((m) => new Map(m).set(p.id, { id: p.id, code: p.code, name: p.name, cover: thumbSrc(p.cover) }));
            }}
          />
        </FieldSet>
      )}
    </div>
  );
  const gone = items.find((b) => b.id === removing);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mr-auto text-small text-muted-foreground tabular-nums">
          {items.length}/{MAX_BANNERS} banner
          {data.updatedAt !== undefined &&
            ` · ${data.updatedByName ?? "Nhân viên cũ"} lưu ${formatDateTime(data.updatedAt)}`}
        </p>
        {canEdit && items.length > 0 && <AddButton full={items.length >= MAX_BANNERS} busy={saving} onAdd={add} />}
      </div>
      {items.length === 0 ? (
        <EmptyBlock
          icon={ImageIcon}
          title="Chưa có banner"
          {...(canEdit ? { action: <AddButton full={false} busy={saving} onAdd={add} /> } : {})}
        />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
          <ol className="flex min-w-0 flex-col gap-2">
            {items.map((b, i) => (
              <Row
                key={b.id}
                banner={b}
                index={i}
                last={i === items.length - 1}
                title={titleOf(b)}
                status={line(b)}
                src={b.kind === "image" ? images.image(b, "desktop")?.url : product(b.productIds?.[0] ?? "")?.cover}
                active={wide && b.id === current?.id}
                canEdit={canEdit}
                busy={saving}
                onOpen={() => {
                  setSelected(b.id);
                }}
                onToggle={(enabled) => {
                  change(b.id, (x) => ({ ...x, enabled }));
                }}
                onMove={(dir) => {
                  draft.change((xs) => moveBanner(xs, i, dir));
                }}
                onRemove={() => {
                  setRemoving(b.id);
                }}
              />
            ))}
          </ol>
          {wide && current !== undefined && editor(current)}
        </div>
      )}
      {draft.dirty && (
        <SaveBar
          reason={reason}
          busy={saving}
          onCancel={() => {
            leave.guard(draft.reset);
          }}
          onSave={() => {
            setSaving(true);
            void submit().finally(() => {
              setSaving(false);
            });
          }}
        />
      )}

      {!wide && current !== undefined && (
        <FormDialog
          title={KIND_TEXT[current.kind]}
          text="Sửa một banner"
          onClose={() => {
            setSelected(null);
          }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">{editor(current)}</div>
          <div className="shrink-0 border-t bg-card px-4 py-3 md:px-6">
            <Button
              className="h-10 w-full max-md:h-11"
              onClick={() => {
                setSelected(null);
              }}
            >
              {draft.dirty ? "Xong, về danh sách để lưu" : "Về danh sách"}
            </Button>
          </div>
        </FormDialog>
      )}
      {gone !== undefined && (
        <Popup
          icon={Trash2}
          tone="danger"
          title="Xóa banner này?"
          text={`"${titleOf(gone)}" sẽ rời danh sách. Bấm Lưu thì mới xóa thật.`}
          onClose={() => {
            setRemoving(null);
          }}
        >
          <PopupFooter
            confirm="Xóa banner"
            danger
            onCancel={() => {
              setRemoving(null);
            }}
            onConfirm={() => {
              draft.change((xs) => xs.filter((x) => x.id !== gone.id));
              setRemoving(null);
            }}
          />
        </Popup>
      )}
      {draft.conflicts.length > 0 && (
        <ConflictPopup
          what="banner"
          who={data.updatedByName}
          conflicts={draft.conflicts}
          nameOf={titleOf}
          factsOf={(b) => ({
            Loại: KIND_LONG[b.kind],
            "Tiêu đề": b.kind === "image" ? (b.alt ?? "") : (b.title ?? ""),
            "Trạng thái": b.enabled ? "Bật" : "Tắt",
            "Khung giờ": windowText(b),
            "Chữ nhỏ": b.kicker ?? "",
            "Chữ trên nút": b.cta ?? "",
            "Màu nền": THEME_TEXT[b.theme ?? "auto"],
            "Chiến dịch, danh mục": nameOf(b) ?? "",
            "Sản phẩm ghim": (b.productIds ?? []).map((id) => product(id)?.name ?? "không còn bán").join(", "),
            "Ảnh máy tính": b.imageDesktop === undefined ? "" : `Ảnh …${b.imageDesktop.slice(-4)}`,
            "Ảnh điện thoại": b.imageMobile === undefined ? "" : `Ảnh …${b.imageMobile.slice(-4)}`,
            "Bấm vào sẽ tới":
              `${b.linkKind ?? ""} ${b.linkId === undefined ? "" : (product(b.linkId)?.name ?? data.categories.find((c) => c.id === b.linkId)?.name ?? data.campaigns.find((c) => c.id === b.linkId)?.name ?? "")}`.trim(),
          })}
          onDone={(picks) => {
            draft.resolve(picks);
            toast.info("Đã gộp. Kiểm lại rồi bấm Lưu.");
          }}
          onClose={draft.cancelMerge}
        />
      )}
      {leave.ask}
    </div>
  );
}

function AddButton({ full, busy, onAdd }: { full: boolean; busy: boolean; onAdd: (k: HomeBannerKind) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="h-10 px-4 max-md:h-11" disabled={full || busy}>
          <Plus /> {full ? `Đã đủ ${String(MAX_BANNERS)} banner` : "Thêm banner"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {KINDS.map((k) => {
          const Icon = ICON[k];
          return (
            <DropdownMenuItem
              key={k}
              className="max-md:min-h-11"
              onSelect={() => {
                onAdd(k);
              }}
            >
              <Icon /> {KIND_LONG[k]}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Row({
  banner: b,
  index,
  last,
  title,
  status,
  src,
  active,
  canEdit,
  busy,
  onOpen,
  onToggle,
  onMove,
  onRemove,
}: {
  banner: HomeBanner;
  index: number;
  last: boolean;
  title: string;
  status: RowStatus;
  src: string | undefined;
  active: boolean;
  canEdit: boolean;
  busy: boolean;
  onOpen: () => void;
  onToggle: (v: boolean) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const Icon = ICON[b.kind];
  const n = String(index + 1);
  return (
    <li className={cn("rounded-xl border bg-card", active && "border-primary ring-1 ring-primary")}>
      <Button
        variant="ghost"
        aria-pressed={active}
        className="h-auto w-full items-start justify-start gap-3 rounded-xl p-3 text-left font-normal whitespace-normal"
        onClick={onOpen}
      >
        <span className="grid h-12 w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
          {src === undefined ? (
            <Icon className="size-5" aria-hidden />
          ) : (
            <img src={src} alt="" className="size-full object-cover object-top" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span className="line-clamp-2 font-semibold break-words">{title}</span>
          <span className="text-xs text-muted-foreground">
            {KIND_TEXT[b.kind]} · {windowText(b)}
          </span>
          <StatusBadge hue={status.hue}>{status.text}</StatusBadge>
          {status.why !== undefined && <span className="text-xs text-foreground-mid">{status.why}</span>}
        </span>
      </Button>
      {canEdit && (
        <div className="flex items-center gap-1 border-t px-3 py-1.5">
          <Switch
            aria-label={`Bật banner ${n}`}
            checked={b.enabled}
            disabled={busy}
            onCheckedChange={onToggle}
            className="mr-auto"
          />
          <Button
            variant="ghost"
            size="icon-lg"
            className="max-md:size-11"
            aria-label={`Đưa banner ${n} lên`}
            disabled={busy || index === 0}
            onClick={() => {
              onMove(-1);
            }}
          >
            <ArrowUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            className="max-md:size-11"
            aria-label={`Đưa banner ${n} xuống`}
            disabled={busy || last}
            onClick={() => {
              onMove(1);
            }}
          >
            <ArrowDown />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            className="max-md:size-11"
            aria-label={`Xóa banner ${n}`}
            disabled={busy}
            onClick={onRemove}
          >
            <Trash2 />
          </Button>
        </div>
      )}
    </li>
  );
}
