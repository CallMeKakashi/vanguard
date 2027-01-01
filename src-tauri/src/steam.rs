//! The only place Shelf writes Steam's files: one account's shortcuts, art and collections.
//!
//! Every new file is worked out before anything is written, what is replaced is copied to a backup
//! first, and a file Shelf could not write back byte for byte is left alone.

use serde_json::{json, Value as Json};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const LOCKED: &str = "DO NOT TOUCH";
const COLLECTIONS: &str = "cloudstorage/cloud-storage-namespace-1.json";
const MODIFIED: &str = "cloudstorage/cloud-storage-namespace-1.modified.json";

#[derive(serde::Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Change {
    /// Added, or updated when the appid is already there. Fields left out are not touched.
    pub upsert: Vec<Shortcut>,
    pub remove: Vec<u32>,
    pub art: Vec<Art>,
    pub collections: Vec<Collection>,
    /// Give a shortcut with an empty icon the icon that is already among its art.
    pub fill_icons: bool,
}

#[derive(serde::Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Shortcut { pub appid: u32, pub name: Option<String>, pub exe: Option<String>, pub start_dir: Option<String>, pub options: Option<String>, pub icon: Option<String> }

/// `kind` is the end of the art's file name: "", "p", "_hero", "_logo" or "_icon".
#[derive(serde::Deserialize)]
pub struct Art { pub appid: u32, pub kind: String, pub from: PathBuf }

#[derive(serde::Deserialize, Default)]
#[serde(default)]
pub struct Collection { pub name: String, pub add: Vec<u32>, pub remove: Vec<u32> }

// Steam's binary key/value format, kept whole and in order.
#[derive(Clone, Debug, PartialEq)]
enum Node { Map(Vec<(Vec<u8>, Node)>), Text(Vec<u8>), Int(u32) }

fn word(bytes: &[u8], at: &mut usize) -> Option<Vec<u8>> {
    let end = at.checked_add(bytes.get(*at..)?.iter().position(|b| *b == 0)?)?;
    let out = bytes[*at..end].to_vec();
    *at = end + 1;
    Some(out)
}

fn read_map(bytes: &[u8], at: &mut usize, depth: u8) -> Option<Vec<(Vec<u8>, Node)>> {
    let mut out = Vec::new();
    loop {
        let kind = *bytes.get(*at)?;
        *at += 1;
        if kind == 8 { return Some(out); }
        let key = word(bytes, at)?;
        let node = match kind {
            0 if depth < 8 => Node::Map(read_map(bytes, at, depth + 1)?),
            1 => Node::Text(word(bytes, at)?),
            2 => {
                let number = u32::from_le_bytes(bytes.get(*at..*at + 4)?.try_into().ok()?);
                *at += 4;
                Node::Int(number)
            }
            _ => return None,
        };
        out.push((key, node));
    }
}

fn write_map(map: &[(Vec<u8>, Node)], out: &mut Vec<u8>) {
    for (key, node) in map {
        out.push(match node { Node::Map(_) => 0, Node::Text(_) => 1, Node::Int(_) => 2 });
        out.extend(key);
        out.push(0);
        match node {
            Node::Map(inner) => write_map(inner, out),
            Node::Text(text) => { out.extend(text); out.push(0); }
            Node::Int(number) => out.extend(number.to_le_bytes()),
        }
    }
    out.push(8);
}

type Fields = Vec<(Vec<u8>, Node)>;

fn field<'a>(fields: &'a Fields, name: &str) -> Option<&'a Node> {
    fields.iter().find(|f| f.0.eq_ignore_ascii_case(name.as_bytes())).map(|f| &f.1)
}

fn set(fields: &mut Fields, name: &str, node: Node) {
    match fields.iter_mut().find(|f| f.0.eq_ignore_ascii_case(name.as_bytes())) {
        Some(found) => found.1 = node,
        None => fields.push((name.into(), node)),
    }
}

