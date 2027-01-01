// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod find;
mod repack;
mod saves;
mod steam;

use std::{fs, io::ErrorKind, path::{Path, PathBuf}, time::{Duration, UNIX_EPOCH}};
use tauri::{menu::{Menu, MenuItem}, tray::TrayIconBuilder, AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};

/// The `config` folder of every Steam account on this computer.
// ponytail: looks in the default install places only; read the registry if someone installs Steam elsewhere.
fn steam_configs() -> Vec<PathBuf> {
    let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let roots = [
        env("ProgramFiles(x86)").map(|p| p.join("Steam")),
        env("HOME").map(|p| p.join(".steam/steam")),
        env("HOME").map(|p| p.join(".local/share/Steam")),
        env("HOME").map(|p| p.join("Library/Application Support/Steam")),
    ];
    let Some(root) = roots.into_iter().flatten().find(|r| r.join("userdata").is_dir()) else {
        return Vec::new();
    };
    let users = fs::read_dir(root.join("userdata")).into_iter().flatten();
    users.flatten().map(|u| u.path().join("config")).collect()
}

/// The raw `shortcuts.vdf` files, where Steam keeps the non-Steam games.
#[tauri::command(async)]
fn steam_shortcuts() -> Vec<Vec<u8>> {
    steam_configs().iter().filter_map(|c| fs::read(c.join("shortcuts.vdf")).ok()).collect()
}

/// The header art chosen in Steam for one shortcut; empty when there is none.
/// It takes a number, not a path, so the page cannot ask for any other file.
#[tauri::command(async)]
fn steam_art(appid: u32) -> tauri::ipc::Response {
    let found = steam_configs().iter().find_map(|c| {
        ["png", "jpg", "webp"].iter().find_map(|ext| fs::read(c.join(format!("grid/{appid}.{ext}"))).ok())
    });
    tauri::ipc::Response::new(found.unwrap_or_default())
}

/// Steam's local copy of each account's collections.
#[tauri::command(async)]
fn steam_collections() -> Vec<String> {
    steam_configs().iter().filter_map(|c| fs::read_to_string(c.join("cloudstorage/cloud-storage-namespace-1.json")).ok()).collect()
}

/// Store ids of the Steam games installed in any library folder.
#[tauri::command(async)]
fn steam_installed() -> Vec<u32> {
    let Some(root) = steam_configs().first().and_then(|c| c.ancestors().nth(3).map(PathBuf::from)) else {
        return Vec::new();
    };
    let folders = fs::read_to_string(root.join("steamapps/libraryfolders.vdf")).unwrap_or_default();
    let mut libraries = vec![root];
    libraries.extend(folders.lines().filter_map(|line| {
        let value = line.trim().strip_prefix("\"path\"")?.trim().trim_matches('"');
        Some(PathBuf::from(value.replace("\\\\", "\\")))
    }));
    libraries.iter().flat_map(|l| fs::read_dir(l.join("steamapps")).into_iter().flatten().flatten())
        .filter_map(|f| f.file_name().to_str()?.strip_prefix("appmanifest_")?.strip_suffix(".acf")?.parse().ok())
        .collect()
}

