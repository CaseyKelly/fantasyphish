# FantasyPhish

A fantasy game where Phish fans pick songs before a show and score points when they are played.

## Language

### Show lock

**Lock time**:
The moment picks close for a show by the clock: the lock override if there is one, otherwise 7 PM at the venue. Every show has one.
_Avoid_: Start time, showtime

**Lock override**:
A lock time set by an admin that replaces 7 PM, earlier or later.
_Avoid_: Manual lock, custom lock

**Started**:
A show whose setlist has at least one song. A show can start before its lock time.
_Avoid_: Locked, in progress

**Locked**:
A show whose picks are closed, because its lock time has passed or it has started.
_Avoid_: Started, closed
