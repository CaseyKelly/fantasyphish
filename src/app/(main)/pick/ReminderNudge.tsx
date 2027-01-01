import Link from "next/link"

/** Under the picker, for players with no pick reminders turned on. */
export function ReminderNudge({ username }: { username: string }) {
  return (
    <p className="text-center text-sm text-gray-400 mt-6">
      Want a reminder on show day if you haven&apos;t submitted picks yet? Set
      your notification preferences on{" "}
      <Link href={`/user/${username}`} className="text-[#f08a8a] underline">
        your profile
      </Link>
      .
    </p>
  )
}
