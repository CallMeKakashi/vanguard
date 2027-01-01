//! Two-way sync of one game's save folder with its copy in the sync folder.
//!
//! What each file looked like after the last sync is remembered per PC. A file that differs from that on
//! one side only was changed there; on both sides it is a conflict, and the player picks a side for the
//! whole game. Nothing is overwritten or removed without first being copied to the backups.

use std::collections::{BTreeMap, BTreeSet};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use std::{fs, sync::Mutex};

/// Size and modified time in seconds.
type Stamp = (u64, u64);
type Files = BTreeMap<String, Stamp>;

const PARTIAL: &str = "shelf-tmp";

#[derive(serde::Serialize, Default, Debug)]
pub struct Report {
    /// Files to copy to the synced folder, and from it.
    pub push: Vec<String>,
    pub pull: Vec<String>,
    /// Files to remove on one side because they were removed on the other.
    pub remove_synced: Vec<String>,
    pub remove_local: Vec<String>,
    pub conflicts: Vec<String>,
    /// This PC has never synced this game.
    pub first: bool,
    pub applied: bool,
}

/// Every file under a folder. A missing folder is empty; any other trouble stops the sync,
/// because a file that cannot be seen would look deleted.
fn scan(root: &Path) -> io::Result<Files> {
    fn walk(root: &Path, folder: &Path, out: &mut Files) -> io::Result<()> {
        for entry in fs::read_dir(folder)? {
            let entry = entry?;
            let (path, meta) = (entry.path(), entry.metadata()?);
            if meta.is_symlink() { continue; }
            if meta.is_dir() { walk(root, &path, out)?; continue; }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name == "desktop.ini" || name == "thumbs.db" || name.ends_with(".log") || name.ends_with(".ffs_db") || name.ends_with(".ffs_lock") || name.ends_with(PARTIAL) { continue; }
            let changed = meta.modified()?.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
            let relative = path.strip_prefix(root).map_err(io::Error::other)?;
            out.insert(relative.to_string_lossy().into_owned(), (meta.len(), changed));
        }
        Ok(())
    }
    let mut out = Files::new();
    match fs::metadata(root) {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(out),
        Err(e) => Err(e),
        Ok(_) => walk(root, root, &mut out).map(|()| out),
    }
}

fn same(a: Option<&Stamp>, b: Option<&Stamp>) -> bool {
    match (a, b) {
        (None, None) => true,
        // Some drives and cloud folders round times to two seconds.
        (Some(a), Some(b)) => a.0 == b.0 && a.1.abs_diff(b.1) <= 2,
        _ => false,
    }
}

/// Files under their lower-case names, each with its real name.
fn folded(files: &Files) -> std::collections::BTreeMap<String, (&str, Stamp)> {
    files.iter().map(|(name, stamp)| (name.to_lowercase(), (name.as_str(), *stamp))).collect()
}

/// What a sync would do. `keep` settles conflicts: "local" or "synced".
fn plan(local: &Files, synced: &Files, base: &Files, keep: Option<&str>) -> Report {
    // A whole side gone is a moved folder or an absent drive far more often than a wish to delete
    // every save, so the memory is dropped and the other side is copied back.
    let empty = Files::new();
    let base = if local.is_empty() || synced.is_empty() { &empty } else { base };
    // Windows takes `a.sav` and `A.sav` for one file, so they are compared as one.
    let (local, synced, base) = (folded(local), folded(synced), folded(base));
    let mut report = Report::default();
    for key in local.keys().chain(synced.keys()).collect::<BTreeSet<_>>() {
        let (l, s, b) = (local.get(key).map(|f| f.1), synced.get(key).map(|f| f.1), base.get(key).map(|f| f.1));
        if same(l.as_ref(), s.as_ref()) { continue; }
        let path = local.get(key).or_else(|| synced.get(key)).map(|f| f.0).unwrap_or(key);
        let from_local = if same(l.as_ref(), b.as_ref()) { false }
            else if same(s.as_ref(), b.as_ref()) { true }
            // Never seen before and only on one side: it is simply new.
            else if b.is_none() && (l.is_none() || s.is_none()) { l.is_some() }
            else if let Some(side) = keep { side == "local" }
            else { report.conflicts.push(path.to_string()); continue; };
        // A copy is named as its source is.
        let path = if from_local { path } else { synced.get(key).map(|f| f.0).unwrap_or(path) };
        let list = match (from_local, l, s) {
            (true, Some(_), _) => &mut report.push,
            (true, None, _) => &mut report.remove_synced,
            (false, _, Some(_)) => &mut report.pull,
            (false, _, None) => &mut report.remove_local,
        };
        list.push(path.to_string());
    }
    report
}

