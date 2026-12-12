// Các bước (Task 569, mockup mục 8): đơn, nhập Excel, kiểm kho, đối soát COD. `current` là chỉ số bước đang làm (từ 0);
// -1 chưa bắt đầu, bằng số bước là xong hết.
export function Steps({ label, steps, current }: { label: string; steps: readonly string[]; current: number }) {
  return (
    <ol className="ui-steps" aria-label={label}>
      {steps.map((s, i) => {
        const state = i < current ? "done" : i === current ? "cur" : "todo";
        return (
          <li key={s} className={`ui-step ui-step-${state}`} aria-current={state === "cur" ? "step" : undefined}>
            <i aria-hidden="true">{state === "done" ? "✓" : String(i + 1)}</i>
            <span className="ui-step-t">{s}</span>
            {state === "done" && <span className="sr-only"> (đã xong)</span>}
            {state === "cur" && <span className="sr-only"> (đang làm)</span>}
            {i < steps.length - 1 && <span className="ui-step-ln" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}
