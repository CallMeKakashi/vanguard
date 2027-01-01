# Shelf

A desktop and web dashboard for your Steam library that helps you pick what to play.

## Features

-   **Home**: one suggested game, plus games to continue, nearly finished and never started.
-   **Library**: search, sort, filter by genre, group, and hide games.
-   **Game pages**: achievements with rarity, Missable, Grind and Skip flags, video guide links and notes.
-   **Goals**: the easiest achievements to get next, games with only a few left, your rarest unlocks and completed games by year.
-   **Levels and badges**: Shelf XP from your unlocks, weighted by rarity. It is Shelf's own score, not a Steam figure. Home adds three weekly quests and your run of days with an unlock, and new unlocks are celebrated.
-   **Pins and Play Next**: keep games you're working on at the top of Home.
-   **Compare**: your achievements in a game beside a friend's.
-   **Time to beat** (optional): from IGDB, with your own free Twitch application.
-   **Stats and yearly recap**: playtime and top games, plus a recap of each year's achievements and games. It compares with the year before and shows your biggest day, rarity and genre mix and completed games. It's announced in December and finalised in January. Hours come from Steam's year in review; when Steam has none, Shelf counts them from when you start using it.
-   **Non-Steam games** (desktop app): games you added to Steam by hand, with your art and a Play button. Steam keeps no hours for them, so Shelf counts them while it is open. They have no achievements. Each game is labelled with its store (Steam, Epic, a repack launcher and so on) and marked when it is not installed, where that can be told. Library can filter by store or show only what is not installed, and filter or group by the collections you made in Steam (read only).
-   **Friends**: see who is online.
-   **Usage**: Settings shows which features you use. The counts never leave your device.

Press Ctrl+K to search.

## Installation

### Prerequisites

-   **Node.js**: v20 or higher
-   **Steam API Key**: [Get it here](https://steamcommunity.com/dev/apikey)
-   **Steam ID64**: Your 17-digit Steam ID.

### Quick Start

1.  **Clone the Repository**
    ```bash
    git clone https://github.com/CallMeKakashi/vanguard.git
    cd vanguard
    ```

2.  **Install Dependencies**
    ```bash
    npm install
    ```

3.  **Launch Dashboard**
    ```bash
    npm start
    ```
    This launches the API server and the frontend client. The server accepts connections from this machine only.

4.  **Authenticate**
    -   On first launch, enter your Steam ID and API Key.
    -   Credentials are stored locally in your browser/app data.

## Desktop app

The desktop app is built with [Tauri](https://tauri.app). It needs [Rust](https://rustup.rs) and, on Windows, the Microsoft C++ Build Tools; see [Tauri's prerequisites](https://tauri.app/start/prerequisites/) for other systems.

```powershell
npm run desktop:dev
```

```powershell
npm run desktop:build
```

Installers are written to `src-tauri/target/release/bundle/`.

Building installers needs the update signing key in `TAURI_SIGNING_PRIVATE_KEY`; without it, build the program alone with `npm run desktop:build -- --no-bundle`.

### Updates

The app installs a newer release from **Settings**, and only one signed with this repository's key. To set the key up, once:

1. Run `npx tauri signer generate -w "$HOME/.tauri/shelf-2.key"` and choose a password.
2. Put the text of `shelf-2.key.pub` in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.
3. In the repository's Actions secrets, add `TAURI_SIGNING_PRIVATE_KEY` (the text of `shelf-2.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

Keep `shelf-2.key` safe: without it, installed apps can't be updated.

Released builds are not code-signed. On Windows, choose **More info**, then **Run anyway**. On macOS, if it says the app is damaged, run `xattr -cr /Applications/Shelf.app` once.

The desktop app calls Steam directly, so it doesn't run the local web server.

Coming from the Electron version: its saved data (notes, hidden games, sign-in) is not carried over.

## Contributing

We welcome contributions from the community. Please read our [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct and the process for submitting pull requests.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---


