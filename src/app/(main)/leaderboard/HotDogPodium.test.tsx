// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest"
import { act, render, screen, within } from "@testing-library/react"
import { HotDogPodium } from "./HotDogPodium"
import type { LeaderboardEntry } from "@/lib/leaderboard"

const NEW_YEAR = new Date("2027-01-01T05:00:00Z")

const entry = (
  username: string,
  rank: number,
  totalPoints: number
): LeaderboardEntry => ({
  userId: username,
  username,
  totalPoints,
  showsPlayed: 1,
  avgPoints: totalPoints,
  rank,
  showStreak: null,
  picksByShow: [],
})

const TOP_THREE = [
  entry("alice", 1, 7),
  entry("bob", 2, 5),
  entry("carol", 3, 4),
]

const podium = () => screen.getByRole("region", { name: "Leaderboard podium" })
const names = () =>
  within(podium())
    .getAllByRole("link")
    .map((link) => link.getAttribute("aria-label"))
/** The rank drawn on each rider, back to front */
const riders = () =>
  Array.from(podium().querySelectorAll("svg text")).map((t) => t.textContent)

afterEach(() => {
  vi.useRealTimers()
})

describe("HotDogPodium", () => {
  it("seats first place at the front, with everyone's name, points and profile", () => {
    render(<HotDogPodium podium={TOP_THREE} />)
    expect(names()).toEqual([
      "3rd place: carol",
      "2nd place: bob",
      "1st place: alice",
    ])
    expect(riders()).toEqual(["3", "2", "1"])
    expect(within(podium()).getByText("7")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /alice/ })).toHaveAttribute(
      "href",
      "/user/alice"
    )
  })

  it("puts tied players side by side in one spot", () => {
    render(
      <HotDogPodium
        podium={[
          entry("alice", 1, 7),
          entry("bob", 2, 5),
          entry("carol", 2, 5),
        ]}
      />
    )
    expect(names()).toEqual([
      "Tied for 2nd place: bob",
      "Tied for 2nd place: carol",
      "1st place: alice",
    ])
    expect(riders()).toEqual(["2", "2", "1"])
    expect(screen.getByText("Tied for 2nd")).toBeInTheDocument()
  })

  it("counts the rest of a big tie instead of drawing them all", () => {
    render(
      <HotDogPodium
        podium={["a", "b", "c", "d", "e"].map((name) => entry(name, 1, 1))}
      />
    )
    expect(names()).toHaveLength(3)
    expect(riders()).toEqual(["1", "1", "1"])
    expect(screen.getByText("+2 more")).toBeInTheDocument()
  })

  it("gives a whole spot to each rank held, down to a single one", () => {
    const { rerender } = render(
      <HotDogPodium podium={[entry("alice", 1, 7), entry("bob", 2, 5)]} />
    )
    expect(names()).toEqual(["2nd place: bob", "1st place: alice"])
    expect(riders()).toEqual(["2", "1"])

    rerender(<HotDogPodium podium={[entry("alice", 1, 7)]} />)
    expect(names()).toEqual(["1st place: alice"])
    expect(riders()).toEqual(["1"])
  })

  it("flies empty with nobody on the podium", () => {
    render(<HotDogPodium podium={[]} />)
    expect(within(podium()).queryAllByRole("link")).toEqual([])
    expect(riders()).toEqual([])
  })

  it("has no countdown except on New Year's Eve", () => {
    render(<HotDogPodium podium={TOP_THREE} />)
    expect(screen.queryByText("New Year's Eve")).toBeNull()
  })

  it("counts down to midnight, then wishes everyone a happy new year", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2027-01-01T03:59:59Z"))
    render(<HotDogPodium podium={TOP_THREE} newYear={NEW_YEAR} />)
    expect(screen.getByText("New Year's Eve")).toBeInTheDocument()
    expect(screen.getByRole("timer")).toHaveTextContent("1:00:01")

    act(() => vi.advanceTimersByTime(2000))
    expect(screen.getByRole("timer")).toHaveTextContent("59:59")

    act(() => vi.advanceTimersByTime(59 * 60_000 + 59_000))
    expect(screen.queryByRole("timer")).toBeNull()
    expect(screen.getByText("Happy New Year!")).toBeInTheDocument()
  })
})
