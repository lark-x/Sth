import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

export { default as Button } from "./Button.vue"

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-ui font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-150 ease-[var(--ease-press)] disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-3.5 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:ring-ring/35 focus-visible:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "atelier-btn-primary bg-primary text-primary-foreground hover:bg-primary/90 active:scale-[0.975] motion-reduce:active:scale-100",
        accent:
          "atelier-btn-accent bg-accent-brand text-accent-brand-ink hover:bg-accent-brand/92 active:scale-[0.975] motion-reduce:active:scale-100",
        destructive:
          "atelier-btn-accent bg-destructive text-white hover:bg-destructive/90 active:scale-[0.975] motion-reduce:active:scale-100 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/80",
        outline:
          "atelier-btn-outline border border-line bg-paper text-ink hover:bg-sel-paper hover:border-input active:scale-[0.975] motion-reduce:active:scale-100",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 active:scale-[0.975] motion-reduce:active:scale-100",
        ghost:
          "hover:bg-sel-side hover:text-ink active:scale-[0.975] motion-reduce:active:scale-100",
        link: "text-accent-brand underline-offset-4 hover:underline",
      },
      size: {
        "default": "h-11 px-3.5 py-2 sm:h-8 coarse:h-11 has-[>svg]:px-3",
        "xs": "h-11 gap-1 rounded-md px-2 text-meta sm:h-6 coarse:h-11 has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        "sm": "h-11 rounded-lg gap-1.5 px-2.5 sm:h-7 coarse:h-11 has-[>svg]:px-2",
        "lg": "h-11 rounded-xl px-5 sm:h-9 coarse:h-11 has-[>svg]:px-3.5",
        "icon": "size-11 sm:size-8 coarse:size-11",
        "icon-xs": "size-11 rounded-md sm:size-6 coarse:size-11 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-11 sm:size-7 coarse:size-11",
        "icon-lg": "size-11 sm:size-9 coarse:size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)
export type ButtonVariants = VariantProps<typeof buttonVariants>
