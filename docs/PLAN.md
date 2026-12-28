# Plan: feature cleanup, usage tracking, yearly recap

Note: the AI chat and guides described here were removed on 2026-12-28.

Status: built on 2026-12-28 together with REDESIGN.md, which replaces the fix list below.

## 1. Feature review

Based on reading the code. The app was not exercised in a browser.

| Feature | State | Proposal |
|---|---|---|
| Game Vault (search, filters, grouping) | Works | Keep |
| Sort: Install Size | No size data; silently sorts by playtime | Remove |
| Genre filter | Each scan covers only 50 games | Keep, judge by usage |
| Mastered badge and filter | Only the 20 most-played games are checked | Keep, note the limit |
| Overview stat cards | "+12%", "STABLE", "TOP" are hardcoded | Remove the fake badges |
| Overview charts | Works | Keep |
| Random target card ("Project Reliability") | Works, overlaps Discovery | Keep, judge by usage |
| Discovery Queue | Purely random, labelled "Curated based on engagement patterns" | Fix the label, judge by usage |
| Achievements tab | Second achievements screen beside Hunter view; calls a relative `/api`, so likely broken in the packaged app | Fix the URL, judge by usage |
| Hunter view, guides, expert chat | Needs the local AI server | Keep, judge by usage |
| Saved video links | Code exists, no UI uses it | Remove |
| Blacklist | Works | Keep |
| Mission Log, Tactical Notes | Works | Keep |
| Squadron | Works | Keep, judge by usage |
| Command palette | Picking a game does nothing visible; lists only 50 games | Fix |
| Small screens | Menu button does nothing, so there is no navigation | Fix |
| Settings: startup behavior | "Coming soon" placeholder | Remove |
| Settings: version and updates | Version is hardcoded; an available update cannot be downloaded | Fix |
| Toast notifications | Set up but never used | Use for recap, otherwise remove |

Rule: remove now only what is broken, fake or unreachable. Everything else waits for usage data.

## 2. Usage tracking

Local only. Nothing is sent anywhere.

- One function, `track('feature.action')`, in `src/lib/usage.ts`.
- Stored in `localStorage` as a count per feature per month, plus last-used date.
- A fixed list of features, so never-used ones show as zero.
- New **Settings > Usage** tab: features ranked by use, a "never used" group, the date tracking started, Export to JSON and Reset.
- Tracked: tab opens, search, sort, filter, grouping, genre scan, random target, discovery re-roll, launch, mission log, tactical notes, Hunter view, guide generation, expert chat, squadron, blacklist, command palette, theme, mute.
- Not tracked: what you type, game names, Steam ID, API key.

Review after about 4 weeks, then decide what to remove or improve.

## 3. Yearly recap

Steam only reports lifetime playtime and the last two weeks, so yearly hours must be measured by saving snapshots.

- On app open, at most once a day, save playtime per game. Keep the first and latest snapshot of each month.
- New **Recap** tab with a year picker: hours played, top 5 games, games played for the first time, new games added, achievements unlocked (from Steam's unlock dates), games mastered.
- A toast in early January pointing to the finished year.

Limits:

- **2026 cannot have hours.** There are no earlier snapshots. It can show achievements unlocked in 2026.
- **2027 is the first full recap.** Its accuracy depends on a snapshot near 1 January.
- Play between your last app open in December and midnight is counted in the next year.
- Data lives on one machine. Factory Reset erases it, so Export covers snapshots too.

## 4. Order of work

1. Snapshots. Small, and time-critical: the 2027 baseline should be saved around 1 January.
2. Usage tracking and the Usage tab, so data starts collecting.
3. Fixes and removals from the table.
4. Recap tab.
5. Check in the browser. Add one small test for the recap arithmetic.

## 5. Out of scope

Cloud sync, third-party analytics, sharing recap images.
