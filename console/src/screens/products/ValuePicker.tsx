// Ô chọn nhiều giá trị (màu, size, chất liệu, nhãn): gõ là lọc ngay, không kể hoa thường và dấu. Gõ trùng tên đã có
// (luật findValue) thì dòng đầu là cái đã có. Gõ một phần tên thì Enter chọn giá trị khớp đầu tiên chưa chọn; dòng
// "Thêm màu '…'" nằm cuối, chỉ đứng đầu (Enter là thêm và chọn luôn) khi không giá trị nào khớp, hoặc chữ gõ chỉ khác một
// giá trị đã có ở dấu ("Đô" khi có "Đỏ"). Enter không bỏ chọn: bỏ chọn bằng cách bấm vào dòng hay nút × trên nhãn.
import { useRef, useState } from "react";
import { Check, ChevronDown, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { foldText } from "../../shared/foldText";
import { findValue, sameValue } from "./saveSteps";

export interface Choice {
  id: string;
  value: string;
}

export function ValuePicker({
  label,
  noun,
  options,
  selected,
  fixed,
  busy = false,
  error,
  onPick,
  onRemove,
  onAdd,
}: {
  label: string;
  /** Tên đứng trong câu "Chọn …", "Thêm … '…'". */
  noun: string;
  options: readonly Choice[];
  /** Giá trị đang chọn (chữ). */
  selected: readonly string[];
  /** Không bỏ chọn được (màu, size của dòng đã lưu). */
  fixed?: (value: string) => boolean;
  busy?: boolean;
  error?: string | undefined;
  onPick: (c: Choice) => void;
  onRemove: (value: string) => void;
  /** Vắng: không thêm được giá trị mới từ đây. */
  onAdd?: ((text: string) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const typed = text.trim();
  const byKey = useRef(false);
  const has = (v: string) => selected.some((s) => sameValue(s, v));
  const match = findValue(options, typed);
  const found = options.filter((o) => foldText(o.value).includes(foldText(typed)));
  // Cái trùng tên đã gõ đứng đầu để Enter chọn nó; đang tìm thì giá trị đã chọn xuống sau giá trị chưa chọn.
  const rest = found.filter((o) => o.id !== match?.id);
  const ranked = typed === "" ? rest : [...rest.filter((o) => !has(o.value)), ...rest.filter((o) => has(o.value))];
  const shown = match === null ? ranked : [match, ...ranked];
  const taken = findValue(
    selected.map((value) => ({ id: value, value })),
    typed,
  );
  const canAdd = onAdd !== undefined && typed !== "" && match === null && taken === null;
  // Chỉ khác một giá trị đã có ở dấu ("Đô", đã có "Đỏ"): người gõ muốn tên mới, Enter không được chọn nhầm cái cũ.
  const addFirst = found.some((o) => foldText(o.value) === foldText(typed));
  const addRow = (
    <CommandItem
      value="__add"
      disabled={busy}
      onSelect={() => {
        onAdd?.(typed);
        setText("");
      }}
    >
      <Plus /> <span className="truncate">{`Thêm ${noun} '${typed}'`}</span>
    </CommandItem>
  );
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex flex-wrap items-center gap-1.5">
        {selected.map((v) => (
          <Badge key={v} variant="secondary" className="h-7 max-w-full gap-1 pr-1 text-xs">
            <span className="truncate">{v}</span>
            {fixed?.(v) !== true && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-5"
                aria-label={`Bỏ ${noun} ${v}`}
                onClick={() => {
                  onRemove(v);
                }}
              >
                <X />
              </Button>
            )}
          </Badge>
        ))}
        <Popover
          modal
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            setText("");
          }}
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-9 min-w-40 flex-1 justify-between font-normal text-muted-foreground max-md:h-11"
              aria-label={`Chọn ${noun}`}
              aria-invalid={error !== undefined}
            >
              <span className="truncate">Chọn {noun}</span>
              {busy ? <Spinner /> : onAdd === undefined ? <ChevronDown /> : <Plus />}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0">
            <Command
              shouldFilter={false}
              onKeyDown={(e) => {
                byKey.current = e.key === "Enter";
              }}
              onClickCapture={() => {
                byKey.current = false;
              }}
            >
              <CommandInput
                placeholder={onAdd ? `Gõ để tìm hoặc thêm ${noun}` : `Gõ để tìm ${noun}`}
                value={text}
                onValueChange={setText}
              />
              <CommandList className="max-h-64">
                <CommandEmpty>Không có {noun} nào</CommandEmpty>
                {canAdd && addFirst && addRow}
                {shown.map((o) => {
                  const on = has(o.value);
                  return (
                    <CommandItem
                      key={o.id}
                      value={o.id}
                      onSelect={() => {
                        if (!on) onPick(o);
                        else if (!byKey.current && fixed?.(o.value) !== true) onRemove(o.value);
                        setText("");
                      }}
                    >
                      <Check className={cn(!on && "invisible")} />
                      <span className="truncate">{o.value}</span>
                    </CommandItem>
                  );
                })}
                {canAdd && !addFirst && addRow}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
