import { describe, it, expect } from "vitest"
import type { PickType } from "@prisma/client"
import type { PhishNetSetlist, PhishNetSetlistSong } from "./phishnet"
import {
  formatSetOpeners,
  hasEncore,
  isSameSong,
  matchPick,
  parseSetlist,
  setlistView,
  songMatcher,
  songsInPlayOrder,
  type SetlistSongRef,
} from "./setlist-matching"

function makeSong(
  overrides: Partial<PhishNetSetlistSong>
): PhishNetSetlistSong {
  return {
    songid: 1,
    song: "Tweezer",
    slug: "tweezer",
    position: 1,
    set: "1",
    isjam: 0,
    isreprise: 0,
    transition: "",
    footnote: "",
    artistid: 1,
    artist_name: "Phish",
    showid: 1,
    showdate: "2025-07-04",
    venue: "Test Venue",
    city: "Burlington",
    state: "VT",
    country: "USA",
    setlistnotes: "",
    tourname: "Summer Tour",
    tourid: 1,
    ...overrides,
  }
}

function makeSetlist(songs: PhishNetSetlistSong[]): PhishNetSetlist {
  return {
    showid: 1,
    showdate: "2025-07-04",
    venue: "Test Venue",
    city: "Burlington",
    state: "VT",
    country: "USA",
    setlistnotes: "",
    tour_name: "Summer Tour",
    tourid: 1,
    songs,
  }
}

describe("parseSetlist", () => {
  it("returns a zeroed shape for a null setlist", () => {
    expect(parseSetlist(null)).toEqual({
      setOpeners: {},
      encoreSongs: [],
      allSongs: [],
      songs: [],
    })
  })

  it("returns a zeroed shape for an empty-songs setlist", () => {
    expect(parseSetlist(makeSetlist([]))).toEqual({
      setOpeners: {},
      encoreSongs: [],
      allSongs: [],
      songs: [],
    })
  })

  it("picks the opener as the lowest-position song of the set, regardless of array order", () => {
    const setlist = makeSetlist([
      makeSong({ song: "Sample in a Jar", set: "1", position: 2 }),
      makeSong({ song: "Tweezer", set: "1", position: 1 }),
    ])
    expect(parseSetlist(setlist).setOpeners[1]).toBe("Tweezer")
  })

  it("records the opener of every numbered set", () => {
    const setlist = makeSetlist([
      makeSong({ song: "Ghost", set: "2", position: 12 }),
      makeSong({ song: "Down with Disease", set: "2", position: 11 }),
      makeSong({ song: "Sand", set: "3", position: 20 }),
      makeSong({ song: "Tweezer", set: "1", position: 1 }),
      makeSong({ song: "Character Zero", set: "e", position: 25 }),
    ])
    expect(parseSetlist(setlist).setOpeners).toEqual({
      1: "Tweezer",
      2: "Down with Disease",
      3: "Sand",
    })
  })

  it("detects encore songs case-insensitively on the set field", () => {
    const setlist = makeSetlist([
      makeSong({ song: "Tweezer", set: "1", position: 1 }),
      makeSong({ song: "Character Zero", set: "E", position: 1 }),
    ])
    expect(parseSetlist(setlist).encoreSongs).toEqual(["Character Zero"])
  })

  it("counts a second and third encore's songs as encore songs", () => {
    const setlist = makeSetlist([
      makeSong({ song: "Tweezer", set: "1", position: 1 }),
      makeSong({ song: "Loving Cup", set: "e", position: 2 }),
      makeSong({ song: "Rocky Top", set: "e2", position: 3 }),
      makeSong({ song: "Fee", set: "E3", position: 4 }),
    ])
    const parsed = parseSetlist(setlist)
    expect(parsed.encoreSongs).toEqual(["Loving Cup", "Rocky Top", "Fee"])
    // An encore is never a numbered set, so it has no opener
    expect(parsed.setOpeners).toEqual({ 1: "Tweezer" })
  })

  it("collects all songs across sets in set/position order", () => {
    const setlist = makeSetlist([
      makeSong({ song: "Encore Song", set: "e", position: 1 }),
      makeSong({ song: "Set 2 Song", set: "2", position: 1 }),
      makeSong({ song: "Opener", set: "1", position: 1 }),
    ])
    expect(parseSetlist(setlist).allSongs).toEqual([
      "Opener",
      "Set 2 Song",
      "Encore Song",
    ])
  })
})

