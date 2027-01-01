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

**Live**:
A show that has started and isn't final yet: its saved setlist has a song. Its scores can still change. A locked show with no song yet is not live.
_Avoid_: In progress, active

**Show status**:
Where a show is for players, worked out on the server and handed to every page: open, locked, live or final, in that order. A show moves forward through them, apart from a lock override reopening a locked show before it starts, and a reset.
_Avoid_: State (that's the code module)

**Final**:
A show whose results won't change: every pick is settled and every submission is scored. A show becomes final a while after its last song, or when an admin finalizes it. Only an admin's rescore or reset changes its results after that.
_Avoid_: Complete, done, finished

**Reset**:
An admin returning a show to locked and not started. Every pick and total is cleared and scoring starts over from the next setlist fetch. For a show more than 24 hours past its lock time that happens straight away, and the show is final again. Achievements already earned stay. The only way out of Final.
_Avoid_: Unfinalize, reopen, rescore (that keeps the show final)

**Rescore**:
An admin scoring a final show again from a fresh setlist, for when phish.net corrects one after the show became final. The show stays final throughout, and nothing changes if phish.net has no setlist. Achievements already earned stay, and any newly earned are awarded.
_Avoid_: Reset, refresh

### Tours

**Upcoming**:
A tour synced from phish.net that isn't on the leaderboard yet, not even between tours: it gets there when an admin makes it active.
_Avoid_: Future, scheduled

**Active**:
A tour that's on the main leaderboard once it's the current tour. Scoring, song stats and pick reminders run only while at least one tour is active; tour sync and achievement checks run every day.
_Avoid_: Open, current, live (that's a show)

**Completed**:
A tour whose shows are all final and whose podium has been awarded. The main leaderboard shows its final results until it is closed or the next active tour gets under way. Only a completed or closed tour has a leaderboard page of its own; an active tour is only on the main leaderboard.
_Avoid_: Finalized, final (that's a show), finished

**Closed**:
A tour moved to History. The main leaderboard moves on to the next active tour.
_Avoid_: Archived, ended

A tour only moves forward: Upcoming, Active, Completed, Closed. An active tour nobody played can be closed without being completed.

### Schedule

**Current show**:
The earliest show that isn't final, live or still open for picks: the show the game is about right now. A stalled show is skipped.
_Avoid_: Next show (ambiguous), upcoming show

**Next open show**:
The earliest show that isn't final and whose lock time is still ahead. Clock only: a show that started early still counts until its lock time. During a live show this is the one after it. The leaderboard's Tour view shows a tour's next open show as Next; a tour with none shows no Next.
_Avoid_: Next show (ambiguous), upcoming show

**Stalled**:
A show with no setlist 24 hours after its lock time, usually cancelled or postponed. It never becomes final, so it is skipped for the current show and no longer scored, and admins see it on the in-progress shows page.
_Avoid_: Cancelled (we can't tell), abandoned

**Last locked show**:
A tour's latest show whose lock time has passed, final or not. Clock only, like the next open show. The leaderboard's Show view is about this show; a tour with none has no Show view yet.
_Avoid_: Current show (that's the picker's), last show

**Current tour**:
The tour the main leaderboard is about. An active tour that's under way (one of its shows has locked) first, so it stays current between show nights, then the most recent completed tour, whose podium stays up until it's closed, then the next active tour to start. Tour status is set by hand.
_Avoid_: Active tour (that's a status)

**Past tour**:
A closed tour with at least one counted submission. The history page lists these.
_Avoid_: Old tour, archived tour

**Run**:
Shows in a row at one venue on one tour. Days off don't end a run; a show at another venue does.
_Avoid_: Stand, residency

### Picks

**Submission**:
One player's picks for one show. A player has at most one per show, and saving again before the show locks replaces the whole thing.
_Avoid_: Entry, lineup

**Played this run**:
A song in the saved setlist of an earlier show in the same run. Phish almost never repeats one, so the picker dims it, but it can still be picked.
_Avoid_: Repeat, used, unavailable

**In rotation**:
A song last played at most 25 shows ago. A song played this run always is.
_Avoid_: Common, current

**Rare**:
A song last played 26 to 100 shows ago.
_Avoid_: Uncommon

**Bust-out**:
A song last played more than 100 shows ago.
_Avoid_: Shelved, retired

### Scoring

**Played**:
A pick whose song is in the show's setlist, anywhere. Names match when they're the same apart from case, punctuation and spacing.
_Avoid_: Hit, correct

**Slot hit**:
An opener pick whose song opened the set it was picked for, or an encore pick whose song was in the encore, or in a second or third encore when the show has one. It earns the full 3 points; a pick played outside its slot earns 1, like a regular pick.
_Avoid_: Perfect, exact

**Outcome**:
Where a pick stands in its show: pending, missed, played or slot hit. A slot hit is also played, but its outcome is the slot hit.
_Avoid_: Result (that's the page), status (that's a show's)

**Pending**:
A pick that hasn't been played and can still earn its full points: its show isn't final, and for an opener pick its set hasn't opened yet.
_Avoid_: Unscored (a scored pick can still be pending), open (that's a show)

**Missed**:
A pick that hasn't been played and can no longer earn its full points: an opener pick once its set opened with another song or the show moved past it, any other pick once the show is final. A missed opener pick still earns 1 point if it's played later.
_Avoid_: Wrong, incorrect

### Results

**Show results**:
What one show's results page shows anyone who opens it: the show's status, its setlist and notes, and the visitor's own picks if they made any. Someone signed out, or without picks, sees the same page with no picks. It shows only what's saved, never asking phish.net.
_Avoid_: Show detail, results detail

### Stats

**Counted**:
A submission that counts toward a player's stats and the standings: it has been scored, or its show's lock time has passed.
_Avoid_: Scored, final

**Accuracy**:
The share of a player's counted picks that were played, anywhere in the show.
_Avoid_: Hit rate (that's one pick type's rate on the profile)

### Standings

**Standings**:
Everyone with a counted submission in a tour, ordered by total points. Always one tour's: there are no all-time standings, so with no current tour the main leaderboard is empty.
_Avoid_: Leaderboard (that's the page), results

**Rank**:
A player's position in the standings. Players with the same total points share a rank, and the next rank skips past them (1, 1, 3).
_Avoid_: Place, position

**Podium**:
The players ranked 1 to 3 in a tour's standings. With ties it can hold more than three players.
_Avoid_: Top three, winners

**Champion**:
A player ranked 1 in a tour's standings. A tour can have more than one.
_Avoid_: Winner, gold

### Achievements

**Achievement**:
A badge a player earns once and keeps for good. Nothing ever takes one away, not even resetting the show it came from.
_Avoid_: Award, trophy, unlock

**Earned**:
The moment a player first qualifies for an achievement. Qualifying again later changes nothing.
_Avoid_: Unlocked, awarded (for the player's side)

**Rule-based achievement**:
An achievement the app can check for at any time from what players have done, such as Perfect Opener, Sample in a Jar or Couch Tour. Everyone who qualifies is caught up once a day, so a missed moment or a newly added achievement still reaches them.
_Avoid_: Automatic achievement

**Manual grant**:
An achievement given by a one-off admin action rather than a rule, such as Founding Member or a tour's podium placements. Nothing checks for it later.
_Avoid_: Special achievement, manual award

### Inbound email

**Suspected spam**:
An email sent to us that failed the mail provider's spam check or isn't addressed to us. It's still forwarded, marked in its subject. A player's email is never suspected.
_Avoid_: Blocked, junk

### Admin

**Admin**:
A player with `User.isAdmin`, who can open the admin pages and change shows. Impersonating someone never changes whether you're an admin: an admin acting as a player keeps admin rights, and anything sent to "you" (a test push, a dry-run reminder) goes to the admin.
_Avoid_: Moderator, superuser

**Impersonating**:
An admin seeing the app as another player. It changes whose picks and results you see, never what you're allowed to do.
_Avoid_: Logged in as, sudo
