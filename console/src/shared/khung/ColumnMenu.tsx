// Nút "Cột": tích để hiện, bấm mũi tên để ghim trái hoặc phải, bấm lại để bỏ ghim.
import { Fragment } from "react";
import { ArrowLeftToLine, ArrowRightToLine, Columns3, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Columns } from "./useColumns";

const ON = "size-8 p-0 data-[state=on]:bg-primary-soft data-[state=on]:text-primary-strong";

/** Cột chưa làm: chỉ có trong bảng chọn cột, đứng sau cột `after`, không tích được. */
export interface LaterColumn<Id extends string = string> {
  after: Id;
  label: string;
}

export function ColumnMenu<Id extends string>({
  c,
  later = [],
}: {
  c: Columns<Id>;
  later?: readonly LaterColumn<Id>[] | undefined;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg" aria-label="Chọn cột">
          <Columns3 /> Cột
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        className="flex max-h-[min(70svh,var(--radix-popover-content-available-height))] w-80 flex-col gap-0 p-0"
      >
        <div className="flex shrink-0 items-center justify-between border-b py-2 pr-3 pl-4 text-small font-semibold text-foreground-mid">
          Hiện cột <span>Ghim trái, phải</span>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto py-1">
          {c.specs
            .filter((s) => s.fixed !== true)
            .map((s) => {
              const on = c.has(s.id);
              const item = (
                <li className="flex items-center justify-between gap-3 pr-3 pl-4">
                  <Label className="min-h-9 flex-1 font-normal">
                    <Checkbox
                      checked={on}
                      disabled={s.locked === true}
                      onCheckedChange={(v) => {
                        c.setShow(s.id, v === true);
                      }}
                    />
                    {s.label}
                  </Label>
                  <ToggleGroup
                    type="single"
                    spacing={1}
                    aria-label={`Ghim cột ${s.label}`}
                    disabled={!on}
                    value={on ? c.pinOf(s.id) : ""}
                    onValueChange={(v) => {
                      c.setPin(s.id, v === "start" || v === "end" ? v : "none");
                    }}
                  >
                    <ToggleGroupItem value="start" aria-label={`Ghim trái cột ${s.label}`} className={ON}>
                      <ArrowLeftToLine />
                    </ToggleGroupItem>
                    <ToggleGroupItem value="end" aria-label={`Ghim phải cột ${s.label}`} className={ON}>
                      <ArrowRightToLine />
                    </ToggleGroupItem>
                  </ToggleGroup>
                </li>
              );
              return (
                <Fragment key={s.id}>
                  {item}
                  {later
                    .filter((l) => l.after === s.id)
                    .map((l) => (
                      <li key={l.label} className="flex items-center justify-between gap-3 pr-3 pl-4">
                        <Label className="min-h-9 flex-1 font-normal text-muted-foreground">
                          <Checkbox checked={false} disabled />
                          {l.label}
                        </Label>
                        <Lock aria-label="Đang khóa" className="mr-2 size-3.5 text-muted-foreground" />
                      </li>
                    ))}
                </Fragment>
              );
            })}
        </ul>
        <div className="flex shrink-0 items-center justify-between gap-3 border-t py-2 pr-3 pl-4">
          <span className="text-xs text-foreground-mid">Lưu trên máy này</span>
          <Button variant="outline" size="sm" disabled={!c.changed} onClick={c.reset}>
            Về mặc định
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
