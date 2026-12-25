// Tab Nhãn hội thoại của Cài đặt hộp chat: bảng tên, màu; thêm, sửa, xóa. Nhãn dùng chung cả shop.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Tag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createConversationTag,
  deleteConversationTag,
  listConversationTags,
  updateConversationTag,
  type ConversationTag,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  EmptyBlock,
  INPUT,
  ListPending,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  isConflict,
} from "../../shared/khung";
import { DeleteConfirm } from "./TemplateTable";
import { TAG_COLORS, nextSort, tagNameError, tagPatch } from "./kenhRules";

const tagsKey = queryKey("conversation.tags");
const useTags = () => useQuery({ queryKey: tagsKey, queryFn: () => unwrap(listConversationTags()) });

/** Nhãn đổi tên hay bị xóa thì dòng hội thoại, khung chat cũng phải tải lại. */
function useReloadTags() {
  const qc = useQueryClient();
  return async () => {
    void qc.invalidateQueries({ queryKey: queryKey("conversation.changed") });
    await qc.invalidateQueries({ queryKey: tagsKey });
  };
}

function TagChip({ name, color }: { name: string; color: string }) {
  const known = TAG_COLORS.find((c) => c.value === color) ?? TAG_COLORS[1];
  return known?.hue === undefined ? (
    <Badge variant="outline" className="h-6 max-w-full rounded-full px-2.5 font-semibold">
      <span className="truncate">{name}</span>
    </Badge>
  ) : (
    <StatusBadge hue={known.hue} className="max-w-full">
      {name}
    </StatusBadge>
  );
}