/// Epic's record of installed games; nothing when Epic keeps none on this computer.
#[tauri::command(async)]
fn epic_installs() -> Option<String> {
    let folder = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    fs::read_to_string(folder.join("com.epicgames.eglv2/installations.jsonl")).ok()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Device {
    steam_users: Vec<String>,
    /// The iCloud Drive folder, when there is one.
    sync: Option<String>,
    /// The FreeFileSync batch file that lists the save folders.
    save_batch: Option<String>,
}

/// What this computer has for the non-Steam games. Takes no path from the page.
#[tauri::command(async)]
fn device_info() -> Device {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    let sync = Some(home.join("iCloudDrive")).filter(|p| p.is_dir());
    Device {
        steam_users: steam_configs().iter().filter_map(|c| Some(c.parent()?.file_name()?.to_string_lossy().into_owned())).collect(),
        save_batch: fs::read_to_string(home.join("Documents/FreeFileSync/game-saves.ffs_batch")).ok(),
        sync: sync.map(|p| p.to_string_lossy().into_owned()),
    }
}

/// Fills in %NAME% parts from the environment, leaving unknown ones as they are.
fn expand(path: &str) -> String {
    let (mut out, mut rest) = (String::new(), path);
    while let Some((before, after)) = rest.split_once('%') {
        out.push_str(before);
        match after.split_once('%').and_then(|(name, tail)| Some((std::env::var(name).ok()?, tail))) {
            Some((value, tail)) => { out.push_str(&value); rest = tail; }
            // A folder may have a % of its own.
            None => { out.push('%'); rest = after; }
        }
    }
    out + rest
}

/// When the newest file under a folder changed, in seconds. Links are not followed.
fn changed(folder: &Path) -> Option<u64> {
    fs::read_dir(folder).ok()?.flatten().filter_map(|f| {
        let meta = f.metadata().ok()?;
        if meta.is_dir() { return changed(&f.path()); }
        Some(meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs())
    }).max()
}

/// For each folder, when its newest file changed; nothing when it is missing or empty.
#[tauri::command(async)]
fn folders_changed(folders: Vec<String>) -> Vec<Option<u64>> {
    folders.iter().map(|f| changed(Path::new(&expand(f)))).collect()
}

/// A repack launcher's game list and its note of where one game was installed.
/// Only those two file names can be read.
#[tauri::command(async)]
fn launcher_files(folder: String, appid: u32) -> (Option<String>, Option<String>) {
    let folder = PathBuf::from(folder);
    let read = |name: String| fs::read_to_string(folder.join(name)).ok();
    (read("games.json".into()), read(format!("state/{appid}.json")))
}

#[tauri::command(async)]
fn files_exist(paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|p| Path::new(p).exists()).collect()
}

/// The program and command line of everything running, to time the non-Steam games.
#[tauri::command(async)]
fn running_programs() -> Vec<(String, String)> {
    let mut system = System::new();
    let what = ProcessRefreshKind::nothing().with_exe(UpdateKind::Always).with_cmd(UpdateKind::Always);
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, what);
    system.processes().values().filter_map(|p| {
        let args: Vec<_> = p.cmd().iter().skip(1).map(|a| a.to_string_lossy()).collect();
        Some((p.exe()?.to_string_lossy().into_owned(), args.join(" ")))
    }).collect()
}

/// The sync folder's `GameSaves`, made when iCloud Drive is there.
fn synced_saves() -> Result<PathBuf, String> {
    let icloud = std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("iCloudDrive")).filter(|p| p.is_dir());
    Ok(icloud.ok_or("iCloud Drive not found")?.join("GameSaves"))
}

/// The save rules every PC shares; nothing when there are none yet.
#[tauri::command(async)]
fn save_rules() -> Result<Option<String>, String> {
    let Ok(folder) = synced_saves() else { return Ok(None) };
    match fs::read_to_string(folder.join("shelf-saves.json")) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command(async)]
fn save_rules_write(text: String) -> Result<(), String> {
    let folder = synced_saves()?;
    let (file, next) = (folder.join("shelf-saves.json"), folder.join("shelf-saves.tmp"));
    fs::create_dir_all(&folder).and_then(|()| fs::write(&next, text)).and_then(|()| fs::rename(&next, &file)).map_err(|e| e.to_string())
}

/// Checks what the page asked for: a plain name, and a folder deep enough to be one game's saves.
fn save_paths(app: &AppHandle, name: &str, folder: &str) -> Result<[PathBuf; 3], String> {
    let local = PathBuf::from(expand(folder));
    let plain = !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\', ':']);
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_default();
    if !plain || !local.is_absolute() || folder.contains('<') || too_broad(&local, &home) {
        return Err(format!("{folder} can't be synced"));
    }
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?.join("saves").join(name);
    Ok([local, synced_saves()?.join(name), data])
}

/// Whether a folder holds more than one game's saves, or could: a drive's top folder, the user's
/// own folders and all above them, and the synced saves themselves. Windows ignores case, so this does.
fn too_broad(folder: &Path, home: &Path) -> bool {
    use std::path::Component;
    let parts = |p: &Path| p.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect::<Vec<_>>();
    let (wanted, home) = (parts(folder), parts(home));
    let named = folder.components().filter(|c| matches!(c, Component::Normal(_))).count();
    let shared = ["", "appdata", "appdata/local", "appdata/locallow", "appdata/roaming", "documents", "desktop", "downloads", "saved games", "iclouddrive"];
    named < 2
        || folder.components().any(|c| c == Component::ParentDir)
        || home.starts_with(&wanted)
        || shared.iter().any(|s| wanted == home.iter().cloned().chain(s.split('/').filter(|p| !p.is_empty()).map(String::from)).collect::<Vec<_>>())
        || wanted.starts_with(&[home.clone(), vec!["iclouddrive".into(), "gamesaves".into()]].concat())
}