describe("formatSetOpeners", () => {
  it("lists each set's opener, or N/A before any set starts", () => {
    const setlist = makeSetlist([
      makeSong({ song: "Ghost", set: "2", position: 5 }),
      makeSong({ song: "Tweezer", set: "1", position: 1 }),
    ])
    expect(formatSetOpeners(parseSetlist(setlist))).toBe(
      "Set 1: Tweezer, Set 2: Ghost"
    )
    expect(formatSetOpeners(parseSetlist(null))).toBe("N/A")
  })
})

describe("isSameSong", () => {
  it("ignores case, punctuation and spacing", () => {
    expect(isSameSong("Mike's Song", "mikes  song")).toBe(true)
    expect(isSameSong("Tweezer", "Tweezer Reprise")).toBe(false)
  })
})

describe("songMatcher", () => {
  it("matches any of the names by the same rule as isSameSong", () => {
    const isPlayed = songMatcher(["Mike's Song", "Tweezer"])
    expect(isPlayed("mikes  song")).toBe(true)
    expect(isPlayed("TWEEZER")).toBe(true)
    expect(isPlayed("Tweezer Reprise")).toBe(false)
    expect(songMatcher([])("Tweezer")).toBe(false)
  })
})

describe("songsInPlayOrder", () => {
  it("orders by set, encore after numbered sets, then position", () => {
    const songs = [
      { song: "E", set: "e", position: 1 },
      { song: "Odd", set: "x", position: 1 },
      { song: "B", set: "2", position: 1 },
      { song: "A2", set: "1", position: 2 },
      { song: "A1", set: "1", position: 1 },
    ]
    expect(songsInPlayOrder(songs).map((s) => s.song)).toEqual([
      "A1",
      "A2",
      "B",
      "E",
      "Odd",
    ])
  })

  it("plays each later encore after the one before it, ahead of any other label", () => {
    const songs = [
      { song: "Odd", set: "x", position: 1 },
      { song: "Third", set: "E3", position: 1 },
      { song: "Second", set: "e2", position: 1 },
      { song: "First", set: "e", position: 9 },
      { song: "A", set: "1", position: 1 },
    ]
    expect(songsInPlayOrder(songs).map((s) => s.song)).toEqual([
      "A",
      "First",
      "Second",
      "Third",
      "Odd",
    ])
  })
})

describe("hasEncore", () => {
  const withSets = (...sets: string[]): PhishNetSetlist =>
    makeSetlist(sets.map((set, i) => makeSong({ set, position: i + 1 })))

  it("is false with no setlist, no songs, or no encore yet", () => {
    expect(hasEncore(null)).toBe(false)
    expect(hasEncore(withSets())).toBe(false)
    expect(hasEncore(withSets("1", "2"))).toBe(false)
  })

  it("is true once a song is in the encore, or a later encore", () => {
    expect(hasEncore(withSets("1", "e"))).toBe(true)
    expect(hasEncore(withSets("E"))).toBe(true)
    expect(hasEncore(withSets("e2"))).toBe(true)
    expect(hasEncore(withSets("E3"))).toBe(true)
  })

  it("counts only the labels phish.net uses for an encore", () => {
    expect(hasEncore(withSets("e0", "e1", "e10", "encore", "2e", ""))).toBe(
      false
    )
  })

  it("reads a saved setlist and ignores anything without a song list", () => {
    expect(hasEncore({ songs: [{ set: "e" }] })).toBe(true)
    expect(hasEncore({})).toBe(false)
    expect(hasEncore("not a setlist")).toBe(false)
  })
})

