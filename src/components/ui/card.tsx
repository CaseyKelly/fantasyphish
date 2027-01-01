import { ReactNode, HTMLAttributes } from "react"
import { cn } from "@/lib/cn"

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  className?: string
  blur?: boolean
}

export function Card({
  children,
  className = "",
  blur = true,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        "surface rounded-2xl",
        blur && "backdrop-blur-xl",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({ children, className = "", ...props }: CardProps) {
  return (
    <div
      className={cn("px-4 py-3 border-b border-white/10 sm:px-6", className)}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardContent({ children, className = "", ...props }: CardProps) {
  return (
    <div className={cn("px-4 py-4 sm:px-6", className)} {...props}>
      {children}
    </div>
  )
}

export function CardFooter({ children, className = "", ...props }: CardProps) {
  return (
    <div
      className={cn("px-4 py-3 border-t border-white/10 sm:px-6", className)}
      {...props}
    >
      {children}
    </div>
  )
}
