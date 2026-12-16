import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Slot } from "radix-ui";

// Biến thể đã chỉnh theo apps/crm/DESIGN.md (Task 704): cao h-field (40, điện thoại 44), nhỏ h-tap; nút phụ viền màu
// viền ô (input = edge); nút xóa nền đỏ thương hiệu, "destructive-outline" viền đỏ; nút chữ màu chàm đậm gạch chân.
const buttonVariants = cva(
  "group/button relative inline-flex max-w-full min-w-0 shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding font-medium whitespace-nowrap no-underline transition-all outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary-deep",
        outline: "border-input bg-background text-foreground hover:bg-accent aria-expanded:bg-accent",
        secondary: "bg-secondary text-secondary-foreground hover:bg-surface-strong",
        ghost: "hover:bg-accent hover:text-foreground aria-expanded:bg-accent",
        destructive: "border-destructive bg-destructive text-destructive-foreground hover:opacity-90",
        "destructive-outline": "border-destructive bg-background text-destructive hover:bg-danger-soft",
        link: "border-transparent bg-transparent px-1.5 text-primary-deep underline underline-offset-3",
      },
      size: {
        default: "min-h-field gap-1.5 px-4 text-sm",
        sm: "min-h-tap gap-1 px-2.75 text-small",
        icon: "size-field",
        "icon-sm": "size-tap",
      },
    },
    compoundVariants: [
      { variant: "link", size: "default", class: "px-1.5" },
      { variant: "link", size: "sm", class: "px-1.5" },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
