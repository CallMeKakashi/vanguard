//! What Shelf adds around the repack launcher script, which still installs and starts the games.
//!
//! Only `games.json` and `state/<id>.json` in the launcher's folder are written. Blocks by Windows
//! security are reported, never lifted.

use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(serde::Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub setup: String,
    pub setup_there: bool,
    /// Windows marked the installer as downloaded, so SmartScreen may refuse to start it.
    pub downloaded: bool,
    pub exe: Option<String>,
    /// `games.json` names the program, which wins over where it was found.
    pub fixed: bool,
    pub log: Vec<String>,
}

fn json_file(path: &Path) -> Result<Value, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("{}: {e}", path.display()))
}

fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default()
}

fn entry(folder: &Path, appid: u32) -> Result<Value, String> {
    json_file(&folder.join("games.json"))?.as_array()
        .and_then(|all| all.iter().find(|g| g["appid"].as_u64() == Some(appid.into())).cloned())
        .ok_or_else(|| "The launcher's list does not have this game".into())
}

pub fn status(folder: &Path, appid: u32) -> Result<Status, String> {
    let game = entry(folder, appid)?;
    let (setup, own) = (text(&game, "setup").to_string(), text(&game, "exe"));
    let state = json_file(&folder.join(format!("state/{appid}.json"))).unwrap_or_default();
    let exe = Some(if own.is_empty() { text(&state, "exe") } else { own }).filter(|e| !e.is_empty() && Path::new(e).is_file()).map(str::to_string);
    let name = format!(" {}: ", text(&game, "name"));
    let log = fs::read_to_string(folder.join("launcher.log")).unwrap_or_default();
    let mut log: Vec<String> = log.lines().filter(|l| l.contains(&name)).map(str::to_string).collect();
    log.drain(..log.len().saturating_sub(3));
    Ok(Status {
        setup_there: Path::new(&setup).is_file(),
        downloaded: cfg!(windows) && fs::metadata(format!("{setup}:Zone.Identifier")).is_ok(),
        fixed: !own.is_empty(),
        setup, exe, log,
    })
}

/// Records where a game that was moved or installed by hand now is.
pub fn locate(folder: &Path, appid: u32, exe: &Path) -> Result<(), String> {
    if !entry(folder, appid)?["exe"].as_str().unwrap_or_default().is_empty() {
        return Err("games.json names this game's program itself; change it there".into());
    }
    let program = exe.is_file() && exe.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"));
    let home = exe.parent().filter(|_| program).ok_or("Choose the game's .exe file")?;
    let state = folder.join("state");
    fs::create_dir_all(&state).map_err(|e| e.to_string())?;
    let value = json!({ "exe": exe.to_string_lossy(), "args": "", "cwd": home.to_string_lossy() });
    fs::write(state.join(format!("{appid}.json")), value.to_string()).map_err(|e| e.to_string())
}

/// The game's own uninstaller, in its folder or up to two above, for programs kept in `bin` folders.
pub fn uninstaller(exe: &Path) -> Option<PathBuf> {
    exe.ancestors().skip(1).take(3).find_map(|folder| {
        fs::read_dir(folder).ok()?.flatten().map(|e| e.path()).find(|p| {
            let name = p.file_name().unwrap_or_default().to_string_lossy().to_ascii_lowercase();
            name.starts_with("unins") && name.ends_with(".exe")
        })
    })
}

/// Takes the game off the launcher's list, keeping the old list beside it.
pub fn forget(folder: &Path, appid: u32) -> Result<(), String> {
    let file = folder.join("games.json");
    let mut all = json_file(&file)?;
    let list = all.as_array_mut().ok_or("games.json is not a list")?;
    let before = list.len();
    list.retain(|g| g["appid"].as_u64() != Some(appid.into()));
    if list.len() == before { return Ok(()); }
    let text = serde_json::to_string_pretty(&all).map_err(|e| e.to_string())?;
    let next = folder.join("games.json.shelf-tmp");
    fs::copy(&file, folder.join("games.json.before-shelf"))
        .and_then(|_| fs::write(&next, text))
        .and_then(|()| fs::rename(&next, &file))
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_moves_and_forgets_a_game() {
        let root = std::env::temp_dir().join(format!("shelf-repack-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("game/bin")).unwrap();
        let exe = root.join("game/bin/play.exe");
        for file in [&exe, &root.join("game/unins000.exe")] { fs::write(file, "x").unwrap(); }
        fs::write(root.join("games.json"), "\u{feff}[{\"appid\":7,\"name\":\"A\",\"setup\":\"Q:/no/setup.exe\",\"exe\":\"\"},{\"appid\":8,\"name\":\"B\"}]").unwrap();
        fs::write(root.join("launcher.log"), "t A: setup exit 1\nt AB: setup exit 2\n").unwrap();

        let before = status(&root, 7).unwrap();
        assert_eq!((before.setup_there, before.exe, before.log), (false, None, vec!["t A: setup exit 1".to_string()]));
        locate(&root, 7, &exe).unwrap();
        assert_eq!(status(&root, 7).unwrap().exe.as_deref(), exe.to_str());
        assert_eq!(uninstaller(&exe), Some(root.join("game").join("unins000.exe")));
        forget(&root, 7).unwrap();
        assert!(status(&root, 7).is_err() && status(&root, 8).is_ok() && root.join("games.json.before-shelf").is_file());
        fs::remove_dir_all(root).unwrap();
    }
}
