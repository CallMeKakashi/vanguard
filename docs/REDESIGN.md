# Redesign: "Play next"

Note: the AI chat and guides described here were removed on 2026-12-28.

Status: built on 2026-12-28. Feature work is in [PLAN.md](PLAN.md).

**Goal:** opening Vanguard answers "what should I play?". Readable before decorative.

## Structure

A top bar with **Home, Library, Stats**, search (Ctrl+K), Friends and Settings. No sidebar, so it works in narrow windows.

**Home**
- One suggested game: wide art, playtime, achievement progress, **Play**, **Suggest another**.
- Rows: Continue playing, Nearly complete, Never started. Each is a wrapping grid of up to 4 with a **See all** link into Library. Nothing scrolls sideways.
- An empty row says why and what to do, for example "No achievements checked yet". With nothing to suggest, the card offers **Open library**.
- Suggestion rule: a random pick from games played recently, nearly complete or never started, never a hidden one. The card says which of the three it came from.
- "Nearly complete" only knows the games whose achievements have been checked (today the 20 most played).

**Library**
- Grid with search, sort, genre filter and grouping.
- Filters: All, Completed, Recently played, Hidden.
- Play is visible on each card; other actions sit in a menu that works by keyboard and touch, not only hover.
- The result count is announced. No matches: name the search and filters, and offer **Clear filters**.
- **Hide** acts at once and shows "Hades hidden. Undo". The message stays until dismissed or replaced.

**Game page** (one page per game, replaces the Achievements tab, Hunter view and notes drawer)
- Art, Play, Hide.
- Tabs: Achievements (with guides), Game notes, Chat.
- Each achievement has its own **Achievement note**.
- Has its own URL. Opening it moves focus to the game's name and sets the window title; Back returns to the same place in the list.
- Deleting a chat asks "Delete this chat? Its messages can't be recovered." with **Delete chat** and **Cancel**.

**Stats**
- Totals, top games, playtime spread, yearly recap.

## Where each feature goes

| Today | New place |
|---|---|
| Dashboard charts | Stats |
| Random target, Discovery Queue | Home suggestion and rows |
| Game Vault | Library |
| Blacklist tab | Library > Hidden |
| Achievements tab, Hunter view | Game page |
| Mission Log | Game page > Game notes |
| Tactical Notes | Achievement note, on each achievement |
| Squadron | Friends button in the top bar |
| Command palette, settings, sounds, updates | Kept |

## Wording

Plain words: Library, Completed, Hidden, Friends, Game notes, Play. Buttons start with a verb. Sentence case everywhere. The name Vanguard and its icon stay for now.

## Loading, errors and offline

| State | What shows |
|---|---|
| First load | Placeholders in the final layout |
| No games returned | "Steam returned no games. Set Game details to Public in Steam privacy settings." and **Try again** |
| Wrong key or ID | "Steam rejected the sign-in details." and **Edit details** |
| Server or Steam unreachable | "Can't reach Steam. Check your connection." and **Try again**; cached data stays visible |
| Private achievements | The privacy steps, on the Achievements tab only |
| AI not running or loading | Said on the Chat tab and guide button, with how to start it. Everything else works |

## Look

- Game art supplies the colour. The interface around it is flat neutral graphite: no glows, blurs, scanlines or background blobs.
- Themes: dark and light replace the three current ones, following the system setting until you choose. Switching does not animate.

| Role | Dark | Light |
|---|---|---|
| Background | `#15171a` | `#f4f5f7` |
| Panel | `#1e2126` | `#ffffff` |
| Text | `#f2f3f5` | `#16181b` |
| Secondary text | `#b4bac4` | `#4a515c` |
| Input and control edge | `#6b7280` | `#767e8b` |
| Selection and focus | `#ffb000` | `#8a5a00` |
| Play button (text `#15171a`) | `#ffb000` | `#ffb000` |

- Every text pair above measures at least 5.4:1; edges and selection at least 3.3:1.
- Amber fill is only for Play, one per view; cards use a neutral Play button. Selection adds an underline and `aria-current`, never colour alone.

### Type

- Atkinson Hyperlegible Next, bundled with the app, loading only the weights used: 400 and 700.
- Sizes: 13, 16, 20, 28, 40px, set in rem. Inputs are 16px. Body line height 1.5.
- Playtime, percentages and counts use tabular numbers.
- Long game names wrap to two lines, then cut off; the full name is on the game page and in the card's accessible name.

### Surfaces and icons

- Radius: 8px controls, 12px cards; nested corners add the padding.
- Game art gets a 1px inset outline at 10% white (black in light theme).
- One icon set (Lucide), drawn in the text colour. Hover effects only on devices that hover.

### Motion

CSS transitions only; the `framer-motion` dependency is removed once the old screens are gone. One easing: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`. Only `transform` and `opacity` move; nothing uses `transition: all` or `ease-in`.

| Element | Behaviour |
|---|---|
| Keyboard actions, including Ctrl+K search | No animation |
| Page and tab changes, Suggest another, filtering, sorting | Instant |
| Button press | `scale(0.97)`, 120ms |
| Card menus (opened often) | Appear instantly; fade out in 100ms |
| Friends and Settings dialogs | Fade and `scale(0.97)` from centre, 200ms in, 150ms out |
| Sort and filter popovers | Fade and `scale(0.97)` from their button, 150ms in, 100ms out |
| Undo message | Slides from the bottom, 250ms; a transition, so a new one can interrupt |

- Hover styles only under `(hover: hover) and (pointer: fine)`.
- Reduced motion: no movement or scaling; fades stay.
- Sounds stay, on pointer clicks only.

## Keyboard, zoom and narrow windows

- Target: WCAG 2.2 AA.
- Skip to content link; one main heading per page; visible focus ring everywhere.
- Friends, Settings and search are native dialogs: focus moves in, Escape closes, focus returns.
- Controls are at least 40px (44px on touch).
- Works at 320px and 200% zoom: below 640px the three places move to a bottom bar, search, Friends and Settings stay on top, and the game art stacks above its details.

## Order of work

1. Playtime snapshots from PLAN.md, before 1 January.
2. Colour, type and base components, then the top bar.
3. Home.
4. Library.
5. Game page.
6. Stats, then remove the old components.
7. Usage tracking, built against the new feature names, and the recap.
8. Check every screen at 320px, 1024px and 1440px, at 200% zoom, by keyboard only, in both themes and with reduced motion on.

Checking screens with real data needs you to sign in in the app's browser pane; I won't enter your API key.
