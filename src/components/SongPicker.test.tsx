// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  render,
  screen,
  fireEvent,
  act,
  waitFor,
  within,
} from "@testing-library/react"

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }))
vi.mock("@/lib/pickDraft", () => ({
  GUEST_DRAFT_ID: "guest",
  clearAllGuestDrafts: vi.fn(),
  clearOtherGuestDrafts: vi.fn(),
  readPickDraft: vi.fn(() => null),
  writePickDraft: vi.fn(),
  clearPickDraft: vi.fn(),
}))

import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { track } from "@/lib/analytics"
import {
  readPickDraft,
  writePickDraft,
  clearPickDraft,
  clearAllGuestDrafts,
  clearOtherGuestDrafts,
  type PickDraft,
} from "@/lib/pickDraft"
import type { ShowStatus } from "@/lib/show-state"
import type { PickOutcome, PickView } from "@/lib/pick-view"
import { SongPicker } from "./SongPicker"

const push = vi.fn()
const refresh = vi.fn()
const fetchMock = vi.fn()

const songs = Array.from({ length: 15 }, (_, i) => ({
  id: `s${i}`,
  name: `Song ${String.fromCharCode(65 + i)}`,
  slug: `song-${i}`,
  artist: i === 14 ? "Trey" : "Phish",
  timesPlayed: 10,
  gap: i === 0 ? 0 : i === 1 ? null : i,
  lastPlayed: null,
  playedThisRun: false,
}))
const name = (i: number) => songs[i].name

const show = {
  id: "show-1",
  venue: "MSG",
  city: "New York",
  state: "NY",
  showDate: "2025-07-04T00:00:00.000Z",
  country: "",
  lockTime: "2099-07-04T23:00:00.000Z",
  status: "open" as ShowStatus,
  timezone: "America/New_York",
  tour: null,
  // One set keeps these flows at one opener, one encore and 11 regular picks
  setCount: 1,
}
const locked = { ...show, status: "locked" as const }
const final = { ...show, status: "final" as const }

type PickType = "OPENER" | "ENCORE" | "REGULAR"
function pick(
  i: number,
  pickType: PickType,
  extra: Record<string, unknown> = {}
) {
  return { songId: songs[i].id, songName: songs[i].name, pickType, ...extra }
}
function fullPicks(extra: (i: number) => Record<string, unknown> = () => ({})) {
  return [
    pick(0, "OPENER", extra(0)),
    pick(1, "ENCORE", extra(1)),
    ...Array.from({ length: 11 }, (_, k) =>
      pick(k + 2, "REGULAR", extra(k + 2))
    ),
  ]
}

/** The server's pick view of fullPicks(), with outcomes by song index. */
function lockedView(
  scored: Record<number, [PickOutcome, number]> = {},
  totalPoints: number | null = null,
  openerSong = 0
): PickView {
  const row = (i: number, label: string) => {
    const [outcome, points] = scored[i] ?? ["pending", 0]
    return { id: `p${i}`, songName: name(i), label, outcome, points }
  }
  return {
    openers: [row(openerSong, "Opener")],
    encore: row(1, "Encore"),
    regulars: Array.from({ length: 11 }, (_, k) => row(k + 2, "Regular")),
    totalPoints,
  }
}

function songButton(songName: string): HTMLElement {
  const match = screen
    .getAllByRole("button")
    .find(
      (b) =>
        b.hasAttribute("aria-pressed") &&
        b.querySelector("p")?.textContent === songName
    )
  if (!match) throw new Error(`No song button for ${songName}`)
  return match
}

function setWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  })
}

function selectAllDesktop() {
  fireEvent.click(songButton(name(0)))
  fireEvent.click(songButton(name(1)))
  for (let i = 2; i < 13; i++) fireEvent.click(songButton(name(i)))
}

/** The progress events of someone choosing all 13 songs, one by one */
function progress(guest: boolean) {
  return Array.from({ length: 13 }, (_, i) => [
    "picks_progressed",
    { show_id: "show-1", guest, picked: i + 1, total: 13 },
  ])
}