fn appid(entry: &Node) -> Option<u32> {
    match entry { Node::Map(f) => match field(f, "appid") { Some(Node::Int(id)) => Some(*id), _ => None }, _ => None }
}

/// The new shortcuts file.
fn shortcuts(bytes: &[u8], change: &Change, grid: &Path) -> Result<Vec<u8>, String> {
    let strange = || "shortcuts.vdf is not as expected, so it was left alone".to_string();
    let mut at = 0;
    let mut root = read_map(bytes, &mut at, 0).ok_or_else(strange)?;
    let mut again = Vec::new();
    write_map(&root, &mut again);
    if again != bytes { return Err(strange()); }
    let list = match root.iter_mut().find(|f| f.0.eq_ignore_ascii_case(b"shortcuts")) {
        Some((_, Node::Map(list))) => list,
        _ => return Err(strange()),
    };
    list.retain(|(_, entry)| !appid(entry).is_some_and(|id| change.remove.contains(&id)));
    for new in &change.upsert {
        // Steam's ids for shortcuts have the top bit set.
        if new.appid < 0x8000_0000 { return Err(format!("{} is not a shortcut id", new.appid)); }
        let found = list.iter().position(|(_, e)| appid(e) == Some(new.appid));
        let index = found.unwrap_or_else(|| {
            let text = |s: &str| Node::Text(s.into());
            let mut fields: Fields = vec![(b"appid".to_vec(), Node::Int(new.appid))];
            for name in ["AppName", "Exe", "StartDir", "icon", "ShortcutPath", "LaunchOptions"] { fields.push((name.into(), text(""))); }
            for (name, value) in [("IsHidden", 0), ("AllowDesktopConfig", 1), ("AllowOverlay", 1), ("OpenVR", 0), ("Devkit", 0)] { fields.push((name.into(), Node::Int(value))); }
            fields.push((b"DevkitGameID".to_vec(), text("")));
            fields.push((b"DevkitOverrideAppID".to_vec(), Node::Int(0)));
            fields.push((b"LastPlayTime".to_vec(), Node::Int(0)));
            fields.push((b"tags".to_vec(), Node::Map(Vec::new())));
            list.push((Vec::new(), Node::Map(fields)));
            list.len() - 1
        });
        let Node::Map(fields) = &mut list[index].1 else { return Err(strange()) };
        for (name, value) in [("AppName", &new.name), ("Exe", &new.exe), ("StartDir", &new.start_dir), ("LaunchOptions", &new.options), ("icon", &new.icon)] {
            if let Some(value) = value {
                if value.contains('\0') { return Err(format!("{name} holds a zero byte")); }
                set(fields, name, Node::Text(value.as_bytes().to_vec()));
            }
        }
    }
    for (index, (key, entry)) in list.iter_mut().enumerate() {
        *key = index.to_string().into_bytes();
        let Some(id) = appid(entry) else { continue };
        let Node::Map(fields) = entry else { continue };
        if change.fill_icons && field(fields, "icon").is_none_or(|n| *n == Node::Text(Vec::new())) {
            // Art this same change brings in counts too.
            let coming = |extension: &str| change.art.iter().any(|a| a.appid == id && a.kind == "_icon" && a.from.extension().is_some_and(|x| x.eq_ignore_ascii_case(extension)));
            let icon = ["ico", "png"].iter().map(|e| (e, grid.join(format!("{id}_icon.{e}")))).find(|(e, p)| p.is_file() || coming(e)).map(|(_, p)| p);
            if let Some(icon) = icon { set(fields, "icon", Node::Text(icon.to_string_lossy().as_bytes().to_vec())); }
        }
    }
    let mut out = Vec::new();
    write_map(&root, &mut out);
    Ok(out)
}

