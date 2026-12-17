import { CheckIcon } from "lucide-react";
import { cn } from "./cn";

// Các bước (Task 569, mockup mục 8): đơn, nhập Excel, kiểm kho, đối soát COD. `current` là chỉ số bước đang làm (từ 0);
// -1 chưa bắt đầu, bằng số bước là xong hết.
export function Steps({ label, steps, current }: { label: string; steps: readonly string[]; current: number }) {
  return (
    <ol
      className="ui-steps m-0 flex list-none flex-wrap items-center p-0 font-body text-xs leading-none font-medium"
      aria-label={label}
    >
      {steps.map((s, i) => {
        const state = i < current ? "done" : i === current ? "cur" : "todo";
        return (
          <li
            key={s}
            className={cn(
              `ui-step ui-step-${state} flex items-center gap-1 text-label md:gap-1.5`,
              state === "done" && "text-ink",
              state === "cur" && "font-semibold text-primary-deep",
            )}
            aria-current={state === "cur" ? "step" : undefined}
          >
            <i
              className={cn(
                "flex size-5 items-center justify-center rounded-full border-[1.5px] border-edge text-2xs not-italic",
                state === "done" && "border-primary bg-primary text-paper",
                state === "cur" && "border-primary text-primary-deep",
              )}
              aria-hidden="true"
            >
              {state === "done" ? <CheckIcon className="size-3" strokeWidth={3} /> : String(i + 1)}
            </i>
            <span className="ui-step-t">{s}</span>
            {state === "done" && <span className="sr-only"> (đã xong)</span>}
            {state === "cur" && <span className="sr-only"> (đang làm)</span>}
            {i < steps.length - 1 && (
              <span className="ui-step-ln mx-1 h-px w-3 bg-rule md:mx-1.5 md:w-7" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}