function json(body: unknown, ok = true) {
  return { ok, json: async () => body }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ push, refresh } as never)
  vi.mocked(readPickDraft).mockReturnValue(null)
  vi.stubGlobal("fetch", fetchMock)
  setWidth(1024)
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("SongPicker (desktop)", () => {
  it("renders the show header and gap hints", () => {
    render(<SongPicker show={show} songs={songs} />)
    expect(screen.getByText("Make Your Picks")).toBeInTheDocument()
    expect(screen.getByText("July 4, 2025")).toBeInTheDocument()
    expect(screen.getByText("New York, NY")).toBeInTheDocument()
    expect(
      screen.getByText(/Picks lock at 7 PM ET on Jul 4/)
    ).toBeInTheDocument()
    expect(
      within(songButton(name(0))).getByText("1 show ago")
    ).toBeInTheDocument()
    expect(
      within(songButton(name(2))).getByText("3 shows ago")
    ).toBeInTheDocument()
    expect(within(songButton(name(1))).queryByText(/played/)).toBeNull()
    expect(screen.getByText("Complete your picks")).toBeInTheDocument()
  })

  it("dims a song played this run and says so, but still lets you pick it", () => {
    const marked = songs.map((s, i) => ({ ...s, playedThisRun: i < 2 }))
    render(<SongPicker show={show} songs={marked} />)

    // Whether or not it has a gap
    for (const i of [0, 1]) {
      const row = songButton(name(i))
      expect(within(row).getByText("played this run")).toBeInTheDocument()
      expect(within(row).queryByText(/ago/)).toBeNull()
      expect(row).toHaveClass("text-white/55")
      expect(row).toBeEnabled()
    }
    expect(songButton(name(2))).not.toHaveClass("text-white/55")

    fireEvent.click(songButton(name(0)))
    const picked = songButton(name(0))
    expect(picked).toHaveAttribute("aria-pressed", "true")
    expect(picked).not.toHaveClass("text-white/55")
  })

  it("hides songs played this run, but a search still finds them", () => {
    const marked = songs.map((s, i) => ({ ...s, playedThisRun: i < 2 }))
    render(<SongPicker show={show} songs={marked} />)
    const row = (i: number) =>
      screen.queryByRole("button", { name: new RegExp(`^${name(i)}`) })

    expect(screen.getByText("2 songs played this run")).toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", { name: "Hide songs played this run" })
    )
    expect(screen.getByText("2 songs from this run hidden")).toBeInTheDocument()
    expect(row(0)).toBeNull()
    expect(row(1)).toBeNull()

    const search = screen.getByLabelText("Search songs")
    fireEvent.change(search, { target: { value: name(0) } })
    expect(row(0)).toBeEnabled()
    expect(screen.queryByText(/from this run hidden/)).toBeNull()
    fireEvent.change(search, { target: { value: "" } })

    // Still hidden for the next pick
    fireEvent.click(songButton(name(2)))
    expect(row(0)).toBeNull()

    fireEvent.click(
      screen.getByRole("button", { name: "Show songs played this run" })
    )
    expect(row(0)).toBeInTheDocument()
  })

  it("counts a single song played this run as one song", () => {
    const marked = songs.map((s, i) => ({ ...s, playedThisRun: i === 0 }))
    render(<SongPicker show={show} songs={marked} />)
    expect(screen.getByText("1 song played this run")).toBeInTheDocument()
  })

  describe("rotation filter", () => {
    // Song A played this run, B unknown, C in rotation, D rare, E and F bust-outs
    const gaps = [0, null, 4, 60, 300, 150]
    const mixed = songs.slice(0, gaps.length).map((s, i) => ({
      ...s,
      gap: gaps[i],
      playedThisRun: i === 0,
    }))
    const filter = (label: string) =>
      screen.getByRole("button", { name: label })
    const listed = () =>
      screen
        .getAllByRole("button")
        .filter((b) => b.hasAttribute("aria-pressed") && b.querySelector("p"))
        .map((b) => b.querySelector("p")?.textContent)

    it("lists the songs in one rotation, and a search looks past it", () => {
      render(<SongPicker show={show} songs={mixed} />)
      expect(filter("All")).toHaveAttribute("aria-pressed", "true")
      expect(listed()).toHaveLength(6)

      fireEvent.click(filter("In rotation"))
      expect(filter("In rotation")).toHaveAttribute("aria-pressed", "true")
      expect(filter("All")).toHaveAttribute("aria-pressed", "false")
      expect(listed()).toEqual([name(0), name(2)])

      // Hiding works alongside it
      fireEvent.click(
        screen.getByRole("button", { name: "Hide songs played this run" })
      )
      expect(listed()).toEqual([name(2)])

      fireEvent.click(filter("Rare"))
      expect(listed()).toEqual([name(3)])
      expect(screen.queryByText(/this run/)).toBeNull()

      // The most recently played first
      fireEvent.click(filter("Bust-outs"))
      expect(listed()).toEqual([name(5), name(4)])

      fireEvent.change(screen.getByLabelText("Search songs"), {
        target: { value: name(2) },
      })
      expect(listed()).toEqual([name(2)])
      expect(screen.queryByRole("group", { name: "Filter songs" })).toBeNull()
    })

    it("starts the next slot from every song", () => {
      render(<SongPicker show={show} songs={mixed} />)
      fireEvent.click(filter("Rare"))
      fireEvent.click(songButton(name(3)))
      expect(filter("All")).toHaveAttribute("aria-pressed", "true")
      expect(listed()).toHaveLength(6)
    })

    it("stays on between regular picks on a phone, until the list closes", async () => {
      setWidth(500)
      render(<SongPicker show={show} songs={mixed} />)
      const open = () =>
        fireEvent.click(screen.getByText("Regular Picks").closest("button")!)
      open()
      fireEvent.click(filter("Bust-outs"))
      fireEvent.click(songButton(name(5)))
      expect(listed()).toEqual([name(5), name(4)])

      fireEvent.click(screen.getByRole("button", { name: "Close" }))
      open()
      expect(listed()).toHaveLength(6)
    })

    it("isn't offered when no song's last play is known", () => {
      const unknown = songs.map((s) => ({ ...s, gap: null }))
      render(<SongPicker show={show} songs={unknown} />)
      expect(screen.queryByRole("group", { name: "Filter songs" })).toBeNull()
    })
  })

  it("offers no hiding when nothing was played this run", () => {
    render(<SongPicker show={show} songs={songs} />)
    expect(
      screen.queryByRole("button", { name: /songs played this run/ })
    ).toBeNull()
  })

  it("walks through opener, encore, and regular picks, then submits", async () => {
    fetchMock.mockResolvedValue(json({ message: "Saved!" }))
    render(<SongPicker show={show} songs={songs} userId="u1" />)

    fireEvent.click(songButton(name(0)))
    // Opener chosen: the encore section opens next
    expect(screen.getByText("Encore Pick").closest("button")).toHaveAttribute(
      "aria-expanded",
      "true"
    )
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
    expect(
      screen.getByText("12 picks remaining — not yet saved")
    ).toBeInTheDocument()

    fireEvent.click(songButton(name(1)))
    for (let i = 2; i < 13; i++) fireEvent.click(songButton(name(i)))

    // Regular section collapses once all 11 are picked
    expect(screen.getByText("Complete")).toBeInTheDocument()
    expect(
      screen.getByText("Click submit to save your picks")
    ).toBeInTheDocument()

    const submit = screen.getByRole("button", { name: /Submit Picks/ })
    expect(submit).toBeEnabled()
    await act(async () => {
      fireEvent.click(submit)
    })

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.showId).toBe("show-1")
    expect(body.picks).toHaveLength(13)
    expect(toast.success).toHaveBeenCalledWith("Saved!")
    expect(clearPickDraft).toHaveBeenCalledWith("u1", "show-1")
    expect(push).toHaveBeenCalledWith("/picks")
    expect(screen.getByText("Picks saved!")).toBeInTheDocument()
    const properties = { show_id: "show-1", guest: false, editing: false }
    expect(vi.mocked(track).mock.calls).toEqual([
      ["picks_started", properties],
      ...progress(false),
      ["picks_saved", properties],
    ])
  })

  it("clears the saved banner after 3 seconds and when picks change again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    fetchMock.mockResolvedValue(json({}))
    const onSubmitSuccess = vi.fn()
    render(
      <SongPicker show={show} songs={songs} onSubmitSuccess={onSubmitSuccess} />
    )
    selectAllDesktop()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Submit Picks/ }))
    })
    expect(onSubmitSuccess).toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalledWith("Picks submitted successfully!")
    expect(screen.getByText("Picks saved!")).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.queryByText("Picks saved!")).not.toBeInTheDocument()

    // Saving again, then removing a pick, also clears it
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Submit Picks/ }))
    })
    fireEvent.click(screen.getByText(/Regular Picks/))
    fireEvent.click(screen.getByRole("button", { name: `Remove ${name(2)}` }))
    expect(screen.queryByText("Picks saved!")).not.toBeInTheDocument()
  })

  it("moves from one set's opener to the next, then the encore", () => {
    render(<SongPicker show={{ ...show, setCount: 2 }} songs={songs} />)
    const open = () =>
      screen
        .getAllByRole("button", { expanded: true })
        .map((b) => b.getAttribute("aria-controls"))

    expect(open()).toEqual(["picker-panel-opener-1"])
    fireEvent.click(songButton(name(0)))
    expect(open()).toEqual(["picker-panel-opener-2"])
    fireEvent.click(songButton(name(1)))
    expect(open()).toEqual(["picker-panel-encore"])
  })

  it("shows server and network errors", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: "Show locked" }, false))
      .mockResolvedValueOnce(json({}, false))
      .mockRejectedValueOnce(new Error("offline"))
    render(<SongPicker show={show} songs={songs} />)
    selectAllDesktop()
    const submit = screen.getByRole("button", { name: /Submit Picks/ })
    await act(async () => {
      fireEvent.click(submit)
    })
    expect(toast.error).toHaveBeenLastCalledWith("Show locked")
    await act(async () => {
      fireEvent.click(submit)
    })
    expect(toast.error).toHaveBeenLastCalledWith("Failed to submit picks")
    await act(async () => {
      fireEvent.click(submit)
    })
    expect(toast.error).toHaveBeenLastCalledWith("An unexpected error occurred")
  })

  it("hands picks to onGuestSubmit in guest mode", () => {
    const onGuestSubmit = vi.fn()
    render(
      <SongPicker
        show={show}
        songs={songs}
        guestMode
        onGuestSubmit={onGuestSubmit}
      />
    )
    expect(screen.queryByText("Make Your Picks")).not.toBeInTheDocument()
    selectAllDesktop()
    fireEvent.click(screen.getByRole("button", { name: /Submit Picks/ }))
    expect(onGuestSubmit.mock.calls[0][0]).toHaveLength(13)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(vi.mocked(track).mock.calls).toEqual([
      ["picks_started", { show_id: "show-1", guest: true, editing: false }],
      ...progress(true),
      ["guest_signup_prompted", { show_id: "show-1" }],
    ])
  })

  it("removes opener and encore picks and toggles sections", () => {
    render(<SongPicker show={show} songs={songs} />)

    fireEvent.click(songButton(name(0)))
    fireEvent.click(songButton(name(1)))
    // Re-open the encore section to remove the pick
    const encoreHeader = screen.getByText("Encore Pick").closest("button")!
    fireEvent.click(encoreHeader)
    expect(encoreHeader).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(screen.getByText(`Remove: ${name(1)}`))
    expect(screen.getAllByText("Not selected")).toHaveLength(1)

    const openerHeader = screen.getByText("Opener Pick").closest("button")!
    fireEvent.click(openerHeader)
    fireEvent.click(screen.getByText(`Remove: ${name(0)}`))
    expect(screen.getAllByText("Not selected")).toHaveLength(2)
    fireEvent.click(openerHeader)
    expect(openerHeader).toHaveAttribute("aria-expanded", "false")
  })

  it("filters songs by name or artist and clears the search", () => {
    render(<SongPicker show={show} songs={songs} />)
    const search = screen.getByRole("textbox", { name: "Search songs" })
    fireEvent.change(search, { target: { value: "trey" } })
    expect(songButton(name(14))).toBeInTheDocument()
    expect(() => songButton(name(0))).toThrow()
    fireEvent.change(search, { target: { value: "zzz" } })
    expect(screen.getByText("No songs found")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }))
    expect(search).toHaveValue("")
  })

  it("tracks unsaved edits to an existing submission", () => {
    render(<SongPicker show={show} songs={songs} existingPicks={fullPicks()} />)
    expect(screen.getByText("Picks saved")).toBeInTheDocument()
    expect(screen.getByText("All picks completed")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Update Picks/ })).toBeEnabled()

    // Swap the opener for another song
    fireEvent.click(screen.getByText(`Remove: ${name(0)}`))
    fireEvent.click(songButton(name(13)))
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
    expect(
      screen.getByText("Click update to save your changes")
    ).toBeInTheDocument()
    // Swapping a song is an edit, not progress
    expect(vi.mocked(track).mock.calls).toEqual([
      ["picks_started", { show_id: "show-1", guest: false, editing: true }],
    ])
  })

  it("detects a swapped regular pick as unsaved", () => {
    render(<SongPicker show={show} songs={songs} existingPicks={fullPicks()} />)
    fireEvent.click(screen.getByText(/Regular Picks/))
    fireEvent.click(screen.getByRole("button", { name: `Remove ${name(2)}` }))
    fireEvent.click(songButton(name(13)))
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument()
    // Encore change is detected too
    fireEvent.click(screen.getByText("Encore Pick").closest("button")!)
    fireEvent.click(screen.getByText(`Remove: ${name(1)}`))
    expect(
      screen.getByText("1 pick remaining — not yet saved")
    ).toBeInTheDocument()
  })
})

