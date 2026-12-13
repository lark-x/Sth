import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

export { default as Button } from "./Button.vue"

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:ring-ring/30 focus-visible:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90 active:scale-[0.98] motion-reduce:active:scale-100",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60",
        outline:
          "border border-line bg-paper text-ink hover:bg-sel-paper hover:border-input hover:text-ink active:scale-[0.98] motion-reduce:active:scale-100",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 active:scale-[0.98] motion-reduce:active:scale-100",
        ghost:
          "hover:bg-sel-side hover:text-ink active:scale-[0.98] motion-reduce:active:scale-100",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        "default": "h-11 px-4 py-2 sm:h-9 coarse:h-11 has-[>svg]:px-3",
        "xs": "h-11 gap-1 rounded-lg px-2 text-xs sm:h-6 coarse:h-11 has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        "sm": "h-11 rounded-xl gap-1.5 px-3 sm:h-8 coarse:h-11 has-[>svg]:px-2.5",
        "lg": "h-11 rounded-xl px-6 sm:h-10 coarse:h-11 has-[>svg]:px-4",
        "icon": "size-11 sm:size-9 coarse:size-11",
        "icon-xs": "size-11 rounded-lg sm:size-6 coarse:size-11 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-11 sm:size-8 coarse:size-11",
        "icon-lg": "size-11 sm:size-10 coarse:size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)
export type ButtonVariants = VariantProps<typeof buttonVariants>