/// Asks iCloud to keep the synced saves on this PC, so a game never waits on a download.
fn keep_on_device(folder: &Path) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("attrib").args(["+P", "-U"]).arg(folder.join("*")).args(["/S", "/D"])
            .creation_flags(NO_WINDOW).status();
    }
}

#[tauri::command(async)]
fn save_sync(app: AppHandle, name: String, folder: String, keep: Option<String>, apply: bool) -> Result<saves::Report, String> {
    let [local, synced, data] = save_paths(&app, &name, &folder)?;
    let game = saves::Game { local: &local, synced: &synced, data: &data };
    let report = game.sync(keep.as_deref(), apply).map_err(|e| e.to_string())?;
    if report.applied { keep_on_device(&synced); }
    Ok(report)
}

#[tauri::command(async)]
fn save_backups(app: AppHandle, name: String, folder: String) -> Result<Vec<u64>, String> {
    let [local, synced, data] = save_paths(&app, &name, &folder)?;
    Ok(saves::Game { local: &local, synced: &synced, data: &data }.backups())
}

#[tauri::command(async)]
fn save_restore(app: AppHandle, name: String, folder: String, time: u64) -> Result<(), String> {
    let [local, synced, data] = save_paths(&app, &name, &folder)?;
    saves::Game { local: &local, synced: &synced, data: &data }.restore(time).map_err(|e| e.to_string())
}

/// Folders with files that may be one game's saves: those named like the game, and other save folders
/// that changed around when it was last played. `played` is zero when that is not known.
#[tauri::command(async)]
fn find_saves(name: String, game: String, played: u64) -> Vec<String> {
    let at = |path: &str| PathBuf::from(expand(path));
    let roots = ["%APPDATA%", "%LOCALAPPDATA%", "%USERPROFILE%\\AppData\\LocalLow", "%USERPROFILE%\\Documents", "%USERPROFILE%\\Saved Games"].map(at);
    let numbered = ["%PUBLIC%\\Documents\\Steam\\RUNE", "%PUBLIC%\\Documents\\Steam\\CODEX"].map(at);
    let found = find::candidates(&name, Path::new(&game), &roots, &numbered);
    const TWO_DAYS: u64 = 2 * 24 * 60 * 60;
    let named = found.named.into_iter().filter(|f| changed(f).is_some());
    let recent = found.others.into_iter().filter(|f| played > 0 && changed(f).is_some_and(|t| t.abs_diff(played) <= TWO_DAYS));
    named.chain(recent).map(|f| f.to_string_lossy().into_owned()).collect()
}

#[derive(serde::Serialize)]
struct Account { id: String, name: String, shortcuts: Vec<u8>, collections: Option<String> }

/// Each Steam account on this PC, and the name it signs in with. A new one has no shortcuts yet.
#[tauri::command(async)]
fn steam_accounts() -> Vec<Account> {
    steam_configs().iter().filter_map(|config| {
        let shortcuts = match fs::read(config.join("shortcuts.vdf")) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == ErrorKind::NotFound => Vec::new(),
            Err(_) => return None,
        };
        let collections = fs::read_to_string(config.join("cloudstorage/cloud-storage-namespace-1.json")).ok();
        let user = config.parent()?;
        let id = user.file_name()?.to_str()?.to_string();
        // loginusers.vdf files accounts under their long id.
        let long = format!("\"{}\"", 76_561_197_960_265_728 + id.parse::<u64>().ok()?);
        let users = fs::read_to_string(user.parent()?.parent()?.join("config/loginusers.vdf")).unwrap_or_default();
        let name = users.split_once(&long).and_then(|(_, rest)| {
            let line = rest.split('}').next()?.lines().find(|l| l.contains("\"PersonaName\""))?;
            line.trim().trim_end_matches('"').rsplit('"').next().map(str::to_string)
        }).unwrap_or_default();
        Some(Account { id, name, shortcuts, collections })
    }).collect()
}

fn config_of(account: &str) -> Result<PathBuf, String> {
    steam_configs().into_iter()
        .find(|c| c.parent().and_then(Path::file_name).is_some_and(|n| n == account))
        .ok_or_else(|| "No such Steam account".into())
}

#[derive(serde::Serialize)]
struct Profile { text: String, art: Vec<String> }