describe("SongPicker locked panel", () => {
  it("tells users without picks that picks are closed, with a guest sign-up link", () => {
    const { rerender } = render(<SongPicker show={locked} songs={songs} />)
    expect(screen.getByText("Picks Locked")).toBeInTheDocument()
    expect(
      screen.getByText("Live scoring starts with the first song")
    ).toBeInTheDocument()
    expect(screen.queryByText("LIVE")).toBeNull()
    expect(screen.getByText("Picks Are Closed")).toBeInTheDocument()
    expect(screen.queryByText("Sign Up To Play")).not.toBeInTheDocument()
    // Song buttons are disabled while locked
    expect(songButton(name(0))).toBeDisabled()
    fireEvent.click(songButton(name(0)))

    rerender(<SongPicker show={final} songs={songs} guestMode />)
    expect(screen.getByText("Sign Up To Play")).toHaveAttribute(
      "href",
      "/register"
    )
  })

  it("doesn't say a locked show has started", () => {
    const { rerender } = render(<SongPicker show={locked} songs={songs} />)
    expect(
      screen.getByText(/^Picks are closed for everyone\./)
    ).toBeInTheDocument()
    rerender(
      <SongPicker
        show={locked}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView()}
      />
    )
    expect(
      screen.getByText(
        "Picks can no longer be changed. Scores update live once the show starts."
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/has started/)).toBeNull()
  })

  it("says a live show has started, with or without picks", () => {
    const live = { ...show, status: "live" as const }
    const { rerender } = render(<SongPicker show={live} songs={songs} />)
    expect(
      screen.getByText(/^This show has started, so picks are closed/)
    ).toBeInTheDocument()
    rerender(
      <SongPicker
        show={live}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView()}
      />
    )
    expect(
      screen.getByText(/^The show has started and picks can no longer/)
    ).toBeInTheDocument()
  })

  it("heads a live show with the LIVE badge", () => {
    render(<SongPicker show={{ ...show, status: "live" }} songs={songs} />)
    expect(screen.getByText("Show In Progress")).toBeInTheDocument()
    expect(screen.getByText("LIVE")).toBeInTheDocument()
    expect(screen.queryByText(/Picks lock at/)).toBeNull()
  })

  it("names the tour under the heading when the show has one", () => {
    const tour = { id: "t", name: "NYE Run", startDate: "", endDate: null }
    render(<SongPicker show={{ ...show, tour }} songs={songs} />)
    expect(screen.getByText("NYE Run")).toBeInTheDocument()
  })

  it("heads a final show with a link to its results, not LIVE", () => {
    render(<SongPicker show={final} songs={songs} />)
    expect(screen.getByText("Final Results")).toBeInTheDocument()
    expect(screen.queryByText("LIVE")).toBeNull()
    expect(screen.getByText("See your results")).toHaveAttribute(
      "href",
      "/results_detail/show-1"
    )
  })

  it("says the show is over for completed shows without picks", () => {
    render(<SongPicker show={final} songs={songs} />)
    expect(screen.getByText("That One's In The Books")).toBeInTheDocument()
  })

  it("shows saved picks before scoring starts", () => {
    render(
      <SongPicker
        show={locked}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView()}
      />
    )
    expect(screen.getByText("Your Picks Are Locked In")).toBeInTheDocument()
    expect(screen.getByText("Your picks are saved")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Update Picks/ })).toBeNull()
  })

  it("shows picks saved while the page was open", () => {
    const props = { show, songs }
    const { rerender } = render(
      <SongPicker
        {...props}
        existingPicks={fullPicks()}
        pickView={lockedView()}
      />
    )
    // Saving reloads the page's data, pick view included
    const updated = [pick(13, "OPENER"), ...fullPicks().slice(1)]
    rerender(
      <SongPicker
        {...props}
        show={locked}
        existingPicks={updated}
        pickView={lockedView({}, null, 13)}
      />
    )
    const panel = screen.getByText("Your Picks Are Locked In").closest("div")!
    expect(within(panel).getByText(name(13))).toBeInTheDocument()
    expect(within(panel).queryByText(name(0))).toBeNull()
  })

  it("draws each pick with its label, outcome mark and the total", () => {
    render(
      <SongPicker
        show={final}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView(
          { 0: ["slotHit", 3], 1: ["missed", 0], 2: ["played", 1] },
          4
        )}
      />
    )
    expect(screen.getByText("Opener")).toBeInTheDocument()
    expect(screen.getByText("Slot hit, 3 points")).toBeInTheDocument()
    expect(screen.getByText("Missed, 0 points")).toBeInTheDocument()
    expect(screen.getByText("Played, 1 point")).toBeInTheDocument()
    expect(screen.getByText("Final score:")).toBeInTheDocument()
    expect(screen.getByText("4 pts")).toBeInTheDocument()
  })

  it("sets an opener pick played outside its slot apart from a regular pick", () => {
    render(
      <SongPicker
        show={final}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView({ 0: ["played", 1], 2: ["played", 1] }, 2)}
      />
    )
    expect(screen.getByText("Played elsewhere, 1 point")).toBeInTheDocument()
    expect(screen.getByText("Played, 1 point")).toBeInTheDocument()
  })

  it("refreshes the pick view every minute until the show is final", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    fetchMock
      .mockResolvedValueOnce(json({}, false))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        json({
          show: { status: "live" },
          submission: { id: "sub-1" },
          pickView: lockedView({ 0: ["slotHit", 3] }, 3),
        })
      )
      .mockResolvedValueOnce(
        json({
          show: { status: "final" },
          submission: { id: "sub-1" },
          pickView: lockedView({ 0: ["slotHit", 3], 1: ["missed", 0] }, 3),
        })
      )

    render(
      <SongPicker
        show={locked}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView()}
      />
    )

    const tick = async () => {
      await act(async () => {
        vi.advanceTimersByTime(60 * 1000)
      })
    }
    await tick()
    await tick()
    expect(console.error).toHaveBeenCalledWith(
      "Error refreshing live scoring:",
      expect.any(Error)
    )
    expect(screen.getByText("Picks Locked")).toBeInTheDocument()
    expect(screen.getByText("Your picks are saved")).toBeInTheDocument()
    await tick()
    expect(screen.getByText("Score so far:")).toBeInTheDocument()
    expect(screen.getByText("3 pts")).toBeInTheDocument()
    expect(screen.getByText("Slot hit, 3 points")).toBeInTheDocument()
    expect(screen.getByText("Show In Progress")).toBeInTheDocument()
    await tick()
    expect(screen.getByText("Final Results")).toBeInTheDocument()
    expect(
      screen.getByText("The show is over — here's how you did!")
    ).toBeInTheDocument()
    expect(screen.getByText("Missed, 0 points")).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith("/api/results/show-1")

    // Refreshing stops once final
    await tick()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it("keeps the player's picks when a refresh answers as signed out", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    // What /api/results sends anyone signed out: the show, and no picks
    fetchMock.mockResolvedValueOnce(
      json({
        show: { status: "live" },
        submission: null,
        pickView: {
          openers: [],
          encore: null,
          regulars: [],
          totalPoints: null,
        },
      })
    )
    render(
      <SongPicker
        show={locked}
        songs={songs}
        existingPicks={fullPicks()}
        pickView={lockedView({ 0: ["slotHit", 3] }, 3)}
      />
    )
    await act(async () => {
      vi.advanceTimersByTime(60 * 1000)
    })
    expect(screen.getByText("Show In Progress")).toBeInTheDocument()
    expect(screen.getByText("Slot hit, 3 points")).toBeInTheDocument()
  })
})