/// Copies beside the target and renames, so a stop halfway leaves the old file whole. The time is kept.
fn copy(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(parent) = to.parent() { fs::create_dir_all(parent)?; }
    let mut partial = to.as_os_str().to_owned();
    partial.push(".");
    partial.push(PARTIAL);
    fs::copy(from, &partial)?;
    fs::rename(&partial, to)
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

pub struct Game<'a> {
    pub local: &'a Path,
    pub synced: &'a Path,
    /// This game's own folder for the memory of the last sync and for backups.
    pub data: &'a Path,
}

static BUSY: Mutex<()> = Mutex::new(());

#[derive(serde::Serialize, serde::Deserialize)]
struct Memory { local: PathBuf, files: Files }

impl Game<'_> {
    /// Compares, and when `apply` is set and no conflict is left, syncs.
    pub fn sync(&self, keep: Option<&str>, apply: bool) -> io::Result<Report> {
        let _one_at_a_time = BUSY.lock().unwrap_or_else(|e| e.into_inner());
        let memory_file = self.data.join("last-sync.json");
        // Memory of another folder says nothing about this one.
        let memory = fs::read(&memory_file).ok().and_then(|b| serde_json::from_slice::<Memory>(&b).ok())
            .filter(|m| m.local == self.local);
        let (local, synced) = (scan(self.local)?, scan(self.synced)?);
        let mut report = plan(&local, &synced, memory.as_ref().map_or(&Files::new(), |m| &m.files), keep);
        report.first = memory.is_none();
        if !apply || !report.conflicts.is_empty() || (local.is_empty() && synced.is_empty()) {
            return Ok(report);
        }
        let backup = self.data.join("backups").join(now().to_string());
        if report.first {
            for path in local.keys() {
                copy(&self.local.join(path), &backup.join("local").join(path))?;
            }
        }
        let sides = [
            (&report.push, &report.remove_synced, self.local, self.synced, "synced"),
            (&report.pull, &report.remove_local, self.synced, self.local, "local"),
        ];
        for (copies, removals, from, to, side) in sides {
            for path in copies.iter().chain(removals) {
                let old = to.join(path);
                if old.exists() { copy(&old, &backup.join(side).join(path))?; }
            }
            for path in copies { copy(&from.join(path), &to.join(path))?; }
            for path in removals { fs::remove_file(to.join(path))?; }
        }
        // Only files now alike on both sides are remembered.
        let (local, synced) = (scan(self.local)?, scan(self.synced)?);
        let other = folded(&synced);
        let files = local.into_iter().filter(|(path, stamp)| same(Some(stamp), other.get(&path.to_lowercase()).map(|f| &f.1))).collect();
        fs::create_dir_all(self.data)?;
        fs::write(memory_file, serde_json::to_vec(&Memory { local: self.local.to_path_buf(), files })?)?;
        report.applied = true;
        Ok(report)
    }

    /// The times of the backups, newest first.
    pub fn backups(&self) -> Vec<u64> {
        let mut all: Vec<u64> = fs::read_dir(self.data.join("backups")).into_iter().flatten().flatten()
            .filter_map(|e| e.file_name().to_str()?.parse().ok()).collect();
        all.sort_unstable_by(|a, b| b.cmp(a));
        all
    }

    /// Puts one backup's files back into this PC's save folder, backing up what they replace.
    pub fn restore(&self, time: u64) -> io::Result<()> {
        let _one_at_a_time = BUSY.lock().unwrap_or_else(|e| e.into_inner());
        let from = self.data.join("backups").join(time.to_string());
        let undo = self.data.join("backups").join(now().max(time + 1).to_string()).join("local");
        // The synced copy first, so that this PC's own version wins when a file is in both.
        for side in ["synced", "local"] {
            let folder = from.join(side);
            for path in scan(&folder)?.keys() {
                let target = self.local.join(path);
                let kept = undo.join(path);
                if target.exists() && !kept.exists() { copy(&target, &kept)?; }
                copy(&folder.join(path), &target)?;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn syncs_both_ways_without_losing_a_file() {
        let root = std::env::temp_dir().join(format!("shelf-saves-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let (local, synced, data) = (root.join("local"), root.join("synced"), root.join("data"));
        let game = Game { local: &local, synced: &synced, data: &data };
        let put = |folder: &Path, name: &str, text: &str| {
            fs::create_dir_all(folder).unwrap();
            fs::write(folder.join(name), text).unwrap();
        };
        let read = |folder: &Path, name: &str| fs::read_to_string(folder.join(name)).ok();

        put(&local, "a", "mine");
        put(&local, "x.log", "skip");
        // FreeFileSync keeps its own notes beside the saves it syncs.
        put(&local, "sync.ffs_db", "mine");
        put(&synced, "sync.ffs_db", "theirs, longer");
        put(&synced, "b", "theirs");
        put(&synced, "a", "theirs, longer");
        // Differing on a first sync: nothing happens until a side is picked.
        let first = game.sync(None, true).unwrap();
        assert!(first.first && !first.applied);
        assert_eq!((first.conflicts, read(&local, "b")), (vec!["a".to_string()], None));

        assert!(game.sync(Some("local"), true).unwrap().applied);
        assert_eq!(read(&synced, "a").unwrap(), "mine");
        assert_eq!(read(&local, "b").unwrap(), "theirs");
        assert_eq!(read(&synced, "x.log"), None);
        // The replaced synced file is in the backups.
        let backup = data.join("backups").join(game.backups()[0].to_string());
        assert_eq!(read(&backup.join("synced"), "a").unwrap(), "theirs, longer");

        // A deletion travels, and is backed up.
        fs::remove_file(synced.join("b")).unwrap();
        assert_eq!(game.sync(None, true).unwrap().remove_local, ["b"]);
        assert_eq!(read(&local, "b"), None);

        // A vanished folder is filled again, not copied over the other side as deletions.
        fs::remove_dir_all(&synced).unwrap();
        assert_eq!(game.sync(None, true).unwrap().push, ["a"]);

        game.restore(game.backups()[0]).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_name_differing_only_in_case_is_the_same_file() {
        let files = |name: &str, size| Files::from([(name.to_string(), (size, 10))]);
        let renamed = plan(&files("A.sav", 1), &files("a.sav", 1), &files("a.sav", 1), None);
        assert!(renamed.push.is_empty() && renamed.remove_synced.is_empty() && renamed.conflicts.is_empty());
        assert_eq!(plan(&files("A.sav", 2), &files("a.sav", 3), &Files::new(), None).conflicts, ["A.sav"]);
    }

    #[test]
    fn a_change_on_both_sides_is_a_conflict() {
        let files = |size| Files::from([("a".to_string(), (size, 10)), ("same".to_string(), (1, 1))]);
        assert_eq!(plan(&files(2), &files(3), &files(1), None).conflicts, ["a"]);
        assert_eq!(plan(&files(2), &files(1), &files(1), None).push, ["a"]);
        assert_eq!(plan(&files(1), &files(3), &files(1), None).pull, ["a"]);
    }
}
