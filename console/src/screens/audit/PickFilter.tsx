// Ô lọc có ô tìm (gõ không dấu cũng ra), cho danh sách dài như hơn 200 loại thao tác.
import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "cn";
import { foldText } from "../../shared/foldText";

export function PickFilter({
  label,
  value,
  options,
  onChange,
}: {
  /** Tên ô, cũng là dòng "không lọc". */
  label: string;
  /** "" là không lọc. */
  value: string;
  options: readonly { id: string; name: string }[];
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const q = foldText(text);
  // Trùng hẳn chữ đã gõ thì đứng đầu: "sua don" ra "Sửa đơn" trước "Sửa dòng phiếu kho".
  const exact = (o: { name: string }) => (foldText(o.name) === q ? 0 : 1);
  const shown = [{ id: "", name: label }, ...options]
    .filter((o) => foldText(o.name).includes(q))
    .sort((a, b) => exact(a) - exact(b));
  const name = value === "" ? label : (options.find((o) => o.id === value)?.name ?? value);
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setText("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="lg"
          aria-label={`${label}: ${value === "" ? "không lọc" : name}`}
          className={cn(
            "justify-between font-normal max-md:h-11 max-md:w-full md:max-w-60",
            value !== "" && "border-primary",
          )}
        >
          <span className="truncate">{name}</span> <ChevronDown />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command shouldFilter={false}>
          <CommandInput
            aria-label={`Tìm trong ${label}`}
            placeholder="Gõ để tìm"
            value={text}
            onValueChange={setText}
          />
          <CommandList>
            <CommandEmpty>Không có mục nào khớp.</CommandEmpty>
            {shown.map((o) => (
              <CommandItem
                key={o.id}
                value={o.id === "" ? "tat-ca" : o.id}
                onSelect={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
              >
                <span className="min-w-0 flex-1">{o.name}</span>
                {o.id === value && <Check aria-label="Đang chọn" />}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
