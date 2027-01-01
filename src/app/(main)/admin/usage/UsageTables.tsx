"use client"

import { ReactNode, useState } from "react"
import { ChevronDown, ChevronUp } from "lucide-react"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { SortableTable, Column } from "@/components/admin/SortableTable"
import {
  UserEngagementRow,
  ShowParticipationRow,
  AchievementDistributionRow,
  JamLeaderboardRow,
  StreakRow,
} from "@/lib/admin-usage"
import { formatJamTime } from "@/lib/jam-game"

function formatDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "—"
}

/**
 * Sign-ins are only recorded from Nov 2026 on, and a 30-day session doesn't
 * re-login, so a blank means "no password sign-in since then", not "never".
 */
export function formatLastLogin(iso: string | null): string {
  return iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : "—"
}

function CollapsibleCard({
  title,
  description,
  defaultOpen = true,
  children,
}: {
  title: string
  description?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)

  const toggle = () => setOpen((o) => !o)

  return (
    <Card>
      <CardHeader
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            toggle()
          }
        }}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        className="flex cursor-pointer items-center justify-between gap-4 select-none"
      >
        <div>
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          {description && (
            <p className="text-sm text-slate-400">{description}</p>
          )}
        </div>
        {open ? (
          <ChevronUp className="h-5 w-5 flex-shrink-0 text-gray-400" />
        ) : (
          <ChevronDown className="h-5 w-5 flex-shrink-0 text-gray-400" />
        )}
      </CardHeader>
      {open && <CardContent>{children}</CardContent>}
    </Card>
  )
}

const engagementColumns: Column<UserEngagementRow>[] = [
  { key: "username", header: "User", sortable: true },
  { key: "email", header: "Email", sortable: true },
  {
    key: "signupDate",
    header: "Signed Up",
    sortable: true,
    render: (row) => formatDate(row.signupDate),
  },
  {
    key: "lastLoginAt",
    header: "Last Login",
    sortable: true,
    render: (row) => formatLastLogin(row.lastLoginAt),
  },
  {
    key: "emailVerified",
    header: "Verified",
    sortable: true,
    align: "center",
    render: (row) => (row.emailVerified ? "✓" : "—"),
  },
  {
    key: "submissionCount",
    header: "Submissions",
    sortable: true,
    align: "right",
  },
  {
    key: "lastSubmissionDate",
    header: "Last Submission",
    sortable: true,
    render: (row) => formatDate(row.lastSubmissionDate),
  },
  {
    key: "emailOptIn",
    header: "Email Reminders",
    sortable: true,
    align: "center",
    render: (row) => (row.emailOptIn ? "✓" : "—"),
  },
  {
    key: "pushCount",
    header: "Push Devices",
    sortable: true,
    align: "right",
  },
  {
    key: "jamScore",
    header: "Jam Best",
    sortable: true,
    align: "right",
    render: (row) =>
      row.jamScore === null ? "—" : formatJamTime(row.jamScore),
  },
  {
    key: "achievementCount",
    header: "Achievements",
    sortable: true,
    align: "right",
  },
  {
    key: "isAdmin",
    header: "Admin",
    sortable: true,
    align: "center",
    render: (row) => (row.isAdmin ? "✓" : "—"),
  },
]

const showColumns: Column<ShowParticipationRow>[] = [
  {
    key: "showDate",
    header: "Show Date",
    sortable: true,
    render: (row) => formatDate(row.showDate),
  },
  { key: "venue", header: "Venue", sortable: true },
  {
    key: "tourName",
    header: "Tour",
    sortable: true,
    render: (row) => row.tourName ?? "—",
  },
  {
    key: "submissionCount",
    header: "Submissions",
    sortable: true,
    align: "right",
  },
  {
    key: "participationPct",
    header: "Participation",
    sortable: true,
    align: "right",
    render: (row) => `${row.participationPct}%`,
  },
  {
    key: "isComplete",
    header: "Complete",
    sortable: true,
    align: "center",
    render: (row) => (row.isComplete ? "✓" : "—"),
  },
]

