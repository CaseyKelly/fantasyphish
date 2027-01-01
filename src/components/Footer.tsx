import { FeedbackPanel } from "@/components/FeedbackPanel"

interface FooterProps {
  showFeedback?: boolean
}

export function Footer({ showFeedback = false }: FooterProps) {
  return (
    // The shadow carries the footer on down past the end of the page, for when
    // the page is pulled up. A shadow adds nothing to scroll to
    <footer className="border-t border-white/10 py-8 bg-[#14232c]/70 relative z-10 shadow-[0_100vh_0_100vh_rgb(20_35_44/0.7)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
        {showFeedback && <FeedbackPanel />}
        <p className="text-center text-sm text-gray-400 sm:text-left">
          Setlist data provided by{" "}
          <a
            href="https://phish.net"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#f08a8a] underline decoration-[#f08a8a]/40 underline-offset-2 hover:text-white"
          >
            phish.net
          </a>
        </p>
      </div>
    </footer>
  )
}
