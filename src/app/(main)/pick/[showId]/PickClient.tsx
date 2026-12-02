"use client"

import type { ComponentProps } from "react"
import { SongPicker } from "@/components/SongPicker"
import { useShowLock } from "@/hooks/useShowLock"

type PickClientProps = ComponentProps<typeof SongPicker> & { lockTime: string }

export function PickClient({ lockTime, isLocked, ...props }: PickClientProps) {
  const locked = useShowLock({ isLocked, lockTime })
  return <SongPicker {...props} isLocked={locked} />
}