describe("matchPick", () => {
  const songs: SetlistSongRef[] = [
    { song: "Tweezer", set: "1", position: 1 },
    { song: "Ghost", set: "1", position: 2 },
    { song: "Fee", set: "2", position: 3 },
    { song: "Ghost", set: "2", position: 4 },
    { song: "Tweezer", set: "e", position: 5 },
  ]
  const pick = (
    pickType: PickType,
    name: string,
    openerSet: number | null = null
  ) => ({ pickType, openerSet, song: { name } })

  it("finds an opener pick in its slot, even after an earlier play", () => {
    expect(matchPick(pick("OPENER", "Tweezer", 1), songs)).toEqual({
      index: 0,
      inSlot: true,
    })
    // A null openerSet is a set 1 opener (picks made before openerSet)
    expect(matchPick(pick("OPENER", "Tweezer"), songs)).toEqual({
      index: 0,
      inSlot: true,
    })
  })

  it("falls back to the first play when an opener pick missed its slot", () => {
    expect(matchPick(pick("OPENER", "Ghost", 2), songs)).toEqual({
      index: 1,
      inSlot: false,
    })
    expect(matchPick(pick("OPENER", "Fee", 1), songs)).toEqual({
      index: 2,
      inSlot: false,
    })
  })

  it("finds an encore pick in the encore over an earlier play", () => {
    expect(matchPick(pick("ENCORE", "tweezer"), songs)).toEqual({
      index: 4,
      inSlot: true,
    })
    expect(matchPick(pick("ENCORE", "Fee"), songs)).toEqual({
      index: 2,
      inSlot: false,
    })
  })

  it("finds an encore pick in a second encore, which is its slot too", () => {
    const twoEncores: SetlistSongRef[] = [
      { song: "Rocky Top", set: "1", position: 1 },
      { song: "Loving Cup", set: "e", position: 2 },
      { song: "Rocky Top", set: "e2", position: 3 },
    ]
    expect(matchPick(pick("ENCORE", "Rocky Top"), twoEncores)).toEqual({
      index: 2,
      inSlot: true,
    })
    // The second encore opens no set
    expect(matchPick(pick("OPENER", "Rocky Top", 2), twoEncores)).toEqual({
      index: 0,
      inSlot: false,
    })
  })

  it("matches a regular pick on its first play, never in a slot", () => {
    expect(matchPick(pick("REGULAR", "Tweezer"), songs)).toEqual({
      index: 0,
      inSlot: false,
    })
  })

  it("is null when the song wasn't played", () => {
    expect(matchPick(pick("REGULAR", "Harpua"), songs)).toBeNull()
  })
})

describe("setlistView", () => {
  it("is null without a setlist", () => {
    expect(setlistView(null)).toBeNull()
  })

  it("strips HTML, groups by set in play order and marks each pick once", () => {
    const setlist = {
      ...makeSetlist([
        makeSong({ song: "Ghost", set: "2", position: 3 }),
        makeSong({
          song: "Tweezer",
          set: "1",
          position: 1,
          footnote: "<b>1</b>",
        }),
        makeSong({ song: "Tweezer", set: "e", position: 4 }),
        makeSong({ song: "Ghost", set: "1", position: 2 }),
      ]),
      setlistnotes: "<p>Fun &amp; games</p>",
    }
    const view = setlistView(setlist as never, [
      { id: "p1", pickType: "ENCORE", song: { name: "Tweezer" } },
      { id: "p2", pickType: "OPENER", openerSet: 2, song: { name: "Ghost" } },
      // Same song as p1: the song keeps the first pick that matched it
      { id: "p3", pickType: "REGULAR", song: { name: "Tweezer" } },
      // Not played: marks no song
      { id: "p4", pickType: "REGULAR", song: { name: "Harpua" } },
    ])
    expect(view).toEqual({
      setlistNotes: "Fun & games",
      sets: [
        {
          name: "Set 1",
          songs: [
            {
              song: "Tweezer",
              position: 1,
              footnote: "1",
              pickId: "p3",
            },
            {
              song: "Ghost",
              position: 2,
              footnote: "",
              pickId: null,
            },
          ],
        },
        {
          name: "Set 2",
          songs: [
            {
              song: "Ghost",
              position: 3,
              footnote: "",
              pickId: "p2",
            },
          ],
        },
        {
          name: "Encore",
          songs: [
            {
              song: "Tweezer",
              position: 4,
              footnote: "",
              pickId: "p1",
            },
          ],
        },
      ],
    })
  })

  it("names an encore however phish.net cases it, and a second encore", () => {
    const view = setlistView(
      makeSetlist([
        makeSong({ song: "Slave", set: "E", position: 2 }),
        makeSong({ song: "Coda", set: "e2", position: 3 }),
        makeSong({ song: "Loving Cup", set: "e", position: 1 }),
      ]) as never
    )
    expect(
      view?.sets.map((set) => [set.name, set.songs.map((s) => s.song)])
    ).toEqual([
      ["Encore", ["Loving Cup", "Slave"]],
      ["Encore 2", ["Coda"]],
    ])
  })

  it("treats a setlist without songs as empty", () => {
    expect(setlistView({ setlistnotes: "" })).toEqual({
      setlistNotes: "",
      sets: [],
    })
  })
})
