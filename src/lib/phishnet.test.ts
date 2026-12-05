import { describe, it, expect } from "vitest"
import {
  normalizeSongName,
  stripSetlistHtml,
  extractTimezone,
  type PhishNetShow,
} from "./phishnet"

describe("normalizeSongName", () => {
  it("strips punctuation", () => {
    expect(normalizeSongName("Tweezer's Reprise!")).toBe("tweezers reprise")
  })

  it("collapses internal whitespace and trims", () => {
    expect(normalizeSongName("  Harry   Hood  ")).toBe("harry hood")
  })

  it("lowercases", () => {
    expect(normalizeSongName("YEM")).toBe("yem")
  })

  it("normalizes differently-punctuated variants of the same name to equal strings", () => {
    expect(normalizeSongName("Tweezer's Reprise!")).toBe(
      normalizeSongName("tweezers reprise")
    )
  })
})

describe("stripSetlistHtml", () => {
  it("returns an empty string for null/undefined/empty input", () => {
    expect(stripSetlistHtml(null)).toBe("")
    expect(stripSetlistHtml(undefined)).toBe("")
    expect(stripSetlistHtml("")).toBe("")
  })

  it("converts <p> paragraph breaks to blank lines", () => {
    expect(stripSetlistHtml("<p>First</p><p>Second</p>")).toBe(
      "First\n\nSecond"
    )
  })

  it("converts <br> to a newline", () => {
    expect(stripSetlistHtml("Line one<br>Line two")).toBe("Line one\nLine two")
  })

  it("converts a <sup> footnote marker into bracketed text", () => {
    expect(stripSetlistHtml("Tweezer<sup>1</sup>")).toBe("Tweezer [1]")
  })

  it("keeps link text but drops the href", () => {
    expect(
      stripSetlistHtml('<a href="https://evil.example/x">Harry Hood</a>')
    ).toBe("Harry Hood")
  })

  it("decodes all mapped HTML entities", () => {
    expect(
      stripSetlistHtml(
        "Rock &amp; Roll &lt;tag&gt; &quot;q&quot; &#39;a&#39; &apos;b&apos; a&nbsp;b"
      )
    ).toBe(`Rock & Roll <tag> "q" 'a' 'b' a b`)
  })

  it("collapses 3+ consecutive newlines to exactly 2", () => {
    expect(stripSetlistHtml("<p>A</p><p></p><p>B</p>")).toBe("A\n\nB")
  })

  it("trims leading/trailing whitespace", () => {
    expect(stripSetlistHtml("  <p>  Hello  </p>  ")).toBe("Hello")
  })
})

describe("extractTimezone", () => {
  it("delegates to getTimezoneForLocation using the show's state", () => {
    const show: PhishNetShow = {
      showid: 1,
      showdate: "2025-07-04",
      venue: "Test Venue",
      city: "Burlington",
      state: "VT",
      country: "USA",
      setlistnotes: "",
      tour_name: "Summer Tour",
      tourid: 1,
      artistid: 1,
      artist_name: "Phish",
    }
    expect(extractTimezone(show)).toBe("America/New_York")
  })
})