/// The library every PC shares, and the art kept with it; nothing when none was saved yet.
#[tauri::command(async)]
fn profile_read() -> Result<Option<Profile>, String> {
    let folder = synced_saves()?;
    let text = match fs::read_to_string(folder.join("shelf-library.json")) {
        Ok(text) => text,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let art = fs::read_dir(folder.join("shelf-art")).into_iter().flatten().flatten()
        .map(|f| f.path().to_string_lossy().into_owned()).collect();
    Ok(Some(Profile { text, art }))
}

/// Saves the shared library, copying the art one account has for the listed games.
#[tauri::command(async)]
fn profile_write(account: String, text: String, appids: Vec<u32>) -> Result<(), String> {
    let grid = config_of(&account)?.join("grid");
    let folder = synced_saves()?;
    let art = folder.join("shelf-art");
    let failed = |e: std::io::Error| e.to_string();
    fs::create_dir_all(&art).map_err(failed)?;
    for id in appids {
        for kind in ["", "p", "_hero", "_logo", "_icon"] {
            for extension in ["png", "jpg", "jpeg", "ico", "webp"] {
                let name = format!("{id}{kind}.{extension}");
                if grid.join(&name).is_file() { fs::copy(grid.join(&name), art.join(&name)).map_err(failed)?; }
            }
        }
    }
    let next = folder.join("shelf-library.tmp");
    fs::write(&next, text).and_then(|()| fs::rename(&next, folder.join("shelf-library.json"))).map_err(failed)?;
    keep_on_device(&folder);
    Ok(())
}

/// Where each program is on this PC: at the same path, or under another drive letter.
// ponytail: a game moved into a different folder is picked by hand.
#[tauri::command(async)]
fn locate(paths: Vec<String>) -> Vec<Option<String>> {
    paths.iter().map(|path| {
        let path = expand(path);
        if Path::new(&path).is_file() { return Some(path); }
        let rest = path.get(1..).filter(|r| r.starts_with(":\\"))?;
        ('C'..='Z').map(|drive| format!("{drive}{rest}")).find(|p| Path::new(p).is_file())
    }).collect()
}

#[tauri::command(async)]
fn steam_running() -> bool {
    let mut system = System::new();
    system.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    system.processes().values().any(|p| ["steam.exe", "steam", "steam_osx"].iter().any(|n| p.name().eq_ignore_ascii_case(n)))
}

/// Art is only taken from the shared library's own folder, so the page cannot name any other file.
fn art_from(folder: &Path, change: &steam::Change) -> Result<(), String> {
    match change.art.iter().find(|a| a.from.parent() != Some(folder)) {
        Some(other) => Err(format!("{} is not the library's art", other.from.display())),
        None => Ok(()),
    }
}

/// Changes one account's Steam files. Refused while Steam runs, which would overwrite them.
#[tauri::command(async)]
fn steam_write(app: AppHandle, account: String, change: steam::Change) -> Result<usize, String> {
    let config = config_of(&account)?;
    if !change.art.is_empty() { art_from(&synced_saves()?.join("shelf-art"), &change)?; }
    if steam_running() { return Err("Steam is running. Exit it from its tray icon first.".into()); }
    let backups = app.path().app_data_dir().map_err(|e| e.to_string())?.join("steam-backups").join(&account);
    steam::apply(&config, &backups, &change)
}

#[tauri::command(async)]
fn repack_status(folder: String, appid: u32) -> Result<repack::Status, String> {
    repack::status(Path::new(&folder), appid)
}

/// What Defender has reported in the installer's folder. Takes no command text from the page.
#[tauri::command(async)]
fn repack_detections(folder: String, appid: u32) -> Vec<String> {
    let Ok(status) = repack::status(Path::new(&folder), appid) else { return Vec::new() };
    let Some(home) = Path::new(&status.setup).parent().map(|p| p.to_string_lossy().to_lowercase()).filter(|p| p.len() > 3) else { return Vec::new() };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-MpThreatDetection | ForEach-Object { $t = Get-MpThreat -ThreatID $_.ThreatID; foreach ($r in $_.Resources) { \"$($t.ThreatName)`t$r\" } }";
        let out = std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", script]).creation_flags(NO_WINDOW).output();
        let text = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
        return text.lines().filter(|l| l.to_lowercase().contains(&home)).map(str::to_string).collect();
    }
    #[allow(unreachable_code)]
    Vec::new()
}

#[tauri::command(async)]
fn repack_locate(folder: String, appid: u32, exe: String) -> Result<(), String> {
    repack::locate(Path::new(&folder), appid, Path::new(&exe))
}

/// Opens the game's own uninstaller, which asks before it removes anything.
#[tauri::command(async)]
fn repack_uninstall(folder: String, appid: u32) -> Result<(), String> {
    let exe = repack::status(Path::new(&folder), appid)?.exe.ok_or("This game is not installed")?;
    let uninstaller = repack::uninstaller(Path::new(&exe)).ok_or("No uninstaller found. Use Windows Settings, Apps.")?;
    tauri_plugin_opener::open_path(uninstaller, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn repack_forget(folder: String, appid: u32) -> Result<(), String> {
    repack::forget(Path::new(&folder), appid)
}

/// Where playtime files are kept: the sync folder, or this PC alone when there is none.
fn playtime_folders(app: &AppHandle) -> Vec<PathBuf> {
    let icloud = std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join("iCloudDrive")).filter(|p| p.is_dir());
    icloud.into_iter().chain(app.path().app_data_dir().ok()).map(|p| p.join("Playtime")).collect()
}

#[derive(serde::Serialize)]
struct PlaytimeFile {
    pc: String,
    /// Written by Shelf, which names games as Steam does; the older script names them by folder.
    shelf: bool,
    text: String,
}

/// Every PC's playtime file. `<PC>.shelf.csv` is Shelf's, `<PC>.csv` the older script's.
#[tauri::command(async)]
fn playtime_files(app: AppHandle) -> Vec<PlaytimeFile> {
    playtime_folders(&app).iter().flat_map(|f| fs::read_dir(f).into_iter().flatten().flatten()).filter_map(|f| {
        let name = f.file_name().to_string_lossy().into_owned();
        let stem = name.strip_suffix(".csv")?;
        let (pc, shelf) = stem.strip_suffix(".shelf").map_or((stem, false), |pc| (pc, true));
        Some(PlaytimeFile { pc: pc.to_string(), shelf, text: fs::read_to_string(f.path()).ok()? })
    }).collect()
}

/// One `date,game,minutes` line, quoted as the older script writes them, or not, as a spreadsheet may.
fn parse_row(line: &str) -> Option<(String, String, u32)> {
    let plain = |s: &str| s.strip_prefix('"').and_then(|s| s.strip_suffix('"')).map_or_else(|| s.to_string(), |s| s.replace("\"\"", "\""));
    let (date, rest) = line.trim().split_once(',')?;
    let (game, minutes) = rest.rsplit_once(',')?;
    Some((plain(date), plain(game), plain(minutes).parse().ok()?))
}

/// Nothing when a line is not understood: writing the file again would lose it.
fn add_rows(text: &str, new: Vec<(String, String, u32)>) -> Option<String> {
    let mut rows = text.trim_start_matches('\u{feff}').lines().enumerate()
        .filter(|(i, line)| !(line.trim().is_empty() || *i == 0 && line.contains("date")))
        .map(|(_, line)| parse_row(line)).collect::<Option<Vec<_>>>()?;
    for (date, game, minutes) in new {
        match rows.iter_mut().find(|r| r.0 == date && r.1 == game) {
            Some(row) => row.2 += minutes,
            None => rows.push((date, game, minutes)),
        }
    }
    let lines = rows.iter().map(|(d, g, m)| format!("\"{d}\",\"{}\",\"{m}\"\r\n", g.replace('"', "\"\"")));
    Some(std::iter::once("\"date\",\"game\",\"minutes\"\r\n".to_string()).chain(lines).collect())
}

/// Adds minutes to this PC's own file. Nothing is written if the file is there but cannot be read.
// ponytail: rows are rewritten whole; one a game a day stays small for years.
#[tauri::command]
fn playtime_add(app: AppHandle, rows: Vec<(String, String, u32)>) -> Result<(), String> {
    let folder = playtime_folders(&app).into_iter().next().ok_or("nowhere to keep playtime")?;
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let pc = System::host_name().ok_or("this PC has no name")?;
    let file = folder.join(format!("{pc}.shelf.csv"));
    let text = match fs::read_to_string(&file) {
        Ok(text) => text,
        Err(e) if e.kind() == ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    let text = add_rows(&text, rows).ok_or_else(|| format!("{} is not as expected, so it was left alone", file.display()))?;
    // Written beside and renamed, so a stop halfway never loses the old hours.
    let next = file.with_extension("tmp");
    fs::write(&next, text).and_then(|()| fs::rename(&next, &file)).map_err(|e| e.to_string())
}

/// Whether Shelf starts with Windows and stays in the tray to count playtime.
#[tauri::command]
fn background(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_background(app: AppHandle, on: bool) -> Result<(), String> {
    let auto = app.autolaunch();
    if on { auto.enable() } else { auto.disable() }.map_err(|e| e.to_string())?;
    app.tray_by_id("shelf").map_or(Ok(()), |tray| tray.set_visible(on)).map_err(|e| e.to_string())
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show().and_then(|()| window.unminimize()).and_then(|()| window.set_focus());
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let handle = app.handle();
    let open = MenuItem::with_id(handle, "open", "Open Shelf", true, None::<&str>)?;
    let quit = MenuItem::with_id(handle, "quit", "Quit", true, None::<&str>)?;
    let mut tray = TrayIconBuilder::with_id("shelf").tooltip("Shelf is counting playtime")
        .menu(&Menu::with_items(handle, &[&open, &quit])?)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show(app),
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?.set_visible(background(handle.clone()))?;
    if !std::env::args().any(|a| a == "--hidden") {
        show(handle);
    }
    // The clock is kept here because a hidden page's own timers are slowed down.
    let handle = handle.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(60));
        let _ = handle.emit("minute", ());
    });
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // Two copies would count every minute twice, so a second launch just shows the first.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .setup(setup)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if background(window.app_handle().clone()) && window.hide().is_ok() {
                    api.prevent_close();
                }
            }
        })
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![steam_shortcuts, steam_art, running_programs, steam_installed, steam_collections, epic_installs, device_info, folders_changed, playtime_files, save_rules, save_rules_write, save_sync, save_backups, save_restore, find_saves, repack_status, repack_detections, repack_locate, repack_uninstall, repack_forget, steam_accounts, steam_running, steam_write, profile_read, profile_write, locate, playtime_add, background, set_background, launcher_files, files_exist])
        .run(tauri::generate_context!())
        .expect("failed to start Shelf");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_minutes_to_rows() {
        let row = |g: &str, m| ("2027-01-01".to_string(), g.to_string(), m);
        let first = add_rows("", vec![row("A \"B\", C", 1)]).unwrap();
        let both = add_rows(&first, vec![row("A \"B\", C", 2), row("D", 1)]).unwrap();
        assert_eq!(both.lines().skip(1).filter_map(parse_row).collect::<Vec<_>>(), [row("A \"B\", C", 3), row("D", 1)]);
        // Resaved without quotes, the hours stay; a line that cannot be read stops the write.
        assert!(add_rows("date,game,minutes\r\n2027-01-01,D,5\r\n", vec![row("D", 1)]).unwrap().contains("\"D\",\"6\""));
        assert_eq!(add_rows("date,game,minutes\r\noops\r\n", vec![row("D", 1)]), None);
    }

    #[test]
    fn keeps_a_percent_sign_of_a_folder() {
        std::env::set_var("SHELF_TEST_HOME", "C:\\h");
        assert_eq!(expand("%SHELF_TEST_HOME%\\100% Juice"), "C:\\h\\100% Juice");
        assert_eq!(expand("D:\\50% %NOPE%"), "D:\\50% %NOPE%");
    }

    #[test]
    fn refuses_broad_save_folders_and_other_art() {
        let home = Path::new("C:\\Users\\Ann");
        for broad in ["C:\\Games", "c:\\users\\ann", "C:\\Users", "C:\\Users\\ann\\AppData\\Roaming", "C:\\Users\\Ann\\Documents", "C:\\Users\\Ann\\iCloudDrive\\GameSaves\\X"] {
            assert!(too_broad(Path::new(broad), home), "{broad}");
        }
        assert!(!too_broad(Path::new("C:\\Users\\Ann\\AppData\\Roaming\\EldenRing"), home));
        let art = |from: &str| steam::Change { art: vec![steam::Art { appid: 1, kind: "p".into(), from: from.into() }], ..Default::default() };
        assert!(art_from(Path::new("D:\\s\\shelf-art"), &art("D:\\s\\shelf-art\\1p.png")).is_ok());
        assert!(art_from(Path::new("D:\\s\\shelf-art"), &art("D:\\private.png")).is_err());
    }
}
