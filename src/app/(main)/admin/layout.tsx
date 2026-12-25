/**
 * Admin pages list players' email addresses, so `ph-no-capture` keeps their
 * content out of PostHog recordings and click tracking (see
 * `src/lib/analytics.ts`).
 */
export default function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <div className="ph-no-capture">{children}</div>
}
