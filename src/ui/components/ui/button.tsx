import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-900/20 disabled:pointer-events-none disabled:opacity-45",
  {
    variants: {
      variant: {
        default: "bg-ink-900 text-ink-50 hover:bg-ink-800 shadow-sm",
        secondary: "bg-ink-100 text-ink-900 hover:bg-ink-200/80",
        outline: "border border-ink-200 bg-white text-ink-800 hover:bg-ink-50 hover:border-ink-300",
        ghost: "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
        destructive: "bg-red-600 text-white hover:bg-red-700",
        terminal:
          "border border-night-700/80 bg-night-800/80 text-night-200 hover:bg-night-700 hover:text-white",
      },
      size: {
        default: "h-9 px-3.5 py-2",
        sm: "h-8 rounded-md px-2.5 text-xs",
        xs: "h-7 rounded-md px-2 text-xs",
        icon: "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";