describe("SongPicker (mobile)", () => {
  beforeEach(() => {
    setWidth(375)
  })

  it("picks opener and encore through modal dialogs", () => {
    render(<SongPicker show={show} songs={songs} />)
    expect(screen.queryByRole("textbox")).toBeNull()

    fireEvent.click(screen.getByText("Opener Pick").closest("button")!)
    let dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Select Opener")).toBeInTheDocument()
    expect(document.body.style.overflow).toBe("hidden")
    fireEvent.click(songButton(name(0)))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.body.style.overflow).toBe("")

    // Reopen: current selection can be cleared
    fireEvent.click(screen.getByText("Opener Pick").closest("button")!)
    fireEvent.click(screen.getByText(`Current: ${name(0)}`))
    expect(screen.queryByText(`Current: ${name(0)}`)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Close" }))

    fireEvent.click(screen.getByText("Encore Pick").closest("button")!)
    dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Select Encore")).toBeInTheDocument()
    fireEvent.click(songButton(name(1)))
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("selects 11 regular picks in the modal, with search and removal", () => {
    render(<SongPicker show={show} songs={songs} />)
    fireEvent.click(screen.getByText("Regular Picks").closest("button")!)
    const search = screen.getByRole("textbox", { name: "Search songs" })
    fireEvent.change(search, { target: { value: name(2) } })
    fireEvent.click(songButton(name(2)))
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }))
    expect(screen.getByText("Selected (1/11):")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: `Remove ${name(2)}` }))
    expect(screen.queryByText(/Selected \(/)).toBeNull()

    for (let i = 2; i < 13; i++) fireEvent.click(songButton(name(i)))
    // Closing after the 11th clears the search box for next time
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.click(screen.getByText("Regular Picks").closest("button")!)
    expect(
      screen.getByText("All 11 regular picks selected!")
    ).toBeInTheDocument()
  })

  it("starts a new search from the top of the list", () => {
    render(<SongPicker show={show} songs={songs} />)
    fireEvent.click(screen.getByText("Opener Pick").closest("button")!)
    const list = songButton(name(0)).parentElement!
    list.scrollTop = 200

    fireEvent.change(screen.getByRole("textbox", { name: "Search songs" }), {
      target: { value: "song" },
    })
    expect(list.scrollTop).toBe(0)

    // Picking from a search closes the list and clears the search with it
    fireEvent.click(songButton(name(0)))
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.click(screen.getByText("Encore Pick").closest("button")!)
    expect(screen.getByRole("textbox", { name: "Search songs" })).toHaveValue(
      ""
    )
  })

  it("scrolls the line of regular picks to the newest one", () => {
    const width = vi
      .spyOn(Element.prototype, "scrollWidth", "get")
      .mockReturnValue(500)
    render(<SongPicker show={show} songs={songs} />)
    fireEvent.click(screen.getByText("Regular Picks").closest("button")!)
    fireEvent.click(songButton(name(2)))

    const line = screen.getByRole("button", {
      name: `Remove ${name(2)}`,
    }).parentElement!
    expect(line.scrollLeft).toBe(500)
    width.mockRestore()
  })

  it("gives each set its own opener slot with the short points hint", () => {
    render(<SongPicker show={{ ...show, setCount: 2 }} songs={songs} />)
    expect(screen.getByText("Set 1 Opener Pick")).toBeInTheDocument()
    expect(screen.getByText("Set 2 Opener Pick")).toBeInTheDocument()
    expect(screen.getAllByText("3 pts · 1 if played elsewhere")).toHaveLength(3)
    // Two openers + encore leave 10 regular picks
    expect(
      screen.getByText(/1 point each \(0\/10 selected\)/)
    ).toBeInTheDocument()
  })

  it("closes an open song modal when the show locks", () => {
    const props = { show, songs }
    const { rerender } = render(<SongPicker {...props} />)
    fireEvent.click(screen.getByText("Opener Pick").closest("button")!)
    expect(screen.getByRole("dialog")).toBeInTheDocument()

    rerender(<SongPicker {...props} show={locked} />)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.body.style.overflow).toBe("")
    expect(screen.getByText("Picks Are Closed")).toBeInTheDocument()
  })

  it("replaces the picker with the locked panel", () => {
    render(<SongPicker show={locked} songs={songs} />)
    expect(screen.getByText("Picks Are Closed")).toBeInTheDocument()
    expect(screen.queryByText("Opener Pick")).toBeNull()
  })
})

