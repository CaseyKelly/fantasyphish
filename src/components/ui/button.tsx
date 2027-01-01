import { forwardRef, ButtonHTMLAttributes } from "react"
import { LoadingDonut } from "@/components/LoadingDonut"
import { cn } from "@/lib/cn"

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "success"
  size?: "sm" | "md" | "lg"
  isLoading?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = "primary",
      size = "md",
      isLoading = false,
      disabled,
      className = "",
      ...props
    },
    ref
  ) => {
    const baseStyles =
      "inline-flex items-center justify-center font-semibold rounded-[10px] transition-all duration-200 active:translate-y-px focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-[#1e3340] disabled:cursor-not-allowed disabled:active:translate-y-0"

    // Filled buttons catch the light along their top edge
    const lit = "shadow-[inset_0_1px_0_rgb(255_255_255/0.22)]"

    const variants = {
      primary: `bg-gradient-to-b from-[#d84848] to-[#b83434] hover:from-[#e25555] hover:to-[#c23a3a] text-white focus:ring-[#c23a3a] shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_8px_20px_-8px_rgb(194_58_58/0.7)]`,
      secondary: `bg-gradient-to-b from-[#48697c] to-[#3a5667] hover:from-[#527589] hover:to-[#436173] text-white focus:ring-[#3d5a6c] ${lit}`,
      outline:
        "border border-white/20 hover:border-white/35 text-gray-100 bg-white/[0.03] hover:bg-white/[0.08] focus:ring-[#4a6b7d]",
      ghost:
        "text-gray-300 hover:text-white hover:bg-white/[0.08] focus:ring-[#3d5a6c]",
      danger: `bg-gradient-to-b from-[#b53636] to-[#962a2a] hover:from-[#c23a3a] hover:to-[#a32e2e] text-white focus:ring-[#a32e2e] ${lit}`,
      success: `bg-gradient-to-b from-green-500 to-green-600 hover:from-green-400 hover:to-green-600 text-white focus:ring-green-600 shadow-[inset_0_1px_0_rgb(255_255_255/0.22),0_8px_20px_-8px_rgb(22_163_74/0.7)]`,
    }

    // A washed-out colored button (the old opacity-50) still reads as
    // clickable, especially the green success variant; use one neutral
    // style for every variant so "not yet" is unambiguous
    const disabledStyles =
      "disabled:bg-none disabled:bg-[#3d5a6c]/60 disabled:border-transparent disabled:text-slate-400 disabled:shadow-none"

    const sizes = {
      sm: "px-3 py-1.5 text-sm",
      md: "px-4 py-2 text-base",
      lg: "px-6 py-3 text-lg",
    }

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={cn(
          baseStyles,
          variants[variant],
          sizes[size],
          // While loading, keep the variant color so it reads as "working"
          isLoading ? "disabled:opacity-75" : disabledStyles,
          className
        )}
        {...props}
      >
        {isLoading ? (
          <>
            <LoadingDonut
              size="xs"
              color="currentColor"
              className="-ml-1 mr-2"
            />
            Loading...
          </>
        ) : (
          children
        )}
      </button>
    )
  }
)

Button.displayName = "Button"
