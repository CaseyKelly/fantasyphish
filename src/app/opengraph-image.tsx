import { ImageResponse } from "next/og"

export const runtime = "edge"

export const alt = "FantasyPhish - Predict the Setlist"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

// The site's fonts, as files: the image is drawn on the server, which can't
// use the ones next/font gives the browser
async function loadFont(file: URL): Promise<ArrayBuffer> {
  const res = await fetch(file)
  return res.arrayBuffer()
}

export default async function Image() {
  const [display, body] = await Promise.all([
    loadFont(
      new URL("./fonts/BricolageGrotesque-ExtraBold.ttf", import.meta.url)
    ),
    loadFont(new URL("./fonts/InstrumentSans-Medium.ttf", import.meta.url)),
  ])

  return new ImageResponse(
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        // The site's backdrop: a dark room with stage-light washes
        backgroundColor: "#162731",
        backgroundImage:
          "radial-gradient(circle at 8% 0%, rgba(194, 58, 58, 0.38), rgba(194, 58, 58, 0) 55%), radial-gradient(circle at 92% 0%, rgba(47, 143, 157, 0.34), rgba(47, 143, 157, 0) 55%), radial-gradient(circle at 50% 115%, rgba(242, 193, 78, 0.16), rgba(242, 193, 78, 0) 55%), linear-gradient(180deg, #1d3442, #162731)",
        gap: 40,
      }}
    >
      {/* Donut Logo */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg
          width="200"
          height="200"
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <circle
            cx="60"
            cy="60"
            r="40"
            stroke="#c23a3a"
            strokeWidth="24"
            fill="none"
          />
        </svg>
      </div>

      {/* Title */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 12,
        }}
      >
        <div
          style={{
            fontFamily: "Bricolage Grotesque",
            fontSize: 92,
            fontWeight: 800,
            color: "#ffffff",
            letterSpacing: "-0.02em",
          }}
        >
          FantasyPhish
        </div>
        <div
          style={{
            fontFamily: "Instrument Sans",
            fontSize: 40,
            fontWeight: 500,
            color: "#a8b5c7",
          }}
        >
          Predict the Setlist
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        {
          name: "Bricolage Grotesque",
          data: display,
          weight: 800,
          style: "normal",
        },
        { name: "Instrument Sans", data: body, weight: 500, style: "normal" },
      ],
    }
  )
}