describe("SongPicker drafts", () => {
  /** What's in storage for the show, by whose draft it is */
  function storeDrafts(drafts: Record<string, PickDraft>) {
    vi.mocked(readPickDraft).mockImplementation(
      (owner) => drafts[owner] ?? null
    )
  }
  const fullDraft = (): PickDraft => {
    const [opener, encore, ...regulars] = fullPicks()
    return {
      openerPicks: [{ ...opener, openerSet: 1 }],
      encorePick: encore,
      regularPicks: regulars,
    }
  }
  const oneDraft = (i: number): PickDraft => ({
    openerPicks: [pick(i, "OPENER", { openerSet: 1 })],
    encorePick: null,
    regularPicks: [],
  })

  it("keeps and restores a guest's picks under the guest draft", () => {
    storeDrafts({ guest: oneDraft(0) })
    render(<SongPicker show={show} songs={songs} guestMode />)
    expect(songButton(name(0))).toHaveAttribute("aria-pressed", "true")
    // Only drafts for other shows are dropped
    expect(clearOtherGuestDrafts).toHaveBeenCalledWith("show-1")
    expect(clearAllGuestDrafts).not.toHaveBeenCalled()
    expect(writePickDraft).toHaveBeenLastCalledWith(
      "guest",
      "show-1",
      expect.objectContaining({
        openerPicks: [expect.objectContaining({ songId: "s0" })],
      })
    )
  })

  it("hands all 13 guest picks to a player signing in, unsaved", async () => {
    storeDrafts({ guest: fullDraft(), u1: oneDraft(14) })
    fetchMock.mockResolvedValue(json({}))
    render(<SongPicker show={show} songs={songs} userId="u1" />)
    expect(clearAllGuestDrafts).toHaveBeenCalled()
    expect(writePickDraft).toHaveBeenLastCalledWith("u1", "show-1", fullDraft())
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Submit Picks/ }))
    })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).picks).toHaveLength(13)
    expect(clearPickDraft).toHaveBeenCalledWith("u1", "show-1")
    // Restored picks were tracked when the guest made them
    expect(vi.mocked(track).mock.calls).toEqual([
      ["picks_saved", { show_id: "show-1", guest: false, editing: false }],
    ])
  })

  it("counts on from one guest pick after signing in", () => {
    storeDrafts({ guest: oneDraft(0) })
    render(<SongPicker show={show} songs={songs} userId="u1" />)
    fireEvent.click(screen.getByText("Encore Pick").closest("button")!)
    fireEvent.click(songButton(name(1)))
    expect(vi.mocked(track).mock.calls).toEqual([
      [
        "picks_progressed",
        { show_id: "show-1", guest: false, picked: 2, total: 13 },
      ],
    ])
  })

  it("keeps saved picks over a guest's, and says so", () => {
    storeDrafts({ guest: oneDraft(14) })
    render(
      <SongPicker
        show={show}
        songs={songs}
        userId="u1"
        existingPicks={fullPicks()}
      />
    )
    expect(toast.info).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledWith(
      "You already have picks saved for this show, so we kept them"
    )
    expect(screen.getByText("Picks saved")).toBeInTheDocument()
    expect(clearAllGuestDrafts).toHaveBeenCalled()
    expect(writePickDraft).not.toHaveBeenCalled()
  })

  it("doesn't count a restored edit of saved picks as progress", () => {
    storeDrafts({ u1: { ...fullDraft(), encorePick: null } })
    render(
      <SongPicker
        show={show}
        songs={songs}
        userId="u1"
        existingPicks={fullPicks()}
      />
    )
    fireEvent.click(screen.getByText("Encore Pick").closest("button")!)
    fireEvent.click(songButton(name(13)))
    expect(track).not.toHaveBeenCalled()
  })

  it.each([
    ["a guest", { guestMode: true }],
    ["a player", { userId: "u1" }],
  ])("drops the guest draft of a locked show for %s", (_, props) => {
    storeDrafts({ guest: fullDraft() })
    render(<SongPicker show={locked} songs={songs} {...props} />)
    expect(clearPickDraft).toHaveBeenCalledWith("guest", "show-1")
    expect(readPickDraft).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it("restores a saved draft once and persists later changes", () => {
    storeDrafts({
      u1: {
        openerPicks: [pick(5, "OPENER", { openerSet: 1 })],
        encorePick: null,
        regularPicks: [pick(6, "REGULAR")],
      },
    })
    render(<SongPicker show={show} songs={songs} userId="u1" />)
    expect(toast.info).toHaveBeenCalledWith(
      "Restored your unsaved picks from last time"
    )
    expect(songButton(name(5))).toHaveAttribute("aria-pressed", "true")
    expect(songButton(name(6))).toHaveAttribute("aria-pressed", "true")
    // The opener section is still the open one, so this replaces the opener
    fireEvent.click(songButton(name(1)))
    expect(writePickDraft).toHaveBeenLastCalledWith(
      "u1",
      "show-1",
      expect.objectContaining({
        openerPicks: [expect.objectContaining({ songId: "s1", openerSet: 1 })],
      })
    )
    // The two restored songs aren't progress, and neither was the swap
    fireEvent.click(songButton(name(2)))
    expect(vi.mocked(track).mock.calls).toEqual([
      [
        "picks_progressed",
        { show_id: "show-1", guest: false, picked: 3, total: 13 },
      ],
    ])
  })

  it("doesn't announce a draft identical to the saved picks", () => {
    storeDrafts({ u1: fullDraft() })
    render(
      <SongPicker
        show={show}
        songs={songs}
        userId="u1"
        existingPicks={fullPicks()}
      />
    )
    expect(toast.info).not.toHaveBeenCalled()
  })

  it("never keeps the saved picks as a draft", () => {
    // A save redirects to /picks, which can mount a picker for the same
    // show with the just-saved picks: they aren't unsaved changes
    render(
      <SongPicker
        show={show}
        songs={songs}
        userId="u1"
        existingPicks={fullPicks()}
      />
    )
    expect(writePickDraft).not.toHaveBeenCalled()
    expect(clearPickDraft).toHaveBeenCalledWith("u1", "show-1")

    // An edit is a draft again, and undoing it drops the draft
    fireEvent.click(screen.getByText(`Remove: ${name(0)}`))
    expect(writePickDraft).toHaveBeenCalledTimes(1)
    vi.mocked(clearPickDraft).mockClear()
    fireEvent.click(songButton(name(0)))
    expect(writePickDraft).toHaveBeenCalledTimes(1)
    expect(clearPickDraft).toHaveBeenCalledWith("u1", "show-1")
  })

  it("waits for songs to load before restoring", async () => {
    const { rerender } = render(
      <SongPicker show={show} songs={[]} userId="u1" />
    )
    expect(readPickDraft).not.toHaveBeenCalled()
    expect(writePickDraft).not.toHaveBeenCalled()
    rerender(<SongPicker show={show} songs={songs} userId="u1" />)
    await waitFor(() =>
      expect(readPickDraft).toHaveBeenCalledWith(
        "u1",
        "show-1",
        expect.any(Set),
        1
      )
    )
  })
})

