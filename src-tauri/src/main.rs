// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{fs, path::PathBuf};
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

/// Epic's record of each installed game; nothing when Epic keeps none on this computer.
#[tauri::command(async)]
fn epic_manifests() -> Option<Vec<String>> {
    let folder = PathBuf::from(std::env::var_os("ProgramData")?).join("Epic/EpicGamesLauncher/Data/Manifests");
    let files = fs::read_dir(folder).ok()?.flatten().filter(|f| f.path().extension().is_some_and(|e| e == "item"));
    Some(files.filter_map(|f| fs::read_to_string(f.path()).ok()).collect())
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
    paths.iter().map(|p| PathBuf::from(p).is_file()).collect()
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

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![steam_shortcuts, steam_art, running_programs, steam_installed, steam_collections, epic_manifests, launcher_files, files_exist])
        .run(tauri::generate_context!())
        .expect("failed to start Shelf");
}