export function TagTable({
  canManage,
  adding,
  onAdd,
  onDone,
}: {
  canManage: boolean;
  /** Popup thêm nhãn đang mở (nút Thêm nhãn nằm ở đầu màn). */
  adding: boolean;
  onAdd: () => void;
  onDone: () => void;
}) {
  const tags = useTags();
  const reload = useReloadTags();
  const [editing, setEditing] = useState<ConversationTag>();
  const [deleting, setDeleting] = useState<ConversationTag>();
  const all = tags.data?.items;
  if (all === undefined) return <ListPending list={tags} what="nhãn hội thoại" />;
  const rows = [...all].sort((a, b) => a.sort - b.sort);

  return (
    <Card className="max-w-3xl gap-0 py-0">
      {rows.length === 0 ? (
        <EmptyBlock
          icon={Tag}
          title="Chưa có nhãn nào"
          text="Nhãn giúp phân loại và lọc hội thoại."
          action={
            canManage && (
              <Button variant="outline" onClick={onAdd}>
                Thêm nhãn
              </Button>
            )
          }
        />
      ) : (
        <Table className="table-fixed">
          <TableHeader className="bg-muted">
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Tên nhãn</TableHead>
              <TableHead className="w-28 max-md:w-24">Màu</TableHead>
              {canManage && (
                <TableHead className="w-24 pr-4 max-md:w-28">
                  <span className="sr-only">Sửa, xóa</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => (
              <TableRow key={t.id} className="h-13 border-input">
                <TableCell className="pl-4 whitespace-normal">
                  <TagChip name={t.name} color={t.color} />
                </TableCell>
                <TableCell>{TAG_COLORS.find((c) => c.value === t.color)?.label ?? "Xám"}</TableCell>
                {canManage && (
                  <TableCell className="pr-4">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="max-md:size-11"
                        aria-label={`Sửa nhãn ${t.name}`}
                        onClick={() => {
                          setEditing(t);
                        }}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="max-md:size-11"
                        aria-label={`Xóa nhãn ${t.name}`}
                        onClick={() => {
                          setDeleting(t);
                        }}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {(adding || editing !== undefined) && (
        <TagDialog
          tag={editing}
          tags={rows}
          onClose={() => {
            setEditing(undefined);
            onDone();
          }}
        />
      )}
      {deleting !== undefined && (
        <DeleteConfirm
          title="Xóa nhãn?"
          text={deleting.name}
          warning="Nhãn bị gỡ khỏi mọi hội thoại."
          confirm="Xóa nhãn"
          done="Đã xóa nhãn"
          target={deleting.id}
          send={(key, id) => unwrap(deleteConversationTag({ path: { id }, headers: { "Idempotency-Key": key } }))}
          reload={reload}
          onClose={() => {
            setDeleting(undefined);
          }}
        />
      )}
    </Card>
  );
}

function TagDialog({
  tag,
  tags,
  onClose,
}: {
  /** Không có: nhãn mới. */
  tag: ConversationTag | undefined;
  tags: readonly ConversationTag[];
  onClose: () => void;
}) {
  const reload = useReloadTags();
  const [base] = useState(tag);
  const [name, setName] = useState(tag?.name ?? "");
  const [color, setColor] = useState(tag?.color ?? "surface");
  const [tried, setTried] = useState(false);
  const [taken, setTaken] = useState<string>();
  const create = useWriteAction((key, b: { name: string; color: string; sort: number }) =>
    unwrap(createConversationTag({ body: b, headers: { "Idempotency-Key": key } })),
  );
  const update = useWriteAction((key, b: { id: string; patch: NonNullable<ReturnType<typeof tagPatch>> }) =>
    unwrap(updateConversationTag({ path: { id: b.id }, body: b.patch, headers: { "Idempotency-Key": key } })),
  );
  const pending = create.pending || update.pending;
  const write = tag === undefined ? create : update;
  const conflict = isConflict(write.error);
  const duplicate = write.error instanceof ApiError && write.error.code === "already_exists";
  const others = tags.filter((t) => t.id !== tag?.id).map((t) => t.name);
  const problem = taken === name.trim() ? "Tên nhãn này đã có." : tagNameError(name, others);
  const error = tried || name !== "" ? problem : null;
  const reset = () => {
    create.reset();
    update.reset();
  };

  const save = async () => {
    setTried(true);
    if (problem !== null) return;
    let failed: unknown;
    if (base === undefined) {
      const r = await create.run({ name: name.trim(), color, sort: nextSort(tags) });
      if (r.ok) return saved("Đã thêm nhãn");
      failed = r.error;
    } else {
      const patch = tagPatch(base, { name, color });
      if (patch === null) {
        onClose();
        return;
      }
      const r = await update.run({ id: base.id, patch });
      if (r.ok) return saved("Đã lưu nhãn");
      failed = r.error;
    }
    if (failed instanceof ApiError && failed.code === "already_exists") setTaken(name.trim());
  };
  const saved = async (message: string) => {
    toast.success(message);
    await reload();
    onClose();
  };

  return (
    <Popup
      icon={Tag}
      title={tag === undefined ? "Thêm nhãn" : "Sửa nhãn"}
      text="Nhãn dùng chung cả shop."
      busy={pending}
      dirty={name !== (base?.name ?? "") || color !== (base?.color ?? "surface")}
      onClose={onClose}
    >
      <PopupBody>
        <Field className="gap-1.5" data-invalid={error !== null}>
          <FieldLabel htmlFor="nhan-ten">Tên nhãn</FieldLabel>
          <Input
            id="nhan-ten"
            placeholder="VD: Khách sỉ"
            className={INPUT}
            disabled={pending}
            aria-invalid={error !== null}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              reset();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) void save();
            }}
          />
          {error !== null && <FieldError>{error}</FieldError>}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-semibold text-foreground-mid">Màu</span>
          <RadioGroup
            aria-label="Màu"
            className="grid-cols-2"
            value={color}
            disabled={pending}
            onValueChange={(v) => {
              setColor(v);
              reset();
            }}
          >
            {TAG_COLORS.map((c) => (
              <Label
                key={c.value}
                htmlFor={`mau-nhan-${c.value}`}
                className="flex h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 has-data-checked:border-primary has-data-checked:bg-primary-soft"
              >
                <RadioGroupItem id={`mau-nhan-${c.value}`} value={c.value} />
                <TagChip name={c.label} color={c.value} />
              </Label>
            ))}
          </RadioGroup>
        </div>
        {write.message !== null && !duplicate && <PopupError>{write.message}</PopupError>}
        {conflict && (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              void reload();
              onClose();
            }}
          >
            Tải lại
          </Button>
        )}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={pending} disabled={conflict} onCancel={onClose} onConfirm={() => void save()} />
    </Popup>
  );
}