describe("SongPicker invite line", () => {
  const tour = (id: string) => ({
    id,
    name: `Tour ${id}`,
    startDate: "2025-07-01T00:00:00.000Z",
    endDate: null,
  })
  const tourShow = { ...show, tour: tour("t1") }
  const line = () => screen.queryByText(/Know someone who'd call it better\?/)

  async function save() {
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /(Submit|Update) Picks/ })
      )
    })
  }

  /** A player opens a picker, chooses all 13 songs and saves */
  async function pickAndSave(props: Record<string, unknown> = {}) {
    const view = render(
      <SongPicker show={tourShow} songs={songs} userId="u1" {...props} />
    )
    selectAllDesktop()
    await save()
    return view
  }

  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState(null, "", "/picks")
    fetchMock.mockResolvedValue(json({}))
  })

  afterEach(() => {
    window.history.replaceState(null, "", "/")
  })

  it("shows after the first save and outlasts the saved state", async () => {
    vi.useFakeTimers()
    render(<SongPicker show={tourShow} songs={songs} userId="u1" />)
    selectAllDesktop()
    expect(line()).toBeNull()
    await save()
    expect(line()).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.queryByText("Picks saved!")).toBeNull()
    expect(line()).toBeInTheDocument()
  })

  it("is gone after a second save on the same tour", async () => {
    await pickAndSave()
    await save()
    expect(line()).toBeNull()
  })

  it("stays away for another show on the tour, and returns on the next tour", async () => {
    const first = await pickAndSave()
    expect(line()).toBeInTheDocument()
    first.unmount()

    const second = await pickAndSave({ show: { ...tourShow, id: "show-2" } })
    expect(line()).toBeNull()
    second.unmount()

    await pickAndSave({ show: { ...show, id: "show-3", tour: tour("t2") } })
    expect(line()).toBeInTheDocument()
  })

  it("can be dismissed", async () => {
    await pickAndSave()
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss invite suggestion" })
    )
    expect(line()).toBeNull()
  })

  it("opens the invite dialog, and says where the invite came from", async () => {
    await pickAndSave()
    const invite = screen.getByRole("button", { name: "Invite them" })
    invite.focus()
    fireEvent.click(invite)
    const dialog = screen.getByRole("dialog", { name: "Invite Friends" })
    fireEvent.click(within(dialog).getByText("Text a Friend"))
    expect(track).toHaveBeenCalledWith("invite_shared", {
      method: "text",
      source: "picks_saved",
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(invite).toHaveFocus()
  })

  it("disappears when the show locks", async () => {
    const { rerender } = await pickAndSave()
    rerender(
      <SongPicker
        show={{ ...tourShow, status: "locked" }}
        songs={songs}
        userId="u1"
      />
    )
    expect(line()).toBeNull()
  })

  it("follows the redirect from a show's own page to /picks, once", async () => {
    window.history.replaceState(null, "", "/pick/show-1")
    const own = await pickAndSave()
    expect(push).toHaveBeenCalledWith("/picks")
    own.unmount()

    const props = { show: tourShow, songs, userId: "u1" }
    const landed = render(<SongPicker {...props} existingPicks={fullPicks()} />)
    expect(line()).toBeInTheDocument()
    landed.unmount()

    // Leaving and coming back
    render(<SongPicker {...props} existingPicks={fullPicks()} />)
    expect(line()).toBeNull()
  })

  it("waits for the next new show when the redirect lands on a locked one", async () => {
    window.history.replaceState(null, "", "/pick/show-2")
    const tomorrow = { ...tourShow, id: "show-2" }
    const own = await pickAndSave({ show: tomorrow })
    own.unmount()
    const props = { songs, userId: "u1" }
    const landed = render(
      <SongPicker {...props} show={{ ...tourShow, status: "live" }} />
    )
    expect(line()).toBeNull()
    landed.unmount()

    // An update doesn't use it up
    const update = render(
      <SongPicker {...props} show={tomorrow} existingPicks={fullPicks()} />
    )
    await save()
    expect(line()).toBeNull()
    update.unmount()

    const next = await pickAndSave({ show: { ...tourShow, id: "show-3" } })
    expect(line()).toBeInTheDocument()
    next.unmount()
    window.history.replaceState(null, "", "/picks")
    await pickAndSave({ show: { ...tourShow, id: "show-4" } })
    expect(line()).toBeNull()
  })

  it("stays dismissed when the redirect to /picks lands afterwards", async () => {
    window.history.replaceState(null, "", "/pick/show-1")
    const own = await pickAndSave()
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss invite suggestion" })
    )
    own.unmount()
    render(<SongPicker show={tourShow} songs={songs} userId="u1" />)
    expect(line()).toBeNull()
  })

  it("doesn't come back on a later visit after a save on /picks", async () => {
    const { unmount } = await pickAndSave()
    unmount()
    render(<SongPicker show={tourShow} songs={songs} userId="u1" />)
    expect(line()).toBeNull()
  })

  it.each([
    ["an update to saved picks", { existingPicks: fullPicks() }],
    ["a show without a tour", { show }],
  ])("doesn't show for %s", async (_, props) => {
    render(<SongPicker show={tourShow} songs={songs} userId="u1" {...props} />)
    if (!("existingPicks" in props)) selectAllDesktop()
    await save()
    expect(line()).toBeNull()
  })

  it("doesn't show when the save fails, and waits for one that works", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Nope" }, false))
    await pickAndSave()
    expect(line()).toBeNull()
    await save()
    expect(line()).toBeInTheDocument()
  })
})
