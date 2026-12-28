# Test plan: the whole app

Status: run on 2026-12-28; see [TESTRESULTS.md](TESTRESULTS.md). The AI feature was removed during the run, so its rows no longer apply.

## Control tools

| Layer | Tool | What it covers |
|---|---|---|
| App window | WebView2 remote debugging, switched on by an environment variable at launch. No app code changes. | Lets a script drive the built desktop app. Already tried once. |
| Repeatable tests | `playwright-core` (dev dependency), `connectOverCDP` | The scripted suite in `e2e/` |
| Exploring by hand | Playwright MCP, `@playwright/mcp --cdp-endpoint http://127.0.0.1:9222`, added to this project's `.mcp.json` | Lets Claude click through the real app |
| Outside the web page | Claude's computer use (asks for access when first used) | Window resize and close, installer, links that open Steam or the browser |
| Web version | The built-in browser | Server, Docker image |

Not using Tauri test plugins: they add code to the app for something the debugging port already does.
The debugging port is set only by the test launcher, never in a release.

## Data

1. **Sample data** (scripted suite): a fake Steam API, so results are repeatable and include empty, private, huge and failing cases. The desktop app calls Steam directly, so the suite intercepts those requests; if the Tauri HTTP plugin can't be intercepted, the fake runs behind a test-only base URL.
2. **Your library** (final pass): you sign in once in the app. Tests read and navigate only. They don't print, export or copy the key, and they don't reset or erase your data.

The test build uses its own data folder so sample runs never touch your notes.

## Before testing

- AI guides and chat need `llama-cpp-python` (not installed here) in `ai/venv`. A model file is already in `models/`. Without it only the "AI is offline" states can be tested.

## What gets tested

| Area | Checks |
|---|---|
| Sign-in | Bad ID, bad key, private profile, offline, edit details, sign out |
| Home | Suggestion and "Suggest another", each section, empty library, "See all" links |
| Library | Search, every sort, filter and group, genres and genre scan, paging, hide and undo, card menu |
| Game page | Achievements (none, private, complete), game and achievement notes survive restart, guides, video link, Play |
| Chat | Offline state, send, sessions, delete with confirmation |
| Stats and recap | Figures match the data, no snapshots, one, two years, achievement count |
| Friends | None, private, list, open profile |
| Search | Ctrl+K, keyboard only, every command |
| Settings | Theme including live system change, sound, usage counts, export, reset, clear cache, erase all, update check |
| Usage tracking | Each of the 24 features counts once per use |
| Accessibility | Keyboard-only pass, automated axe check, 320px, 200% zoom, both themes, reduced motion |
| Desktop | Install and uninstall both installers, start, close stops the AI server, `steam://` links open, upgrade keeps data |
| Web and Docker | Server routes, key never logged, image builds and runs |
| Security | Content policy blocks unlisted hosts, app can only open `steam://` and `https://` links, AI server listens on this computer only |

## Order of work

1. Launcher and fake Steam, then one smoke test.
2. Scripted tests, area by area, in the order above.
3. Exploratory pass with Playwright MCP and computer use, including screenshots of every screen.
4. Pass with your library.
5. Fix what fails, rerun everything, write results to `docs/TESTRESULTS.md`.

Bugs are fixed as they're found. A change to how a feature behaves is listed for you to decide.

## Cannot be tested here

- macOS and Linux builds.
- Screen reader speech.
- The release workflow, until a tag is pushed.