/// The new collections file and list of changed keys.
fn collections(file: &str, modified: &str, changes: &[Collection], now: u64) -> Result<(String, String), String> {
    let strange = |e: serde_json::Error| format!("Steam's collections file is not as expected: {e}");
    let mut all: Vec<(String, Json)> = serde_json::from_str(file).map_err(strange)?;
    let mut keys: Vec<String> = serde_json::from_str(modified).map_err(strange)?;
    for change in changes {
        if change.name.trim().eq_ignore_ascii_case(LOCKED) { return Err(format!("Shelf never changes {LOCKED}")); }
        let named = |entry: &Json| {
            let value: Json = serde_json::from_str(entry.get("value")?.as_str()?).ok()?;
            let live = entry.get("is_deleted").and_then(Json::as_bool) != Some(true);
            (live && value.get("name")?.as_str()? == change.name && value.get("filterSpec").is_none()).then_some(value)
        };
        let found = all.iter().position(|(key, entry)| key.starts_with("user-collections.") && named(entry).is_some());
        let index = match found {
            Some(index) => index,
            None if change.add.is_empty() => continue,
            None => {
                let id = format!("uc-shelf{now:x}{}", all.len());
                let key = format!("user-collections.{id}");
                let value = json!({ "id": id, "name": change.name, "added": [], "removed": [] }).to_string();
                all.push((key.clone(), json!({ "key": key, "timestamp": now, "value": value })));
                all.len() - 1
            }
        };
        let (key, entry) = &mut all[index];
        let mut value = named(entry).ok_or("Collection could not be read")?;
        let before: Vec<u32> = value.get("added").and_then(|a| serde_json::from_value(a.clone()).ok()).ok_or("Collection holds no list")?;
        let mut added: Vec<u32> = before.iter().copied().filter(|id| !change.remove.contains(id)).collect();
        for id in &change.add {
            if !added.contains(id) { added.push(*id); }
        }
        if added == before { continue; }
        // A game Steam remembers as taken out would stay out.
        if let Some(removed) = value.get_mut("removed").and_then(Json::as_array_mut) {
            removed.retain(|id| !change.add.iter().any(|a| id.as_u64() == Some(u64::from(*a))));
        }
        value["added"] = json!(added);
        entry["value"] = Json::String(value.to_string());
        entry["timestamp"] = json!(now);
        if !keys.contains(key) { keys.push(key.clone()); }
    }
    Ok((serde_json::to_string(&all).map_err(strange)?, serde_json::to_string(&keys).map_err(strange)?))
}

/// Writes beside and renames, so a stop halfway leaves the old file whole.
fn replace(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut next = path.as_os_str().to_owned();
    next.push(".shelf-tmp");
    fs::write(&next, bytes).and_then(|()| fs::rename(&next, path)).map_err(|e| format!("{}: {e}", path.display()))
}

