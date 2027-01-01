import { forwardRef, InputHTMLAttributes } from "react"

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  /** Width utility class applied to both the outer wrapper and the input itself. Defaults to "w-full". */
  widthClassName?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    { label, error, className = "", widthClassName = "w-full", id, ...props },
    ref
  ) => {
    const inputId = id || label?.toLowerCase().replace(/\s+/g, "-")

    return (
      <div className={widthClassName}>
        {label && (
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-gray-300 mb-1.5"
          >
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`
            ${widthClassName} px-4 py-2.5
            well rounded-[10px] text-white placeholder-slate-400/70
            hover:border-white/25
            focus:outline-none focus:ring-2 focus:ring-[#d64545]/70 focus:border-transparent
            disabled:opacity-50 disabled:cursor-not-allowed
            transition-all duration-200
            ${error ? "border-[#c23a3a] focus:ring-[#c23a3a]" : ""}
            ${className}
          `}
          {...props}
        />
        {error && <p className="mt-1.5 text-sm text-[#d64545]">{error}</p>}
      </div>
    )
  }
)

Input.displayName = "Input"
