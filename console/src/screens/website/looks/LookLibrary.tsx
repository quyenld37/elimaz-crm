// Mục Bộ phối của một website (docs/plan/website.md, việc 3): các bộ ở trang chủ (đổi được thứ tự) và thư viện có tìm,
// phân trang. Sửa gì cũng vào bản nháp, bấm Lưu mới gửi cả danh sách.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Link2, Plus, Shirt, Trash2 } from "lucide-react";
import {
  getLooks,
  previewLooks,
  saveLooks,
  type Look,
  type LookList,
  type LookStatus,
  type SaveLooksRequest,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { copyCode } from "../../../shared/copyCode";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldSet } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import {
  EmptyBlock,
  ErrorBlock,
  FormDialog,
  LoadingLines,
  Pager,
  Popup,
  PopupFooter,
  SearchBox,
  Section,
  StatusBadge,
  formatCount,
  formatDateTime,
  thumbSrc,
  useDebounced,
  useLeaveBlock,
  useLeaveGuard,
  usePerms,
  type Hue,
} from "../../../shared/khung";
import { toast } from "sonner";
import { ConflictPopup } from "../ConflictPopup";
import { SaveBar } from "../SaveBar";
import { useListDraft } from "../useListDraft";
import { useListSave } from "../useListSave";
import { windowText } from "../WindowFields";
import type { BlockProps } from "../WebsiteShell";
import { LookEditor, type LookProduct } from "./LookEditor";
import {
  MAX_HOME,
  MAX_LOOKS,
  blockReason,
  canGoHome,
  hiddenText,
  isBlank,
  lookErrors,
  moveHome,
  newLook,
  photoUrl,
  same,
  searchLooks,
  setHome,
  toRequest,
} from "./lookRules";

const NO_PHOTO = "00000000-0000-0000-0000-000000000000";

export function LookLibrary({ site }: BlockProps) {
  const key = queryKey("content.looks", site.id);
  const list = useQuery({ queryKey: key, queryFn: () => unwrap(getLooks()) });
  const { can, loaded } = usePerms();
  if (list.data === undefined || !loaded) {
    return list.isError ? (
      <ErrorBlock error={list.error} what="bộ phối" onRetry={() => void list.refetch()} />
    ) : (
      <LoadingLines n={9} />
    );
  }
  return (
    <Library
      data={list.data}
      queryKeyOf={key}
      reload={async () => (await list.refetch()).data}
      domain={site.domain}
      canEdit={can("content.manage")}
      canPick={can("catalog.read")}
    />
  );
}

interface RowStatus {
  hue: Hue;
  text: string;
  /** Còn thiếu gì, vì sao ẩn. */
  why?: string;
}

