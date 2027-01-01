//! Looks on this PC for the folders that may hold one game's saves.

use std::fs;
use std::path::{Path, PathBuf};

fn key(text: &str) -> String {
    text.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_ascii_lowercase()
}

fn save_like(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.contains("save") && name != "saved" && name != "saved games"
}

fn folders(of: &Path) -> impl Iterator<Item = (String, PathBuf)> {
    fs::read_dir(of).into_iter().flatten().flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
}

/// `named` are sure to be the game's by their name; `others` only look like saves.
#[derive(Default)]
pub struct Candidates { pub named: Vec<PathBuf>, pub others: Vec<PathBuf> }

fn saves_inside(folder: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    for (name, path) in folders(folder) {
        if save_like(&name) { out.push(path); }
        else if depth > 0 { saves_inside(&path, depth - 1, out); }
    }
}

fn walk(folder: &Path, depth: u8, game: &str, out: &mut Candidates) {
    for (name, path) in folders(folder) {
        // Windows' and programs' own folders hold no game saves.
        if ["temp", "microsoft", "packages", "programs", "cache"].iter().any(|skip| name.eq_ignore_ascii_case(skip)) { continue; }
        let folder_name = key(&name);
        // Short names such as "EA" are inside far too many others to count.
        let named = folder_name.len() >= 4 && game.len() >= 4 && (folder_name.contains(game) || game.contains(&folder_name));
        if named {
            let mut inside = Vec::new();
            saves_inside(&path, 2, &mut inside);
            if inside.is_empty() { out.named.push(path); } else { out.named.append(&mut inside); }
        } else if save_like(&name) {
            out.others.push(path);
        } else if depth > 0 {
            walk(&path, depth - 1, game, out);
        }
    }
}

/// `roots` are where Windows games keep saves, `numbered` where emulators keep them by store id.
pub fn candidates(name: &str, game_folder: &Path, roots: &[PathBuf], numbered: &[PathBuf]) -> Candidates {
    let mut out = Candidates::default();
    // Not a whole drive.
    if game_folder.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count() >= 2 {
        saves_inside(game_folder, 4, &mut out.named);
    }
    for root in roots { walk(root, 2, &key(name), &mut out); }
    for root in numbered { out.others.extend(folders(root).map(|f| f.1)); }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_named_folders_from_ones_that_only_look_like_saves() {
        let root = std::env::temp_dir().join(format!("shelf-find-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for folder in ["data/Studio/My Game/SaveGames", "data/BBQ/Saved/SaveGames", "data/Temp/save", "emu/42", "games/My Game/user/savedata"] {
            fs::create_dir_all(root.join(folder)).unwrap();
        }
        let found = candidates("My Game", &root.join("games/My Game"), &[root.join("data")], &[root.join("emu")]);
        assert_eq!(found.named, [root.join("games/My Game").join("user").join("savedata"), root.join("data").join("Studio").join("My Game").join("SaveGames")]);
        assert_eq!(found.others, [root.join("data").join("BBQ").join("Saved").join("SaveGames"), root.join("emu").join("42")]);
        fs::remove_dir_all(root).unwrap();
    }
}
