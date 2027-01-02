"use client"

import * as React from "react"
import { cn } from "cn"
import { Label as LabelPrimitive } from "radix-ui"

/** Nhãn ô bắt buộc viết "Tên *": dấu * cuối nhãn hiện màu đỏ. */
function StarText({ children }: { children: string }) {
  if (!children.endsWith(" *")) return children
  return (
    <span>
      {children.slice(0, -1)}
      <span className="text-destructive">*</span>
    </span>
  )
}

function Label({
  className,
  children,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    >
      {typeof children === "string" ? <StarText>{children}</StarText> : children}
    </LabelPrimitive.Root>
  )
}

export { Label, StarText }
