# Test results, 2026-12-28

| Suite | Command | Result |
|---|---|---|
| Unit: recap and Steam calls | `npm test` | 6 passed |
| Every screen, web build, sample data | `npm run test:e2e` | 22 passed |
| Web server | part of `test:e2e` | 1 passed |
| Built desktop app, throwaway data folder | `npm run test:desktop` | 5 passed |
| Same, installed by the NSIS installer, then uninstalled | `VANGUARD_EXE=... npm run test:desktop` | 5 passed |

## Fixed

- The top bar was a few pixels too wide at 320px and at 200% zoom.
- Stats could miss the snapshot saved just after launch, so the recap looked empty.
- Achievement icons and some covers failed to load because Steam moved them.

## Not tested

- Play and friend links opening Steam.
- The MSI installer (needs admin), upgrading over an older version, macOS and Linux.
- Docker: Docker Desktop was not running.
- Window resizing by hand, screen reader speech, the release workflow.