function Library({
  data,
  queryKeyOf: key,
  reload,
  domain,
  canEdit,
  canPick,
}: {
  data: LookList;
  queryKeyOf: readonly unknown[];
  reload: () => Promise<LookList | undefined>;
  domain: string;
  canEdit: boolean;
  canPick: boolean;
}) {
  const qc = useQueryClient();
  const draft = useListDraft({ revision: data.revision, items: data.looks }, same);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [found, setFound] = useState<ReadonlyMap<string, LookProduct>>(new Map());
  const [text, setText] = useState("");
  const [page, setPage] = useState(0);
  const [size, setSize] = useState("20");
  const save = useWriteAction((k, body: SaveLooksRequest) =>
    unwrap(saveLooks({ body, headers: { "Idempotency-Key": k } })),
  );
  const leave = useLeaveGuard("Bộ phối", "Bỏ các thay đổi chưa lưu?", {
    text: "Bộ phối vừa sửa mà chưa bấm Lưu sẽ mất",
    leave: "Bỏ thay đổi",
  });
  useLeaveBlock(leave);
  useEffect(() => {
    leave.setDirty(draft.dirty);
  });

  const looks = draft.items;
  // Chỉ hỏi máy chủ về bộ đang khác bản đã lưu; bộ khác dùng trạng thái có sẵn. Máy chủ bỏ qua bộ chưa đủ nhưng vẫn trả
  // sản phẩm và ảnh của nó, để chọn ảnh.
  const saved = new Map(data.looks.map((l) => [l.id, l]));
  const changed = draft.dirty
    ? looks.filter((l) => {
        const was = saved.get(l.id);
        return l.items.length > 0 && was !== l && !(was !== undefined && same(was, l));
      })
    : [];
  const sending = changed.map((l) => ({
    ...toRequest(l),
    photoFileId: l.photoFileId === "" ? NO_PHOTO : l.photoFileId,
  }));
  const body = JSON.stringify(sending);
  const asked = useDebounced(body, 300);
  const preview = useQuery({
    queryKey: queryKey("content.looks", "preview", asked),
    enabled: changed.length > 0 && asked === body,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(previewLooks({ body: { looks: sending } })),
  });
  const products = new Map([...(preview.data?.products ?? []), ...data.products].map((p) => [p.id, p]));
  const photos = [...data.photos, ...(preview.data?.photos ?? [])];
  const photosOf = (l: Look) => {
    const seen = new Set<string>();
    return l.items.flatMap((i) =>
      photos
        .filter((p) => p.productId === i.productId && !seen.has(p.fileId) && seen.add(p.fileId))
        .sort((a, b) => a.position - b.position),
    );
  };
  const product = (id: string): LookProduct | undefined => {
    const p = products.get(id) ?? found.get(id);
    if (p === undefined) return undefined;
    const first = photos.filter((x) => x.productId === id && x.ready).sort((a, b) => a.position - b.position)[0];
    return { ...p, cover: photoUrl(first, 160) ?? found.get(id)?.cover };
  };
  const statusOf = (l: Look): LookStatus | undefined =>
    (changed.includes(l) ? preview.data : data)?.statuses.find((s) => s.id === l.id);
  const line = (l: Look): RowStatus => {
    const lack = Object.values(lookErrors(l))[0];
    if (lack !== undefined) return { hue: "amber", text: "Chưa đủ", why: lack };
    if (!l.onHome) return { hue: "gray", text: "Không ở trang chủ" };
    const s = statusOf(l);
    if (s === undefined) return { hue: "gray", text: preview.isError ? "Chưa kiểm được" : "Đang kiểm" };
    return s.shown
      ? { hue: "green", text: "Đang hiện" }
      : { hue: "gray", text: "Đang ẩn", why: hiddenText(s, (id) => product(id)?.name) };
  };
  const nameOf = (l: Look) => (l.name.trim() === "" ? "Bộ chưa đặt tên" : l.name);

  const { saving, submit } = useListSave({
    what: "bộ phối",
    draft,
    send: (revision) => save.run({ revision, looks: looks.map(toRequest) }),
    onSaved: (r) => {
      qc.setQueryData(key, r);
    },
    reload: async () => {
      const r = await reload();
      return r && { revision: r.revision, items: r.looks, by: r.updatedByName };
    },
  });

  const change = (id: string, fn: (l: Look) => Look) => {
    draft.change((xs) => xs.map((x) => (x.id === id ? fn(x) : x)));
  };
  const add = () => {
    const l = newLook(crypto.randomUUID());
    draft.change((xs) => [l, ...xs]);
    setEditing(l.id);
  };
  const closeEditor = () => {
    draft.change((xs) => xs.filter((x) => !(x.id === editing && isBlank(x))));
    setEditing(null);
  };

  const home = looks.filter((l) => l.onHome);
  const hits = searchLooks(looks, text, (id) => product(id));
  const per = Number(size);
  const at = Math.min(page, Math.max(0, Math.ceil(hits.length / per) - 1));
  const shown = hits.slice(at * per, (at + 1) * per);
  const current = looks.find((l) => l.id === editing);
  const gone = looks.find((l) => l.id === removing);

  const card = (l: Look, more?: ReactNode) => {
    const link = statusOf(l)?.path;
    return (
      <LookCard
        key={l.id}
        look={l}
        name={nameOf(l)}
        items={l.items.map((i) => product(i.productId)?.name ?? "Sản phẩm đã xóa").join(" + ")}
        src={photoUrl(
          photos.find((p) => p.fileId === l.photoFileId),
          320,
        )}
        status={line(l)}
        canEdit={canEdit}
        busy={saving}
        homeFull={!l.onHome && !canGoHome(looks)}
        more={more}
        onOpen={() => {
          setEditing(l.id);
        }}
        // Bộ chưa lưu lần nào thì trang của nó chưa có.
        onCopy={
          link === undefined || !saved.has(l.id)
            ? undefined
            : () => {
                copyCode(`https://${domain}${link}`, "Đã sao chép link bộ phối");
              }
        }
        onHome={(v) => {
          draft.change((xs) => setHome(xs, l.id, v));
        }}
        onRemove={() => {
          setRemoving(l.id);
        }}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="mr-auto text-small text-muted-foreground tabular-nums">
          {formatCount(looks.length)}/{MAX_LOOKS} bộ phối
          {data.updatedAt !== undefined &&
            ` · ${data.updatedByName ?? "Nhân viên cũ"} lưu ${formatDateTime(data.updatedAt)}`}
        </p>
        {canEdit && looks.length > 0 && (
          <Button className="h-10 px-4 max-md:h-11" disabled={saving || looks.length >= MAX_LOOKS} onClick={add}>
            <Plus /> {looks.length >= MAX_LOOKS ? `Đã đủ ${String(MAX_LOOKS)} bộ` : "Thêm bộ phối"}
          </Button>
        )}
      </div>
      {looks.length === 0 ? (
        <EmptyBlock
          icon={Shirt}
          title="Chưa có bộ phối"
          {...(canEdit
            ? {
                action: (
                  <Button className="h-10 px-4 max-md:h-11" disabled={saving} onClick={add}>
                    <Plus /> Thêm bộ phối
                  </Button>
                ),
              }
            : {})}
        />
      ) : (
        <>
          <Section
            title="Đang ở trang chủ"
            aside={
              <span className="text-xs text-foreground-mid tabular-nums">
                {home.length}/{MAX_HOME}
              </span>
            }
          >
            {home.length === 0 ? (
              <p className="text-small text-muted-foreground">
                {canEdit ? 'Chưa có bộ nào. Bật "Trang chủ" ở một bộ trong thư viện.' : "Chưa có bộ nào."}
              </p>
            ) : (
              <ol className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {home.map((l, i) =>
                  card(
                    l,
                    <>
                      <Move
                        label={`Đưa ${nameOf(l)} lên trước`}
                        icon="up"
                        disabled={saving || i === 0}
                        onClick={() => {
                          draft.change((xs) => moveHome(xs, l.id, -1));
                        }}
                      />
                      <Move
                        label={`Đưa ${nameOf(l)} ra sau`}
                        icon="down"
                        disabled={saving || i === home.length - 1}
                        onClick={() => {
                          draft.change((xs) => moveHome(xs, l.id, 1));
                        }}
                      />
                    </>,
                  ),
                )}
              </ol>
            )}
          </Section>
          <Card className="gap-0 py-0">
            <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
              <h2 className="mr-auto text-base font-semibold">Thư viện</h2>
              <SearchBox
                label="Tìm bộ phối"
                maxLength={100}
                value={text}
                onChange={(v) => {
                  setText(v);
                  setPage(0);
                }}
                placeholder="Tìm theo tên bộ, tên hoặc mã sản phẩm"
                className="w-full sm:w-80"
              />
            </div>
            {hits.length === 0 ? (
              <EmptyBlock title="Không có bộ nào khớp" text="Thử tên khác hoặc mã sản phẩm." />
            ) : (
              <>
                <ul className="grid gap-3 p-4 md:grid-cols-2 2xl:grid-cols-3">{shown.map((l) => card(l))}</ul>
                <Pager
                  from={at * per + 1}
                  to={at * per + shown.length}
                  total={hits.length}
                  size={size}
                  onSize={(v) => {
                    setSize(v);
                    setPage(0);
                  }}
                  onPrev={
                    at === 0
                      ? undefined
                      : () => {
                          setPage(at - 1);
                        }
                  }
                  onNext={
                    (at + 1) * per >= hits.length
                      ? undefined
                      : () => {
                          setPage(at + 1);
                        }
                  }
                />
              </>
            )}
          </Card>
        </>
      )}
      {draft.dirty && (
        <SaveBar
          reason={blockReason(looks)}
          busy={saving}
          onCancel={() => {
            leave.guard(draft.reset);
          }}
          onSave={submit}
        />
      )}

      {current !== undefined && canEdit && (
        <FormDialog
          title={saved.has(current.id) ? nameOf(current) : "Thêm bộ phối"}
          text="Sản phẩm, ảnh, chấm và chữ của bộ phối"
          onClose={closeEditor}
        >
          <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
            <FieldSet disabled={saving} className="mx-auto w-full max-w-6xl min-w-0">
              <LookEditor
                key={current.id}
                look={current}
                product={product}
                photos={photosOf(current)}
                photosReady={!preview.isFetching && asked === body}
                categories={data.categories}
                autoTitle={statusOf(current)?.autoTitle}
                homeFull={!current.onHome && !canGoHome(looks)}
                canPick={canPick}
                onChange={(fn) => {
                  change(current.id, fn);
                }}
                onHome={(v) => {
                  draft.change((xs) => setHome(xs, current.id, v));
                }}
                onProduct={(p) => {
                  setFound((m) =>
                    new Map(m).set(p.id, { id: p.id, code: p.code, name: p.name, cover: thumbSrc(p.cover) }),
                  );
                }}
              />
            </FieldSet>
          </div>
          <div className="flex shrink-0 justify-end border-t bg-card px-4 py-3 md:px-6">
            <Button className="h-10 px-6 max-md:h-11 max-md:w-full" onClick={closeEditor}>
              {draft.dirty ? "Xong, về danh sách để lưu" : "Về danh sách"}
            </Button>
          </div>
        </FormDialog>
      )}
      {gone !== undefined && (
        <Popup
          icon={Trash2}
          tone="danger"
          title="Xóa bộ phối này?"
          text={`"${nameOf(gone)}" sẽ rời thư viện, link đã gửi khách không mở được nữa. Bấm Lưu thì mới xóa thật.`}
          onClose={() => {
            setRemoving(null);
          }}
        >
          <PopupFooter
            confirm="Xóa bộ phối"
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
          what="bộ phối"
          who={data.updatedByName}
          conflicts={draft.conflicts}
          nameOf={nameOf}
          factsOf={(l) => ({
            Tên: l.name,
            "Sản phẩm": l.items.map((i) => product(i.productId)?.name ?? "đã xóa").join(", "),
            "Trang chủ": l.onHome ? "Có" : "Không",
            "Tiêu đề": l.title ?? "",
            "Dòng dẫn": l.headline ?? "",
            "Câu chuyện": l.story ?? "",
            Ảnh: l.photoFileId === "" ? "" : `Ảnh …${l.photoFileId.slice(-4)}`,
            "Vị trí chấm": l.items.map((i) => `${String(i.x)}, ${String(i.y)}`).join(" · "),
            Màu: l.items.map((i) => i.color ?? "tự chọn").join(", "),
            "Người mẫu": [l.modelHeightCm === undefined ? "" : `${String(l.modelHeightCm)} cm`, l.modelSize ?? ""]
              .filter((s) => s !== "")
              .join(", "),
            "Khung giờ": windowText(l),
            "Danh mục": (l.categoryIds ?? [])
              .flatMap((id) => data.categories.find((c) => c.id === id)?.name ?? [])
              .join(", "),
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

function Move({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: "up" | "down";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      className="max-md:size-11"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon === "up" ? <ArrowUp /> : <ArrowDown />}
    </Button>
  );
}

function LookCard({
  look,
  name,
  items,
  src,
  status,
  canEdit,
  busy,
  homeFull,
  more,
  onOpen,
  onCopy,
  onHome,
  onRemove,
}: {
  look: Look;
  name: string;
  items: string;
  src: string | undefined;
  status: RowStatus;
  canEdit: boolean;
  busy: boolean;
  homeFull: boolean;
  more: ReactNode;
  onOpen: () => void;
  onCopy: (() => void) | undefined;
  onHome: (v: boolean) => void;
  onRemove: () => void;
}) {
  const inside = (
    <>
      <span className="grid h-24 w-18 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {src === undefined ? (
          <Shirt className="size-5" aria-hidden />
        ) : (
          <img src={src} alt="" loading="lazy" className="size-full object-cover object-top" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <span className="line-clamp-2 font-semibold break-words">{name}</span>
        <span className="line-clamp-2 text-xs text-muted-foreground">{items === "" ? "Chưa có sản phẩm" : items}</span>
        <StatusBadge hue={status.hue}>{status.text}</StatusBadge>
        {status.why !== undefined && <span className="line-clamp-2 text-xs text-foreground-mid">{status.why}</span>}
        {(look.startsAt !== undefined || look.endsAt !== undefined) && (
          <span className="text-xs text-muted-foreground">{windowText(look)}</span>
        )}
      </span>
    </>
  );
  return (
    <li className="flex min-w-0 flex-col rounded-xl border bg-card">
      {canEdit ? (
        <Button
          variant="ghost"
          disabled={busy}
          className="h-auto w-full flex-1 items-start justify-start gap-3 rounded-xl p-3 text-left font-normal whitespace-normal"
          onClick={onOpen}
        >
          {inside}
        </Button>
      ) : (
        <div className="flex flex-1 items-start gap-3 p-3">{inside}</div>
      )}
      <div className="flex items-center gap-1 border-t px-3 py-1.5">
        {canEdit && (
          <span className="flex items-center gap-2 text-xs text-foreground-mid">
            <Switch
              aria-label={`Hiện ${name} ở trang chủ`}
              checked={look.onHome}
              disabled={busy || homeFull}
              onCheckedChange={onHome}
            />
            {homeFull ? `Đã đủ ${String(MAX_HOME)} bộ` : "Trang chủ"}
          </span>
        )}
        <span className="ml-auto flex">
          {more}
          <Button
            variant="ghost"
            size="icon-lg"
            className="max-md:size-11"
            aria-label={onCopy === undefined ? "Sao chép link: lưu trước đã" : `Sao chép link ${name}`}
            disabled={onCopy === undefined}
            onClick={onCopy}
          >
            <Link2 />
          </Button>
          {canEdit && (
            <Button
              variant="ghost"
              size="icon-lg"
              className="max-md:size-11"
              aria-label={`Xóa ${name}`}
              disabled={busy}
              onClick={onRemove}
            >
              <Trash2 />
            </Button>
          )}
        </span>
      </div>
    </li>
  );
}