/// Applies a change to one account's `config` folder. Returns how many files changed.
/// The caller makes sure Steam is closed.
pub fn apply(config: &Path, backups: &Path, change: &Change) -> Result<usize, String> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let grid = config.join("grid");
    let read = |name: &str| fs::read(config.join(name)).map_err(|e| format!("{name}: {e}"));
    let text = |name: &str| String::from_utf8(read(name)?).map_err(|e| format!("{name}: {e}"));

    let mut writes: Vec<(String, Vec<u8>)> = Vec::new();
    if !change.upsert.is_empty() || !change.remove.is_empty() || change.fill_icons {
        // An account that never had a non-Steam game has no file yet.
        let old = if config.join("shortcuts.vdf").exists() { read("shortcuts.vdf")? } else { b"\0shortcuts\0\x08\x08".to_vec() };
        let new = shortcuts(&old, change, &grid)?;
        if new != old { writes.push(("shortcuts.vdf".into(), new)); }
    }
    if !change.collections.is_empty() {
        let (old, old_keys) = (text(COLLECTIONS)?, text(MODIFIED)?);
        let (new, keys) = collections(&old, &old_keys, &change.collections, now)?;
        // Compared as data: writing JSON again may order it differently.
        let parsed = |s: &str| serde_json::from_str::<Json>(s).ok();
        if parsed(&new) != parsed(&old) {
            writes.push((COLLECTIONS.into(), new.into_bytes()));
            writes.push((MODIFIED.into(), keys.into_bytes()));
        }
    }
    for art in &change.art {
        let extension = art.from.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
        if !["", "p", "_hero", "_logo", "_icon"].contains(&art.kind.as_str()) || !["png", "jpg", "jpeg", "ico", "webp"].contains(&extension.as_str()) {
            return Err(format!("{} is not art", art.from.display()));
        }
        let bytes = fs::read(&art.from).map_err(|e| format!("{}: {e}", art.from.display()))?;
        let name = format!("grid/{}{}.{extension}", art.appid, art.kind);
        if fs::read(config.join(&name)).ok().as_ref() != Some(&bytes) { writes.push((name, bytes)); }
    }

    let backup = backups.join(now.to_string());
    for (name, _) in &writes {
        let (from, to) = (config.join(name), backup.join(name));
        // The first copy of a second is the true original.
        if from.exists() && !to.exists() {
            fs::create_dir_all(to.parent().unwrap_or(&backup)).and_then(|()| fs::copy(&from, &to)).map_err(|e| format!("backup of {name}: {e}"))?;
        }
    }
    if !change.art.is_empty() { fs::create_dir_all(&grid).map_err(|e| e.to_string())?; }
    for (name, bytes) in &writes { replace(&config.join(name), bytes)?; }
    Ok(writes.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: u32, name: &str) -> Node {
        Node::Map(vec![(b"appid".to_vec(), Node::Int(id)), (b"appname".to_vec(), Node::Text(name.into())),
            (b"icon".to_vec(), Node::Text(Vec::new())), (b"Odd".to_vec(), Node::Int(7))])
    }

    fn fixture(root: &Path) -> PathBuf {
        let config = root.join("config");
        fs::create_dir_all(config.join("cloudstorage")).unwrap();
        fs::create_dir_all(config.join("grid")).unwrap();
        let mut bytes = Vec::new();
        write_map(&[(b"shortcuts".to_vec(), Node::Map(vec![(b"0".to_vec(), entry(0x8000_0001, "A")), (b"1".to_vec(), entry(0x8000_0002, "B"))]))], &mut bytes);
        fs::write(config.join("shortcuts.vdf"), bytes).unwrap();
        fs::write(config.join("grid/2147483650_icon.png"), "icon").unwrap();
        let collection = |name: &str, key: &str| json!([key, { "key": key, "timestamp": 1, "version": "9",
            "value": json!({ "id": "x", "name": name, "added": [1], "removed": [2] }).to_string() }]);
        fs::write(config.join(COLLECTIONS), json!([collection("Not Installed", "user-collections.uc-a"), collection(LOCKED, "user-collections.uc-b")]).to_string()).unwrap();
        fs::write(config.join(MODIFIED), "[]").unwrap();
        config
    }

    #[test]
    fn changes_only_what_was_asked_and_backs_it_up() {
        let root = std::env::temp_dir().join(format!("shelf-steam-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let config = fixture(&root);
        let original = fs::read(config.join("shortcuts.vdf")).unwrap();
        let collection = |name: &str, add: &[u32], remove: &[u32]| Collection { name: name.into(), add: add.to_vec(), remove: remove.to_vec() };

        // The locked collection stops the whole change.
        let locked = Change { remove: vec![0x8000_0001], collections: vec![collection("do not touch", &[5], &[])], ..Default::default() };
        assert!(apply(&config, &root.join("backups"), &locked).is_err());
        assert_eq!(fs::read(config.join("shortcuts.vdf")).unwrap(), original);

        let change = Change {
            remove: vec![0x8000_0001],
            upsert: vec![Shortcut { appid: 0x8000_0003, name: Some("C".into()), ..Default::default() }],
            collections: vec![collection("Not Installed", &[2], &[1]), collection("New", &[3], &[])],
            fill_icons: true,
            art: vec![Art { appid: 0x8000_0003, kind: "p".into(), from: config.join("grid/2147483650_icon.png") }],
        };
        assert_eq!(apply(&config, &root.join("backups"), &change).unwrap(), 4);
        assert_eq!(fs::read(config.join("grid/2147483651p.png")).unwrap(), b"icon");
        let bytes = fs::read(config.join("shortcuts.vdf")).unwrap();
        let map = read_map(&bytes, &mut 0, 0).unwrap();
        let Node::Map(list) = &map[0].1 else { panic!() };
        assert_eq!(list.iter().map(|e| (e.0.clone(), appid(&e.1).unwrap())).collect::<Vec<_>>(), [(b"0".to_vec(), 0x8000_0002), (b"1".to_vec(), 0x8000_0003)]);
        let Node::Map(kept) = &list[0].1 else { panic!() };
        assert_eq!(field(kept, "odd"), Some(&Node::Int(7)));
        assert!(matches!(field(kept, "icon"), Some(Node::Text(t)) if t.ends_with(b"_icon.png")));

        let all: Vec<(String, Json)> = serde_json::from_str(&fs::read_to_string(config.join(COLLECTIONS)).unwrap()).unwrap();
        let value: Json = serde_json::from_str(all[0].1["value"].as_str().unwrap()).unwrap();
        assert_eq!((value["added"].clone(), value["removed"].clone(), all[0].1["version"].clone()), (json!([2]), json!([]), json!("9")));
        assert_eq!((all[1].1["timestamp"].clone(), all.len()), (json!(1), 3));
        let backup = fs::read_dir(root.join("backups")).unwrap().next().unwrap().unwrap().path();
        assert_eq!(fs::read(backup.join("shortcuts.vdf")).unwrap(), original);

        // A new account gets its first shortcuts file.
        let fresh = root.join("fresh");
        fs::create_dir_all(&fresh).unwrap();
        let first = Change { upsert: vec![Shortcut { appid: 0x8000_0009, ..Default::default() }], ..Default::default() };
        assert_eq!(apply(&fresh, &root.join("backups"), &first).unwrap(), 1);

        let iconed = Change { upsert: vec![Shortcut { appid: 0x8000_000a, ..Default::default() }], fill_icons: true,
            art: vec![Art { appid: 0x8000_000a, kind: "_icon".into(), from: config.join("grid/2147483650_icon.png") }], ..Default::default() };
        apply(&fresh, &root.join("backups"), &iconed).unwrap();
        assert!(String::from_utf8_lossy(&fs::read(fresh.join("shortcuts.vdf")).unwrap()).contains("2147483658_icon.png"));

        // The same change again writes nothing.
        assert_eq!(apply(&config, &root.join("backups"), &change).unwrap(), 0);
        fs::remove_dir_all(root).unwrap();
    }

    /// Run by hand on a copy of a real `config` folder, named in SHELF_STEAM_COPY.
    #[test]
    #[ignore]
    fn handles_a_copy_of_real_files() {
        let config = PathBuf::from(std::env::var("SHELF_STEAM_COPY").unwrap());
        let change = Change { fill_icons: true, collections: vec![Collection { name: "Shelf test".into(), add: vec![1], remove: vec![] }], ..Default::default() };
        let before = fs::read_to_string(config.join(COLLECTIONS)).unwrap();
        println!("files changed: {}", apply(&config, &config.join("backups"), &change).unwrap());
        let parse = |s: &str| serde_json::from_str::<Vec<(String, Json)>>(s).unwrap();
        let (old, new) = (parse(&before), parse(&fs::read_to_string(config.join(COLLECTIONS)).unwrap()));
        assert_eq!((new.len(), &new[..old.len()]), (old.len() + 1, &old[..]));
    }
}
