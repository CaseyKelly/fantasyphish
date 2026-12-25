/**
 * A small championship-style banner for Phish's 100th show at Madison Square
 * Garden, its zeros the FantasyPhish donut. It hangs from the top of the page
 * beside the title, so the caller gives it a `relative` parent.
 */
export function HundredShowsBanner({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 132 128"
      role="img"
      aria-label="100 shows at MSG, January 2, 2027"
      className={`h-24 w-[6.1875rem] overflow-visible min-[350px]:h-32 min-[350px]:w-[8.25rem] ${className}`}
    >
      {/* Long enough to reach the navbar, which covers the rest */}
      <path d="M20 -90V9M112 -90V9" stroke="#93a9b5" strokeWidth="2" />
      <path d="M5 9H127V126L66 110L5 126Z" fill="#facc15" />
      <path d="M121 9H127V126L121 124.4Z" fill="#d9a406" />
      <rect y="6" width="132" height="8" rx="4" fill="#93a9b5" />
      <g transform="translate(20 27) scale(0.8)">
        <path d="M4 10L14 3H20V37H11V14L4 18Z" fill="#4a2c05" />
        <g fill="none" stroke="#c23a3a" strokeWidth="9">
          <circle cx="46" cy="20" r="12.5" />
          <circle cx="86" cy="20" r="12.5" />
        </g>
      </g>
      <g fill="#4a2c05" textAnchor="middle" className="font-sans">
        <text x="63" y="78" fontSize="13" fontWeight="700">
          shows at MSG
        </text>
        <text x="63" y="96" fontSize="12" fontWeight="500">
          Jan 2, 2027
        </text>
      </g>
    </svg>
  )
}