const achievementColumns: Column<AchievementDistributionRow>[] = [
  {
    key: "icon",
    header: "",
    align: "center",
    render: (row) => row.icon,
  },
  { key: "name", header: "Achievement", sortable: true },
  { key: "category", header: "Category", sortable: true },
  {
    key: "earnedCount",
    header: "Users Earned",
    sortable: true,
    align: "right",
  },
]

const jamColumns: Column<JamLeaderboardRow>[] = [
  { key: "username", header: "User", sortable: true },
  {
    key: "score",
    header: "Best Set",
    sortable: true,
    align: "right",
    render: (row) => formatJamTime(row.score),
  },
  {
    key: "achievedAt",
    header: "Date",
    sortable: true,
    render: (row) => formatDate(row.achievedAt),
  },
]

const streakColumns: Column<StreakRow>[] = [
  { key: "username", header: "User", sortable: true },
  {
    key: "currentStreak",
    header: "Current Streak",
    sortable: true,
    align: "right",
  },
  { key: "bestStreak", header: "Best Streak", sortable: true, align: "right" },
]

interface UsageTablesProps {
  engagementRows: UserEngagementRow[]
  showRows: ShowParticipationRow[]
  achievementRows: AchievementDistributionRow[]
  jamRows: JamLeaderboardRow[]
  streakRows: StreakRow[]
}

export function UsageTables({
  engagementRows,
  showRows,
  achievementRows,
  jamRows,
  streakRows,
}: UsageTablesProps) {
  const [engagementQuery, setEngagementQuery] = useState("")
  const normalizedQuery = engagementQuery.trim().toLowerCase()
  const filteredEngagementRows = normalizedQuery
    ? engagementRows.filter(
        (row) =>
          row.username.toLowerCase().includes(normalizedQuery) ||
          row.email.toLowerCase().includes(normalizedQuery)
      )
    : engagementRows

  return (
    <>
      <CollapsibleCard
        title="User Engagement"
        description="One row per user. Click a column header to sort. Last Login is the last password sign-in (recorded since Nov 2026; long sessions don't re-login)."
      >
        <div className="mb-4 sm:max-w-xs">
          <Input
            type="search"
            value={engagementQuery}
            onChange={(e) => setEngagementQuery(e.target.value)}
            placeholder="Search by username or email"
            aria-label="Search users"
          />
        </div>
        <SortableTable
          columns={engagementColumns}
          rows={filteredEngagementRows}
          rowKey={(row) => row.id}
          initialSortKey="signupDate"
          maxRows={normalizedQuery ? undefined : 10}
          emptyMessage={
            normalizedQuery ? "No users match your search." : "No users yet."
          }
        />
      </CollapsibleCard>

      <CollapsibleCard
        title="Show Participation"
        description="Most recent 25 shows. Participation is submissions ÷ current total users, so older shows will read low relative to today's userbase."
      >
        <SortableTable
          columns={showColumns}
          rows={showRows}
          rowKey={(row) => row.id}
          initialSortKey="showDate"
        />
      </CollapsibleCard>

      <CollapsibleCard
        title="Show Streaks"
        description="Consecutive locked shows with picks submitted. Users who've never submitted are omitted."
      >
        <SortableTable
          columns={streakColumns}
          rows={streakRows}
          rowKey={(row) => row.userId}
          initialSortKey="currentStreak"
          maxRows={10}
        />
      </CollapsibleCard>

      <CollapsibleCard
        title="Achievement Distribution"
        description="Sorted rarest first."
      >
        <SortableTable
          columns={achievementColumns}
          rows={achievementRows}
          rowKey={(row) => row.id}
          initialSortKey="earnedCount"
          initialSortDir="asc"
        />
      </CollapsibleCard>

      <CollapsibleCard
        title="Stretch the Jam Leaderboard"
        description="Top 25 personal bests, as total jam time for a set."
      >
        <SortableTable
          columns={jamColumns}
          rows={jamRows}
          rowKey={(row) => row.userId}
          initialSortKey="score"
        />
      </CollapsibleCard>
    </>
  )
}
