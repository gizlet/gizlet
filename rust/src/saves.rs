//! Declarative legacy battery-save discovery and safe atomic importer (T#337).
//!
//! Driven exclusively by `PlatformEntry.save_import` from `spec/platforms.json`
//! (and `GET /api/v1/platforms`), with zero hardcoded platform `match` tables.
//!
//! Safety guarantees:
//! - Rejects symlinks at EVERY path component between `vol_root` and the source
//!   save file (traversing component-by-component with `openat(..., O_NOFOLLOW)`
//!   on Unix + bounded reads up to `policy.max_bytes`, default 16 MiB).
//! - Never scans or touches savestates (`.state`, `.ss*`).
//! - Serializes destination writes per `saves/` directory with an advisory lock
//!   (`.save-import.lock`), publishes `NewOnly` saves via atomic no-replace
//!   (`hard_link` -> `AlreadyExists` treated as `Conflict`), and backs up every
//!   replaced conflict save to `.bak.<unix_ts>` before atomic rename.

use crate::platforms::SaveImportPolicy;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

/// Comparison state between a discovered legacy save and the target profile save.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveImportState {
    /// Target save does not exist yet.
    New,
    /// Target save exists and differs in bytes (or companion `.rtc` differs).
    Conflict,
    /// Target save (and companion `.rtc`, if any) already matches byte-for-byte.
    AlreadySynced,
}

/// Strategy chosen by the user when executing batch or single-game save import.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveImportMode {
    /// Import only `New` saves; leave `Conflict` saves untouched.
    NewOnly,
    /// Import both `New` and `Conflict` saves, backing up each overwritten target to `.bak.<ts>`.
    AllWithBackup,
}

/// Outcome of importing a single [`SaveCandidate`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveImportAction {
    ImportedNew,
    ImportedWithBackup,
    SkippedAlreadySynced,
    SkippedConflict,
}

/// One discovered legacy battery save paired with its exact target profile path.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SaveCandidate {
    pub app_id: String,
    pub game_title: String,
    pub platform: String,
    /// Mounted storage volume root used to enforce no-symlink containment during reads.
    pub source_vol_root: PathBuf,
    /// Trusted profile root used to enforce no-symlink containment on destination writes.
    pub target_profile_root: PathBuf,
    pub source_path: PathBuf,
    pub source_size: u64,
    pub companion_sources: Vec<(String, PathBuf)>,
    pub target_path: PathBuf,
    pub companion_targets: Vec<(String, PathBuf)>,
    pub max_bytes: u64,
    pub state: SaveImportState,
    pub existing_target_size: Option<u64>,
}

/// Batch import summary returned by [`import_save_candidates`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SaveImportSummary {
    pub imported_new: usize,
    pub imported_with_backup: usize,
    pub skipped_synced: usize,
    pub skipped_conflict: usize,
    pub touched_app_ids: Vec<String>,
    pub failed: Vec<(String, String)>,
}

impl SaveImportSummary {
    pub fn total_imported(&self) -> usize {
        self.imported_new + self.imported_with_backup
    }
}

#[derive(Clone, Debug)]
struct CachedFileEntry {
    path: PathBuf,
    size: u64,
}

/// Per-directory `read_dir` cache so batch scanning hundreds of ROMs reads each
/// directory at most once without traversing the full card or following symlinks.
#[derive(Default)]
pub struct DirCache {
    dirs: HashMap<PathBuf, HashMap<String, CachedFileEntry>>,
}

impl DirCache {
    fn lookup(
        &mut self,
        vol_root: &Path,
        dir: &Path,
        filename_lower: &str,
    ) -> Option<CachedFileEntry> {
        if !self.dirs.contains_key(dir) {
            let mut map = HashMap::new();
            if is_dir_contained_without_symlinks(vol_root, dir) {
                if let Ok(rd) = fs::read_dir(dir) {
                    for entry in rd.flatten() {
                        let path = entry.path();
                        let Ok(meta) = fs::symlink_metadata(&path) else {
                            continue;
                        };
                        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
                            continue;
                        }
                        let Some(name) = entry.file_name().to_str().map(str::to_ascii_lowercase)
                        else {
                            continue;
                        };
                        map.insert(
                            name,
                            CachedFileEntry {
                                path,
                                size: meta.len(),
                            },
                        );
                    }
                }
            }
            self.dirs.insert(dir.to_path_buf(), map);
        }
        self.dirs
            .get(dir)
            .and_then(|m| m.get(filename_lower))
            .cloned()
    }
}

/// Extracts the filename stem, preserving double-extension handling for `.p8.png`.
pub fn rom_filename_stem(rel_or_name: &str) -> Option<String> {
    let fname = rel_or_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(rel_or_name)
        .trim();
    if fname.is_empty() {
        return None;
    }
    let lower = fname.to_ascii_lowercase();
    let stem = if lower.ends_with(".p8.png") && fname.len() > 7 {
        &fname[..fname.len() - 7]
    } else if let Some(dot) = fname.rfind('.') {
        if dot > 0 {
            &fname[..dot]
        } else {
            fname
        }
    } else {
        fname
    };
    (!stem.is_empty()).then(|| stem.to_string())
}

pub(crate) fn is_safe_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.starts_with('/') || rel.starts_with('\\') {
        return false;
    }
    Path::new(rel)
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
}

/// Verifies `dir` is equal to or strictly inside `vol_root` with ZERO symlinked
/// path components anywhere below `vol_root`.
pub fn is_dir_contained_without_symlinks(vol_root: &Path, dir: &Path) -> bool {
    let Ok(rel) = dir.strip_prefix(vol_root) else {
        return false;
    };
    let mut cur = vol_root.to_path_buf();
    for comp in rel.components() {
        let Component::Normal(seg) = comp else {
            return false;
        };
        cur.push(seg);
        let Ok(meta) = fs::symlink_metadata(&cur) else {
            return false;
        };
        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
            return false;
        }
    }
    match (fs::canonicalize(vol_root), fs::canonicalize(dir)) {
        (Ok(root_c), Ok(dir_c)) => dir_c.starts_with(&root_c),
        _ => false,
    }
}

/// Opens `target` strictly beneath `root` without following symlinks on ANY
/// intermediate directory component OR the final file component.
#[cfg(unix)]
pub fn open_file_contained_nofollow(root: &Path, target: &Path) -> Result<File, String> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt as _;
    use std::os::unix::io::FromRawFd as _;

    let rel = target.strip_prefix(root).map_err(|_| {
        format!(
            "source path {} escapes volume root {}",
            target.display(),
            root.display()
        )
    })?;
    let comps: Vec<&std::ffi::OsStr> = rel
        .components()
        .map(|c| match c {
            Component::Normal(seg) => Ok(seg),
            _ => Err(format!("unsafe path component in {}", target.display())),
        })
        .collect::<Result<_, _>>()?;
    if comps.is_empty() {
        return Err(format!("source path {} is a directory", target.display()));
    }

    let root_c = CString::new(root.as_os_str().as_bytes())
        .map_err(|_| format!("invalid root path {}", root.display()))?;
    let mut dir_fd = unsafe {
        libc::open(
            root_c.as_ptr(),
            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_CLOEXEC,
        )
    };
    if dir_fd < 0 {
        return Err(format!(
            "cannot open volume root {}: {}",
            root.display(),
            io::Error::last_os_error()
        ));
    }

    for seg in &comps[..comps.len() - 1] {
        let Ok(cseg) = CString::new(seg.as_bytes()) else {
            unsafe { libc::close(dir_fd) };
            return Err(format!("invalid path component in {}", target.display()));
        };
        let next_fd = unsafe {
            libc::openat(
                dir_fd,
                cseg.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        unsafe { libc::close(dir_fd) };
        if next_fd < 0 {
            return Err(format!(
                "refusing symlinked or inaccessible parent dir for {}: {}",
                target.display(),
                io::Error::last_os_error()
            ));
        }
        dir_fd = next_fd;
    }

    let leaf = comps[comps.len() - 1];
    let Ok(cleaf) = CString::new(leaf.as_bytes()) else {
        unsafe { libc::close(dir_fd) };
        return Err(format!("invalid filename in {}", target.display()));
    };
    let file_fd = unsafe {
        libc::openat(
            dir_fd,
            cleaf.as_ptr(),
            libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC,
        )
    };
    unsafe { libc::close(dir_fd) };
    if file_fd < 0 {
        return Err(format!(
            "cannot open {} without following symlinks: {}",
            target.display(),
            io::Error::last_os_error()
        ));
    }
    Ok(unsafe { File::from_raw_fd(file_fd) })
}

#[cfg(not(unix))]
pub fn open_file_contained_nofollow(root: &Path, target: &Path) -> Result<File, String> {
    let parent = target
        .parent()
        .ok_or_else(|| format!("missing parent for {}", target.display()))?;
    if !is_dir_contained_without_symlinks(root, parent) {
        return Err(format!(
            "source path {} escapes volume root {} or traverses symlink",
            target.display(),
            root.display()
        ));
    }
    let sym = fs::symlink_metadata(target)
        .map_err(|e| format!("cannot stat {}: {e}", target.display()))?;
    if sym.file_type().is_symlink() || !sym.file_type().is_file() {
        return Err(format!(
            "not a regular non-symlink file: {}",
            target.display()
        ));
    }
    OpenOptions::new()
        .read(true)
        .open(target)
        .map_err(|e| format!("cannot open {}: {e}", target.display()))
}

pub(crate) fn read_file_bounded(
    file: File,
    path: &Path,
    max_bytes: u64,
    allow_empty: bool,
) -> Result<Vec<u8>, String> {
    let meta = file
        .metadata()
        .map_err(|e| format!("cannot fstat {}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("not a regular file: {}", path.display()));
    }
    if !allow_empty && meta.len() == 0 {
        return Err(format!("empty save file: {}", path.display()));
    }
    if meta.len() > max_bytes {
        return Err(format!(
            "save file exceeds limit ({} > {} bytes): {}",
            meta.len(),
            max_bytes,
            path.display()
        ));
    }
    let cap = meta.len().min(max_bytes) as usize;
    let mut buf = Vec::with_capacity(cap);
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    if !allow_empty && buf.is_empty() {
        return Err(format!("empty save file: {}", path.display()));
    }
    if (buf.len() as u64) > max_bytes {
        return Err(format!(
            "save file grew beyond limit ({} bytes): {}",
            max_bytes,
            path.display()
        ));
    }
    Ok(buf)
}

/// Reads `path` strictly beneath `root` with `O_NOFOLLOW` on every path component
/// and a hard `max_bytes` upper bound.
pub fn read_contained_nofollow(
    root: &Path,
    path: &Path,
    max_bytes: u64,
) -> Result<Vec<u8>, String> {
    let file = open_file_contained_nofollow(root, path)?;
    read_file_bounded(file, path, max_bytes, false)
}

fn read_regular_nofollow(path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let sym =
        fs::symlink_metadata(path).map_err(|e| format!("cannot stat {}: {e}", path.display()))?;
    if sym.file_type().is_symlink() || !sym.file_type().is_file() {
        return Err(format!(
            "not a regular non-symlink file: {}",
            path.display()
        ));
    }
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = opts
        .open(path)
        .map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    read_file_bounded(file, path, max_bytes, false)
}

fn files_identical_with_source(vol_root: &Path, src: &Path, dst: &Path, max_bytes: u64) -> bool {
    let Ok(bytes_a) = read_contained_nofollow(vol_root, src, max_bytes) else {
        return false;
    };
    let Ok(bytes_b) = read_regular_nofollow(dst, max_bytes) else {
        return false;
    };
    bytes_a == bytes_b
}

/// Advisory per-directory lock serializing concurrent save imports for the same app.
struct SaveDirLock {
    #[cfg(unix)]
    _file: File,
}

impl SaveDirLock {
    #[cfg(unix)]
    fn acquire(saves_dir: &Path) -> Result<Self, String> {
        use std::os::fd::AsRawFd as _;
        fs::create_dir_all(saves_dir)
            .map_err(|e| format!("cannot create {}: {e}", saves_dir.display()))?;
        let lock_path = saves_dir.join(".save-import.lock");
        let file = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .truncate(false)
            .open(&lock_path)
            .map_err(|e| format!("cannot open save lock {}: {e}", lock_path.display()))?;
        let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) };
        if rc != 0 {
            return Err(format!(
                "cannot lock {}: {}",
                lock_path.display(),
                io::Error::last_os_error()
            ));
        }
        Ok(Self { _file: file })
    }

    #[cfg(not(unix))]
    fn acquire(saves_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(saves_dir)
            .map_err(|e| format!("cannot create {}: {e}", saves_dir.display()))?;
        Ok(Self {})
    }
}

/// Discovers the highest-priority legacy battery save on `vol_root` for one ROM,
/// using the platform's declarative [`SaveImportPolicy`].
///
/// Search order (bounded to `vol_root`, zero symlink traversal, zero full-disk recursion):
/// 1. `<rom_dir>/<stem>.<ext>` (outer stem first, then `.zip` inner `zip_entry` stem)
/// 2. `<rom_dir>/saves/<stem>.<ext>`
/// 3. Volume-level per-platform `saves/`:
///    - `<rom_parent_parent>/saves/<rom_dir_name>/`
///    - `<vol_root>/saves/<rom_dir_name>/`
///    - `<vol_root>/saves/<platform>/`
///    - `<vol_root>/saves/<simple_folder_hint>/`
/// 4. `<vol_root>/saves/<stem>.<ext>`
#[allow(clippy::too_many_arguments)]
pub fn discover_save_for_rom(
    policy: &SaveImportPolicy,
    folder_hints: &[String],
    vol_root: &Path,
    rom_rel_path: &str,
    zip_entry: Option<&str>,
    app_id: &str,
    game_title: &str,
    platform: &str,
    entry_stem: &str,
    profile_root: &Path,
    dir_cache: &mut DirCache,
) -> Option<SaveCandidate> {
    if policy.extensions.is_empty() || !is_safe_rel_path(rom_rel_path) {
        return None;
    }
    if app_id.is_empty() || app_id == "." || app_id == ".." || app_id.contains(['/', '\\', '\0']) {
        return None;
    }
    let clean_entry_stem = entry_stem.trim();
    if clean_entry_stem.is_empty()
        || clean_entry_stem == "."
        || clean_entry_stem == ".."
        || clean_entry_stem.contains(['/', '\\', '\0'])
    {
        return None;
    }

    let rom_rel = Path::new(rom_rel_path);
    let rom_dir_rel = rom_rel.parent().unwrap_or_else(|| Path::new(""));
    let rom_dir = vol_root.join(rom_dir_rel);

    let mut stems: Vec<String> = Vec::new();
    if let Some(outer) = rom_filename_stem(rom_rel_path) {
        stems.push(outer);
    }
    if rom_rel_path.to_ascii_lowercase().ends_with(".zip") {
        if let Some(inner) = zip_entry.and_then(rom_filename_stem) {
            if !stems.iter().any(|s| s.eq_ignore_ascii_case(&inner)) {
                stems.push(inner);
            }
        }
    }
    if stems.is_empty() {
        return None;
    }

    let mut search_dirs: Vec<PathBuf> = Vec::new();
    let mut push_dir = |p: PathBuf| {
        if p.starts_with(vol_root) && !search_dirs.contains(&p) {
            search_dirs.push(p);
        }
    };

    // 1. ROM directory
    push_dir(rom_dir.clone());
    // 2. <rom_dir>/saves
    push_dir(rom_dir.join("saves"));
    // 3. Volume-level per-platform saves/
    let rom_dir_name = rom_dir_rel
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::to_string);
    if let (Some(parent_parent), Some(dir_name)) = (rom_dir_rel.parent(), rom_dir_name.as_deref()) {
        if !dir_name.is_empty() {
            push_dir(vol_root.join(parent_parent).join("saves").join(dir_name));
            push_dir(vol_root.join("saves").join(dir_name));
        }
    }
    let plat_trim = platform.trim();
    if !plat_trim.is_empty()
        && !plat_trim.contains(['/', '\\', '\0'])
        && plat_trim != "."
        && plat_trim != ".."
    {
        push_dir(vol_root.join("saves").join(plat_trim));
    }
    for hint in folder_hints {
        let seg = hint.trim().trim_matches('/');
        if !seg.is_empty() && !seg.contains(['/', '\\']) && seg != "." && seg != ".." {
            push_dir(vol_root.join("saves").join(seg));
        }
    }
    // 4. <vol_root>/saves
    push_dir(vol_root.join("saves"));

    let max_bytes = if policy.max_bytes > 0 {
        policy.max_bytes
    } else {
        crate::platforms::DEFAULT_MAX_SAVE_BYTES
    };

    let mut matched: Option<(PathBuf, String, CachedFileEntry)> = None;
    'outer: for dir in &search_dirs {
        for stem in &stems {
            let stem_lower = stem.to_ascii_lowercase();
            for ext in &policy.extensions {
                let ext_lower = ext.to_ascii_lowercase();
                let want = format!("{stem_lower}{ext_lower}");
                if let Some(entry) = dir_cache.lookup(vol_root, dir, &want) {
                    if entry.size > 0 && entry.size <= max_bytes {
                        matched = Some((dir.clone(), stem_lower, entry));
                        break 'outer;
                    }
                }
            }
        }
    }

    let (found_dir, matched_stem_lower, entry) = matched?;

    let target_ext = if policy.target_ext.starts_with('.') {
        policy.target_ext.as_str()
    } else {
        ".srm"
    };
    let saves_dir = profile_root.join("apps").join(app_id).join("saves");
    if !is_existing_prefix_without_symlinks(profile_root, &saves_dir) {
        return None;
    }
    let target_path = saves_dir.join(format!("{clean_entry_stem}{target_ext}"));

    let mut companion_sources = Vec::new();
    let mut companion_targets = Vec::new();
    for cext in &policy.companion_extensions {
        let cext_lower = cext.to_ascii_lowercase();
        let want = format!("{matched_stem_lower}{cext_lower}");
        if let Some(centry) = dir_cache.lookup(vol_root, &found_dir, &want) {
            if centry.size > 0 && centry.size <= max_bytes {
                companion_sources.push((cext_lower.clone(), centry.path));
                companion_targets.push((
                    cext_lower.clone(),
                    saves_dir.join(format!("{clean_entry_stem}{cext_lower}")),
                ));
            }
        }
    }

    let existing_target_size = fs::symlink_metadata(&target_path)
        .ok()
        .filter(|m| !m.file_type().is_symlink() && m.file_type().is_file())
        .map(|m| m.len());

    let state = if existing_target_size.is_none() {
        SaveImportState::New
    } else {
        let main_same = files_identical_with_source(vol_root, &entry.path, &target_path, max_bytes);
        let companions_same = companion_sources
            .iter()
            .zip(companion_targets.iter())
            .all(|((_, src), (_, dst))| files_identical_with_source(vol_root, src, dst, max_bytes));
        if main_same && companions_same {
            SaveImportState::AlreadySynced
        } else {
            SaveImportState::Conflict
        }
    };

    Some(SaveCandidate {
        app_id: app_id.to_string(),
        game_title: game_title.to_string(),
        platform: platform.to_string(),
        source_vol_root: vol_root.to_path_buf(),
        target_profile_root: profile_root.to_path_buf(),
        source_path: entry.path,
        source_size: entry.size,
        companion_sources,
        target_path,
        companion_targets,
        max_bytes,
        state,
        existing_target_size,
    })
}

/// Checks that every EXISTING component from `root` to `dir` is a real directory
/// (not a symlink or file). Missing trailing components are allowed (for discovery
/// before the app's `saves/` directory has been created).
fn is_existing_prefix_without_symlinks(root: &Path, dir: &Path) -> bool {
    let Ok(rel) = dir.strip_prefix(root) else {
        return false;
    };
    let mut cur = root.to_path_buf();
    if let Ok(meta) = fs::symlink_metadata(&cur) {
        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
            return false;
        }
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(seg) => {
                cur.push(seg);
                match fs::symlink_metadata(&cur) {
                    Ok(meta) => {
                        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                            return false;
                        }
                    }
                    Err(e) if e.kind() == io::ErrorKind::NotFound => return true,
                    Err(_) => return false,
                }
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return false,
        }
    }
    true
}

/// Handle to a verified, symlink-free destination `saves/` directory anchored by a
/// no-follow directory descriptor on Unix (`openat(..., O_DIRECTORY | O_NOFOLLOW)`).
/// Every inspection, lock, staging temp file, backup, atomic publish, and rollback
/// executes relative to this directory descriptor so an external process renaming
/// `saves/` to a symlink mid-import can never redirect writes outside the app sandbox.
struct SafeSaveDir {
    #[cfg(unix)]
    fd: std::os::fd::OwnedFd,
    #[cfg(not(unix))]
    path: PathBuf,
    display_path: PathBuf,
}

#[cfg(unix)]
impl SafeSaveDir {
    fn open_under(root: &Path, dir: &Path) -> Result<Self, String> {
        use std::ffi::CString;
        use std::os::fd::{AsRawFd as _, FromRawFd as _, OwnedFd};
        use std::os::unix::ffi::OsStrExt as _;

        let rel = dir.strip_prefix(root).map_err(|_| {
            format!(
                "destination {} is outside trusted profile root {}",
                dir.display(),
                root.display()
            )
        })?;
        if !root.exists() {
            fs::create_dir_all(root)
                .map_err(|e| format!("cannot create profile root {}: {e}", root.display()))?;
        }
        let root_c = CString::new(root.as_os_str().as_bytes())
            .map_err(|_| format!("invalid profile root {}", root.display()))?;
        let root_raw = unsafe {
            libc::open(
                root_c.as_ptr(),
                libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
            )
        };
        if root_raw < 0 {
            return Err(format!(
                "cannot open profile root {} without following symlinks: {}",
                root.display(),
                io::Error::last_os_error()
            ));
        }
        let mut cur = unsafe { OwnedFd::from_raw_fd(root_raw) };

        for comp in rel.components() {
            match comp {
                Component::Normal(seg) => {
                    let cseg = CString::new(seg.as_bytes())
                        .map_err(|_| format!("invalid path component in {}", dir.display()))?;
                    let mut next_raw = unsafe {
                        libc::openat(
                            cur.as_raw_fd(),
                            cseg.as_ptr(),
                            libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                        )
                    };
                    if next_raw < 0 {
                        let err = io::Error::last_os_error();
                        if err.kind() == io::ErrorKind::NotFound {
                            let mk_rc =
                                unsafe { libc::mkdirat(cur.as_raw_fd(), cseg.as_ptr(), 0o700) };
                            if mk_rc != 0 {
                                let mk_err = io::Error::last_os_error();
                                if mk_err.kind() != io::ErrorKind::AlreadyExists {
                                    return Err(format!(
                                        "cannot create directory under {}: {mk_err}",
                                        dir.display()
                                    ));
                                }
                            }
                            next_raw = unsafe {
                                libc::openat(
                                    cur.as_raw_fd(),
                                    cseg.as_ptr(),
                                    libc::O_RDONLY
                                        | libc::O_DIRECTORY
                                        | libc::O_NOFOLLOW
                                        | libc::O_CLOEXEC,
                                )
                            };
                        }
                    }
                    if next_raw < 0 {
                        return Err(format!(
                            "refusing to traverse symlinked or invalid destination {}: {}",
                            dir.display(),
                            io::Error::last_os_error()
                        ));
                    }
                    cur = unsafe { OwnedFd::from_raw_fd(next_raw) };
                }
                Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err(format!(
                        "invalid destination path component in {}",
                        dir.display()
                    ));
                }
            }
        }
        Ok(Self {
            fd: cur,
            display_path: dir.to_path_buf(),
        })
    }

    fn c_name(name: &str) -> Result<std::ffi::CString, String> {
        if name.is_empty()
            || name.contains('/')
            || name.contains('\0')
            || name == "."
            || name == ".."
        {
            return Err(format!("invalid destination filename {name:?}"));
        }
        std::ffi::CString::new(name).map_err(|_| format!("invalid destination filename {name:?}"))
    }

    fn acquire_lock(&self) -> Result<File, String> {
        use std::os::fd::{AsRawFd as _, FromRawFd as _};
        let cname = Self::c_name(".save-import.lock")?;
        let raw = unsafe {
            libc::openat(
                self.fd.as_raw_fd(),
                cname.as_ptr(),
                libc::O_RDWR | libc::O_CREAT | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o600 as libc::c_uint,
            )
        };
        if raw < 0 {
            return Err(format!(
                "cannot open lock file under {}: {}",
                self.display_path.display(),
                io::Error::last_os_error()
            ));
        }
        let file = unsafe { File::from_raw_fd(raw) };
        let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) };
        if rc != 0 {
            return Err(format!(
                "cannot lock {}: {}",
                self.display_path.display(),
                io::Error::last_os_error()
            ));
        }
        Ok(file)
    }

    fn inspect_regular(&self, name: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, String> {
        use std::os::fd::{AsRawFd as _, FromRawFd as _};
        let cname = Self::c_name(name)?;
        let raw = unsafe {
            libc::openat(
                self.fd.as_raw_fd(),
                cname.as_ptr(),
                libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC,
            )
        };
        if raw < 0 {
            let err = io::Error::last_os_error();
            if err.kind() == io::ErrorKind::NotFound {
                return Ok(None);
            }
            return Err(format!(
                "cannot open destination {}/{name}: {err}",
                self.display_path.display()
            ));
        }
        let file = unsafe { File::from_raw_fd(raw) };
        let full = self.display_path.join(name);
        let bytes = read_file_bounded(file, &full, max_bytes, true)?;
        Ok(Some(bytes))
    }

    fn write_temp(&self, base_name: &str, bytes: &[u8]) -> Result<String, String> {
        use std::os::fd::{AsRawFd as _, FromRawFd as _};
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp_name = format!(".{base_name}.tmp.{}.{seq}", std::process::id());
        let cname = Self::c_name(&tmp_name)?;
        let raw = unsafe {
            libc::openat(
                self.fd.as_raw_fd(),
                cname.as_ptr(),
                libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC,
                0o600 as libc::c_uint,
            )
        };
        if raw < 0 {
            return Err(format!(
                "cannot create temp {}/{tmp_name}: {}",
                self.display_path.display(),
                io::Error::last_os_error()
            ));
        }
        let mut f = unsafe { File::from_raw_fd(raw) };
        let write_res = f.write_all(bytes).and_then(|()| f.sync_all()).map_err(|e| {
            format!(
                "cannot write/fsync temp {}/{tmp_name}: {e}",
                self.display_path.display()
            )
        });
        drop(f);
        if let Err(err) = write_res {
            self.unlink_ignore(&tmp_name);
            return Err(err);
        }
        Ok(tmp_name)
    }

    fn unlink_ignore(&self, name: &str) {
        use std::os::fd::AsRawFd as _;
        if let Ok(cname) = Self::c_name(name) {
            unsafe {
                libc::unlinkat(self.fd.as_raw_fd(), cname.as_ptr(), 0);
            }
        }
    }

    fn rename_replace(&self, from: &str, to: &str) -> Result<(), String> {
        use std::os::fd::AsRawFd as _;
        let cfrom = Self::c_name(from)?;
        let cto = Self::c_name(to)?;
        let rc = unsafe {
            libc::renameat(
                self.fd.as_raw_fd(),
                cfrom.as_ptr(),
                self.fd.as_raw_fd(),
                cto.as_ptr(),
            )
        };
        if rc != 0 {
            let err = io::Error::last_os_error();
            self.unlink_ignore(from);
            return Err(format!(
                "cannot rename {from} to {}/{to}: {err}",
                self.display_path.display()
            ));
        }
        Ok(())
    }

    fn write_atomic_replace(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        let tmp = self.write_temp(name, bytes)?;
        self.rename_replace(&tmp, name)
    }

    fn publish_temp_no_replace(&self, tmp: &str, dest: &str) -> Result<bool, String> {
        use std::os::fd::AsRawFd as _;
        let ctmp = Self::c_name(tmp)?;
        let cdest = Self::c_name(dest)?;
        let rc = unsafe {
            libc::linkat(
                self.fd.as_raw_fd(),
                ctmp.as_ptr(),
                self.fd.as_raw_fd(),
                cdest.as_ptr(),
                0,
            )
        };
        if rc == 0 {
            self.unlink_ignore(tmp);
            return Ok(true);
        }
        let link_err = io::Error::last_os_error();
        if link_err.kind() == io::ErrorKind::AlreadyExists {
            self.unlink_ignore(tmp);
            return Ok(false);
        }
        let fallback = self.renameat_noreplace(&ctmp, &cdest);
        self.unlink_ignore(tmp);
        match fallback {
            Ok(published) => Ok(published),
            Err(rename_err) => Err(format!(
                "cannot atomically publish {}/{dest} (linkat: {link_err}; renameat: {rename_err})",
                self.display_path.display()
            )),
        }
    }

    #[cfg(target_os = "linux")]
    fn renameat_noreplace(
        &self,
        src: &std::ffi::CString,
        dst: &std::ffi::CString,
    ) -> Result<bool, io::Error> {
        use std::os::fd::AsRawFd as _;
        const RENAME_NOREPLACE: libc::c_uint = 1;
        let rc = unsafe {
            libc::syscall(
                libc::SYS_renameat2,
                self.fd.as_raw_fd(),
                src.as_ptr(),
                self.fd.as_raw_fd(),
                dst.as_ptr(),
                RENAME_NOREPLACE,
            )
        };
        if rc == 0 {
            return Ok(true);
        }
        let err = io::Error::last_os_error();
        if err.kind() == io::ErrorKind::AlreadyExists {
            Ok(false)
        } else {
            Err(err)
        }
    }

    #[cfg(target_os = "macos")]
    fn renameat_noreplace(
        &self,
        src: &std::ffi::CString,
        dst: &std::ffi::CString,
    ) -> Result<bool, io::Error> {
        use std::os::fd::AsRawFd as _;
        extern "C" {
            fn renameatx_np(
                fromfd: libc::c_int,
                from: *const libc::c_char,
                tofd: libc::c_int,
                to: *const libc::c_char,
                flags: libc::c_uint,
            ) -> libc::c_int;
        }
        const RENAME_EXCL: libc::c_uint = 0x0000_0004;
        let rc = unsafe {
            renameatx_np(
                self.fd.as_raw_fd(),
                src.as_ptr(),
                self.fd.as_raw_fd(),
                dst.as_ptr(),
                RENAME_EXCL,
            )
        };
        if rc == 0 {
            return Ok(true);
        }
        let err = io::Error::last_os_error();
        if err.kind() == io::ErrorKind::AlreadyExists {
            Ok(false)
        } else {
            Err(err)
        }
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    fn renameat_noreplace(
        &self,
        src: &std::ffi::CString,
        dst: &std::ffi::CString,
    ) -> Result<bool, io::Error> {
        use std::os::fd::AsRawFd as _;
        let mut st: libc::stat = unsafe { std::mem::zeroed() };
        if unsafe {
            libc::fstatat(
                self.fd.as_raw_fd(),
                dst.as_ptr(),
                &mut st,
                libc::AT_SYMLINK_NOFOLLOW,
            )
        } == 0
        {
            return Ok(false);
        }
        let rc = unsafe {
            libc::renameat(
                self.fd.as_raw_fd(),
                src.as_ptr(),
                self.fd.as_raw_fd(),
                dst.as_ptr(),
            )
        };
        if rc == 0 {
            Ok(true)
        } else {
            Err(io::Error::last_os_error())
        }
    }

    fn backup_existing(
        &self,
        name: &str,
        max_bytes: u64,
        now_unix_secs: u64,
    ) -> Result<bool, String> {
        let Some(old_bytes) = self.inspect_regular(name, max_bytes)? else {
            return Ok(false);
        };
        let mut suffix = 0u32;
        loop {
            let bak = if suffix == 0 {
                format!("{name}.bak.{now_unix_secs}")
            } else {
                format!("{name}.bak.{now_unix_secs}.{suffix}")
            };
            let tmp = self.write_temp(&bak, &old_bytes)?;
            if self.publish_temp_no_replace(&tmp, &bak)? {
                return Ok(true);
            }
            suffix = suffix.saturating_add(1);
        }
    }
}

#[cfg(not(unix))]
impl SafeSaveDir {
    fn open_under(root: &Path, dir: &Path) -> Result<Self, String> {
        if !dir.starts_with(root) {
            return Err(format!(
                "destination {} is outside trusted profile root {}",
                dir.display(),
                root.display()
            ));
        }
        fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
        Ok(Self {
            path: dir.to_path_buf(),
            display_path: dir.to_path_buf(),
        })
    }

    fn acquire_lock(&self) -> Result<(), String> {
        Ok(())
    }

    fn inspect_regular(&self, name: &str, max_bytes: u64) -> Result<Option<Vec<u8>>, String> {
        let p = self.path.join(name);
        match fs::symlink_metadata(&p) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("cannot stat {}: {e}", p.display())),
            Ok(meta) => {
                if meta.file_type().is_symlink() || !meta.file_type().is_file() {
                    return Err(format!("refusing non-regular destination {}", p.display()));
                }
                Ok(Some(read_regular_nofollow(&p, max_bytes)?))
            }
        }
    }

    fn write_temp(&self, base_name: &str, bytes: &[u8]) -> Result<String, String> {
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp_name = format!(".{base_name}.tmp.{}.{seq}", std::process::id());
        let tmp = self.path.join(&tmp_name);
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| format!("cannot create temp {}: {e}", tmp.display()))?;
        if let Err(e) = f.write_all(bytes).and_then(|()| f.sync_all()) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("cannot write temp {}: {e}", tmp.display()));
        }
        Ok(tmp_name)
    }

    fn unlink_ignore(&self, name: &str) {
        let _ = fs::remove_file(self.path.join(name));
    }

    fn rename_replace(&self, from: &str, to: &str) -> Result<(), String> {
        fs::rename(self.path.join(from), self.path.join(to))
            .map_err(|e| format!("cannot rename {from} to {to}: {e}"))
    }

    fn write_atomic_replace(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        let tmp = self.write_temp(name, bytes)?;
        self.rename_replace(&tmp, name)
    }

    fn publish_temp_no_replace(&self, tmp: &str, dest: &str) -> Result<bool, String> {
        let dst = self.path.join(dest);
        if dst.exists() {
            self.unlink_ignore(tmp);
            return Ok(false);
        }
        self.rename_replace(tmp, dest)?;
        Ok(true)
    }

    fn backup_existing(
        &self,
        name: &str,
        max_bytes: u64,
        now_unix_secs: u64,
    ) -> Result<bool, String> {
        let Some(old_bytes) = self.inspect_regular(name, max_bytes)? else {
            return Ok(false);
        };
        let mut suffix = 0u32;
        loop {
            let bak = if suffix == 0 {
                format!("{name}.bak.{now_unix_secs}")
            } else {
                format!("{name}.bak.{now_unix_secs}.{suffix}")
            };
            let tmp = self.write_temp(&bak, &old_bytes)?;
            if self.publish_temp_no_replace(&tmp, &bak)? {
                return Ok(true);
            }
            suffix = suffix.saturating_add(1);
        }
    }
}

fn write_temp_file(dest: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let parent = dest
        .parent()
        .ok_or_else(|| format!("destination has no parent directory: {}", dest.display()))?;
    fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;

    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let fname = dest.file_name().and_then(|n| n.to_str()).unwrap_or("save");
    let tmp = parent.join(format!(".{fname}.tmp.{}.{seq}", std::process::id()));

    let res = (|| -> Result<(), String> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| format!("cannot create temp {}: {e}", tmp.display()))?;
        f.write_all(bytes)
            .map_err(|e| format!("cannot write temp {}: {e}", tmp.display()))?;
        f.sync_all()
            .map_err(|e| format!("cannot fsync temp {}: {e}", tmp.display()))?;
        Ok(())
    })();
    if let Err(err) = res {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    Ok(tmp)
}

/// Atomically publishes `bytes` to `dest` ONLY if `dest` does not exist.
/// Returns `Ok(true)` if published, `Ok(false)` if `dest` already existed concurrently.
///
/// Always writes and fsyncs a sibling temporary file first, then publishes it with
/// no-replace semantics (`hard_link`, falling back to `renameat2(RENAME_NOREPLACE)`
/// on Linux or `renamex_np(RENAME_EXCL)` on macOS for filesystems without hard links
/// such as FAT) so a failed write can never leave a partial file at `dest`.
fn publish_temp_no_replace(tmp: &Path, dest: &Path) -> Result<bool, String> {
    match fs::hard_link(tmp, dest) {
        Ok(()) => {
            let _ = fs::remove_file(tmp);
            Ok(true)
        }
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
            let _ = fs::remove_file(tmp);
            Ok(false)
        }
        Err(link_err) => {
            let fallback = rename_noreplace(tmp, dest);
            let _ = fs::remove_file(tmp);
            match fallback {
                Ok(published) => Ok(published),
                Err(rename_err) => Err(format!(
                    "cannot atomically publish {} (link: {link_err}; rename: {rename_err})",
                    dest.display()
                )),
            }
        }
    }
}

fn write_atomic_no_replace(dest: &Path, bytes: &[u8]) -> Result<bool, String> {
    let tmp = write_temp_file(dest, bytes)?;
    publish_temp_no_replace(&tmp, dest)
}

#[cfg(target_os = "linux")]
fn rename_noreplace(tmp: &Path, dest: &Path) -> Result<bool, io::Error> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt as _;
    const RENAME_NOREPLACE: libc::c_uint = 1;
    let src = CString::new(tmp.as_os_str().as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "invalid tmp path"))?;
    let dst = CString::new(dest.as_os_str().as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "invalid dest path"))?;
    let rc = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            src.as_ptr(),
            libc::AT_FDCWD,
            dst.as_ptr(),
            RENAME_NOREPLACE,
        )
    };
    if rc == 0 {
        return Ok(true);
    }
    let err = io::Error::last_os_error();
    if err.kind() == io::ErrorKind::AlreadyExists {
        Ok(false)
    } else {
        Err(err)
    }
}

#[cfg(target_os = "macos")]
fn rename_noreplace(tmp: &Path, dest: &Path) -> Result<bool, io::Error> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt as _;
    extern "C" {
        fn renamex_np(
            from: *const libc::c_char,
            to: *const libc::c_char,
            flags: libc::c_uint,
        ) -> libc::c_int;
    }
    const RENAME_EXCL: libc::c_uint = 0x0000_0004;
    let src = CString::new(tmp.as_os_str().as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "invalid tmp path"))?;
    let dst = CString::new(dest.as_os_str().as_bytes())
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "invalid dest path"))?;
    let rc = unsafe { renamex_np(src.as_ptr(), dst.as_ptr(), RENAME_EXCL) };
    if rc == 0 {
        return Ok(true);
    }
    let err = io::Error::last_os_error();
    if err.kind() == io::ErrorKind::AlreadyExists {
        Ok(false)
    } else {
        Err(err)
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
fn rename_noreplace(tmp: &Path, dest: &Path) -> Result<bool, io::Error> {
    if dest.exists() {
        return Ok(false);
    }
    fs::rename(tmp, dest)?;
    Ok(true)
}

struct StagedPublish {
    name: String,
    tmp: String,
    state: SaveImportState,
    previous_bytes: Option<Vec<u8>>,
    incoming: Vec<u8>,
}

struct PublishedUndo {
    name: String,
    previous_bytes: Option<Vec<u8>>,
}

fn rollback_published(dir: &SafeSaveDir, published: &[PublishedUndo]) {
    for item in published.iter().rev() {
        match &item.previous_bytes {
            Some(old) => {
                let _ = dir.write_atomic_replace(&item.name, old);
            }
            None => {
                dir.unlink_ignore(&item.name);
            }
        }
    }
}

/// Imports one discovered [`SaveCandidate`] atomically according to `mode`.
///
/// NOTE: On Gizlet OS, the caller should also check `DATA_RESERVE` before calling
/// and run `ownership::own_folder(&app_save_dir, uid)` afterwards for non-root UIDs.
pub fn import_save_candidate(
    candidate: &SaveCandidate,
    mode: SaveImportMode,
    now_unix_secs: u64,
) -> Result<SaveImportAction, String> {
    let saves_dir = candidate.target_path.parent().ok_or_else(|| {
        format!(
            "target path has no parent: {}",
            candidate.target_path.display()
        )
    })?;
    let dir = SafeSaveDir::open_under(&candidate.target_profile_root, saves_dir)?;
    let _lock = dir.acquire_lock()?;

    let extract_fname = |p: &Path| -> Result<String, String> {
        p.file_name()
            .and_then(|n| n.to_str())
            .map(str::to_string)
            .ok_or_else(|| format!("invalid destination filename {}", p.display()))
    };

    let bytes = read_contained_nofollow(
        &candidate.source_vol_root,
        &candidate.source_path,
        candidate.max_bytes,
    )?;
    let mut all_targets: Vec<(String, Vec<u8>)> =
        Vec::with_capacity(1 + candidate.companion_sources.len());
    all_targets.push((extract_fname(&candidate.target_path)?, bytes));
    for ((_, src), (_, dst)) in candidate
        .companion_sources
        .iter()
        .zip(candidate.companion_targets.iter())
    {
        if dst.parent() != Some(saves_dir) {
            return Err(format!(
                "companion target {} escapes saves directory {}",
                dst.display(),
                saves_dir.display()
            ));
        }
        let cbytes = read_contained_nofollow(&candidate.source_vol_root, src, candidate.max_bytes)?;
        all_targets.push((extract_fname(dst)?, cbytes));
    }

    struct InspectedTarget {
        name: String,
        incoming: Vec<u8>,
        state: SaveImportState,
        previous_bytes: Option<Vec<u8>>,
    }

    // Phase 1: Inspect main save AND all companion files relative to `dir`'s dirfd
    // under the lock before writing anything so `NewOnly` never partially imports.
    let mut inspected: Vec<InspectedTarget> = Vec::with_capacity(all_targets.len());
    for (name, incoming) in all_targets {
        let (st, prev) = match dir.inspect_regular(&name, candidate.max_bytes)? {
            None => (SaveImportState::New, None),
            Some(existing) if existing == incoming => {
                (SaveImportState::AlreadySynced, Some(existing))
            }
            Some(existing) => (SaveImportState::Conflict, Some(existing)),
        };
        inspected.push(InspectedTarget {
            name,
            incoming,
            state: st,
            previous_bytes: prev,
        });
    }

    let any_conflict = inspected
        .iter()
        .any(|t| t.state == SaveImportState::Conflict);
    let all_synced = inspected
        .iter()
        .all(|t| t.state == SaveImportState::AlreadySynced);

    if all_synced {
        return Ok(SaveImportAction::SkippedAlreadySynced);
    }
    if any_conflict && mode == SaveImportMode::NewOnly {
        return Ok(SaveImportAction::SkippedConflict);
    }

    // Phase 2: Stage ALL payloads into fsynced sibling temp files and write ALL
    // conflict backups inside `dir`'s dirfd BEFORE modifying any live destination file.
    let mut staged: Vec<StagedPublish> = Vec::with_capacity(inspected.len());
    let mut backed_up = false;
    let stage_res: Result<(), String> = (|| {
        for item in inspected {
            if item.state == SaveImportState::AlreadySynced {
                continue;
            }
            if item.state == SaveImportState::Conflict {
                backed_up |= dir.backup_existing(&item.name, candidate.max_bytes, now_unix_secs)?;
            }
            let tmp = dir.write_temp(&item.name, &item.incoming)?;
            staged.push(StagedPublish {
                name: item.name,
                tmp,
                state: item.state,
                previous_bytes: item.previous_bytes,
                incoming: item.incoming,
            });
        }
        Ok(())
    })();
    if let Err(err) = stage_res {
        for item in &staged {
            dir.unlink_ignore(&item.tmp);
        }
        return Err(err);
    }

    publish_staged_in_dir(
        &dir,
        &staged,
        mode,
        candidate.max_bytes,
        now_unix_secs,
        backed_up,
    )
}

fn publish_staged_in_dir(
    dir: &SafeSaveDir,
    staged: &[StagedPublish],
    mode: SaveImportMode,
    max_bytes: u64,
    now_unix_secs: u64,
    mut backed_up: bool,
) -> Result<SaveImportAction, String> {
    // Phase 3: Publish all staged files inside `dir`'s dirfd; every error or
    // concurrent `NewOnly` conflict is caught inside the closure so cleanup and
    // rollback of earlier writes are guaranteed to execute.
    let mut published: Vec<PublishedUndo> = Vec::with_capacity(staged.len());
    let mut wrote_any = false;
    let mut idx = 0usize;
    while idx < staged.len() {
        let item = &staged[idx];
        let pub_res: Result<bool, String> = (|| -> Result<bool, String> {
            match item.state {
                SaveImportState::AlreadySynced => Ok(true),
                SaveImportState::New => {
                    if dir.publish_temp_no_replace(&item.tmp, &item.name)? {
                        published.push(PublishedUndo {
                            name: item.name.clone(),
                            previous_bytes: None,
                        });
                        wrote_any = true;
                        Ok(true)
                    } else {
                        let existing =
                            dir.inspect_regular(&item.name, max_bytes)?.ok_or_else(|| {
                                format!(
                                    "destination {} disappeared during conflict check",
                                    item.name
                                )
                            })?;
                        if existing == item.incoming {
                            Ok(true)
                        } else if mode == SaveImportMode::NewOnly {
                            Ok(false)
                        } else {
                            backed_up |=
                                dir.backup_existing(&item.name, max_bytes, now_unix_secs)?;
                            dir.write_atomic_replace(&item.name, &item.incoming)?;
                            published.push(PublishedUndo {
                                name: item.name.clone(),
                                previous_bytes: Some(existing),
                            });
                            wrote_any = true;
                            Ok(true)
                        }
                    }
                }
                SaveImportState::Conflict => {
                    dir.rename_replace(&item.tmp, &item.name)?;
                    published.push(PublishedUndo {
                        name: item.name.clone(),
                        previous_bytes: item.previous_bytes.clone(),
                    });
                    wrote_any = true;
                    Ok(true)
                }
            }
        })();
        match pub_res {
            Ok(true) => {
                idx += 1;
            }
            Ok(false) => {
                for rem in &staged[idx + 1..] {
                    dir.unlink_ignore(&rem.tmp);
                }
                rollback_published(dir, &published);
                return Ok(SaveImportAction::SkippedConflict);
            }
            Err(err) => {
                for rem in &staged[idx + 1..] {
                    dir.unlink_ignore(&rem.tmp);
                }
                rollback_published(dir, &published);
                return Err(err);
            }
        }
    }

    if !wrote_any {
        return Ok(SaveImportAction::SkippedAlreadySynced);
    }
    Ok(if backed_up {
        SaveImportAction::ImportedWithBackup
    } else {
        SaveImportAction::ImportedNew
    })
}

/// Imports a slice of discovered candidates and aggregates counts & touched app IDs.
pub fn import_save_candidates(
    candidates: &[SaveCandidate],
    mode: SaveImportMode,
    now_unix_secs: u64,
) -> SaveImportSummary {
    let mut summary = SaveImportSummary::default();
    for c in candidates {
        match import_save_candidate(c, mode, now_unix_secs) {
            Ok(SaveImportAction::ImportedNew) => {
                summary.imported_new += 1;
                if !summary.touched_app_ids.contains(&c.app_id) {
                    summary.touched_app_ids.push(c.app_id.clone());
                }
            }
            Ok(SaveImportAction::ImportedWithBackup) => {
                summary.imported_with_backup += 1;
                if !summary.touched_app_ids.contains(&c.app_id) {
                    summary.touched_app_ids.push(c.app_id.clone());
                }
            }
            Ok(SaveImportAction::SkippedAlreadySynced) => {
                summary.skipped_synced += 1;
            }
            Ok(SaveImportAction::SkippedConflict) => {
                summary.skipped_conflict += 1;
            }
            Err(err) => {
                summary.failed.push((c.game_title.clone(), err));
            }
        }
    }
    summary
}

/// Migrates battery saves (`.srm` / `.rtc`) from a previously played generic shell's
/// `saves/` directory into a newly attached Store shell's `saves/` directory.
/// When both `src_entry_stem` and `dst_entry_stem` are provided (e.g. `"game"` ->
/// `"castlevania-aria-of-sorrow"`), files whose stem matches `src_entry_stem`
/// (case-insensitively) are renamed to `<dst_entry_stem>.<ext>` so the destination
/// runtime loads the migrated progress immediately.
/// Existing files at the destination are never clobbered: identical files are skipped,
/// differing files are preserved and the migrated file is saved under `.migrated.<ts>`.
pub fn migrate_profile_saves(
    src_saves_dir: &Path,
    dst_saves_dir: &Path,
    src_entry_stem: Option<&str>,
    dst_entry_stem: Option<&str>,
    now_unix_secs: u64,
) -> Result<usize, String> {
    if !src_saves_dir.is_dir() {
        return Ok(0);
    }
    if let Ok(meta) = fs::symlink_metadata(src_saves_dir) {
        if meta.file_type().is_symlink() {
            return Err(format!(
                "refusing to read symlinked saves directory {}",
                src_saves_dir.display()
            ));
        }
    }
    if let Ok(meta) = fs::symlink_metadata(dst_saves_dir) {
        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
            return Err(format!(
                "refusing to write symlinked saves directory {}",
                dst_saves_dir.display()
            ));
        }
    }
    if let Some(parent) = dst_saves_dir.parent() {
        if let Ok(meta) = fs::symlink_metadata(parent) {
            if meta.file_type().is_symlink() {
                return Err(format!(
                    "refusing to traverse symlinked parent directory {}",
                    parent.display()
                ));
            }
        }
    }
    fn clean_stem(s: Option<&str>) -> Option<&str> {
        s.map(str::trim).filter(|st| {
            !st.is_empty() && !st.contains('/') && !st.contains('\\') && *st != "." && *st != ".."
        })
    }
    let src_stem_opt = clean_stem(src_entry_stem);
    let dst_stem_opt = clean_stem(dst_entry_stem);
    if src_saves_dir == dst_saves_dir
        && src_stem_opt.map(str::to_ascii_lowercase) == dst_stem_opt.map(str::to_ascii_lowercase)
    {
        return Ok(0);
    }
    let _lock = SaveDirLock::acquire(dst_saves_dir)?;
    let max_bytes = crate::platforms::DEFAULT_MAX_SAVE_BYTES;
    let mut migrated = 0usize;
    let entries = fs::read_dir(src_saves_dir)
        .map_err(|e| format!("cannot read {}: {e}", src_saves_dir.display()))?;
    for entry in entries.flatten() {
        let src = entry.path();
        let Ok(meta) = fs::symlink_metadata(&src) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
            continue;
        }
        let Some(fname) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        let Some((stem, ext)) = fname.rsplit_once('.') else {
            continue;
        };
        let ext_low = ext.to_ascii_lowercase();
        if ext_low != "srm" && ext_low != "rtc" {
            continue;
        }
        let dst_fname = match (src_stem_opt, dst_stem_opt) {
            (Some(s_stem), Some(d_stem)) if stem.eq_ignore_ascii_case(s_stem) => {
                format!("{d_stem}.{ext_low}")
            }
            _ => fname.clone(),
        };
        if src_saves_dir == dst_saves_dir && dst_fname == fname {
            continue;
        }
        let bytes = read_regular_nofollow(&src, max_bytes)?;
        let dst = dst_saves_dir.join(&dst_fname);
        if write_atomic_no_replace(&dst, &bytes)? {
            migrated += 1;
            continue;
        }
        let existing = read_regular_nofollow(&dst, max_bytes)?;
        if existing == bytes {
            continue;
        }
        let mut suffix = 0u32;
        loop {
            let bak = if suffix == 0 {
                dst_saves_dir.join(format!("{dst_fname}.migrated.{now_unix_secs}"))
            } else {
                dst_saves_dir.join(format!("{dst_fname}.migrated.{now_unix_secs}.{suffix}"))
            };
            if write_atomic_no_replace(&bak, &bytes)? {
                migrated += 1;
                break;
            }
            suffix = suffix.saturating_add(1);
        }
    }
    Ok(migrated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platforms::PlatformRegistry;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "gizlet-rom-saves-{tag}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn discovers_same_dir_and_volume_saves_with_rtc_and_handles_conflicts_and_idempotency() {
        let root = temp_dir("flow");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        fs::create_dir_all(vol.join("roms/gba")).unwrap();
        fs::write(vol.join("roms/gba/圣灰.gba"), b"ROM").unwrap();
        fs::write(vol.join("roms/gba/圣灰.sav"), b"OLD_ASH_SAVE_V1").unwrap();
        fs::write(vol.join("roms/gba/圣灰.rtc"), b"RTC1").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let policy = reg.save_import_policy("gba").unwrap();
        let hints = reg.folder_hints("gba");
        let mut cache = DirCache::default();

        let cand = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/圣灰.gba",
            None,
            "io.gizlet.rom.gba.a81c4f9201be",
            "圣灰",
            "gba",
            "game",
            &profile,
            &mut cache,
        )
        .expect("should discover .sav + .rtc");
        assert_eq!(cand.state, SaveImportState::New);
        assert_eq!(cand.companion_sources.len(), 1);
        assert!(cand
            .target_path
            .ends_with("apps/io.gizlet.rom.gba.a81c4f9201be/saves/game.srm"));

        // First import -> ImportedNew
        let act = import_save_candidate(&cand, SaveImportMode::NewOnly, 1_700_000_001).unwrap();
        assert_eq!(act, SaveImportAction::ImportedNew);
        assert_eq!(fs::read(&cand.target_path).unwrap(), b"OLD_ASH_SAVE_V1");
        assert_eq!(fs::read(&cand.companion_targets[0].1).unwrap(), b"RTC1");

        // Re-discover -> AlreadySynced (idempotent, zero .bak)
        let mut cache2 = DirCache::default();
        let cand2 = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/圣灰.gba",
            None,
            "io.gizlet.rom.gba.a81c4f9201be",
            "圣灰",
            "gba",
            "game",
            &profile,
            &mut cache2,
        )
        .unwrap();
        assert_eq!(cand2.state, SaveImportState::AlreadySynced);

        // User edits save on card -> Conflict; NewOnly skips, AllWithBackup creates .bak
        fs::write(vol.join("roms/gba/圣灰.sav"), b"UPDATED_ASH_SAVE_V2").unwrap();
        let mut cache3 = DirCache::default();
        let cand3 = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/圣灰.gba",
            None,
            "io.gizlet.rom.gba.a81c4f9201be",
            "圣灰",
            "gba",
            "game",
            &profile,
            &mut cache3,
        )
        .unwrap();
        assert_eq!(cand3.state, SaveImportState::Conflict);
        assert_eq!(
            import_save_candidate(&cand3, SaveImportMode::NewOnly, 1_700_000_002).unwrap(),
            SaveImportAction::SkippedConflict
        );
        assert_eq!(
            import_save_candidate(&cand3, SaveImportMode::AllWithBackup, 1_700_000_003).unwrap(),
            SaveImportAction::ImportedWithBackup
        );
        assert_eq!(
            fs::read(&cand3.target_path).unwrap(),
            b"UPDATED_ASH_SAVE_V2"
        );
        let bak_path = cand3
            .target_path
            .parent()
            .unwrap()
            .join("game.srm.bak.1700000003");
        assert_eq!(fs::read(&bak_path).unwrap(), b"OLD_ASH_SAVE_V1");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn concurrent_creation_before_new_only_import_is_never_overwritten() {
        let root = temp_dir("race");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        fs::create_dir_all(vol.join("roms/gba")).unwrap();
        fs::write(vol.join("roms/gba/fire.gba"), b"ROM").unwrap();
        fs::write(vol.join("roms/gba/fire.sav"), b"IMPORTED_SAVE").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let mut cache = DirCache::default();
        let cand = discover_save_for_rom(
            reg.save_import_policy("gba").unwrap(),
            reg.folder_hints("gba"),
            &vol,
            "roms/gba/fire.gba",
            None,
            "io.gizlet.gba.fire",
            "Fire",
            "gba",
            "game",
            &profile,
            &mut cache,
        )
        .unwrap();
        assert_eq!(cand.state, SaveImportState::New);

        // Simulate emulator concurrently creating target save before import runs.
        fs::create_dir_all(cand.target_path.parent().unwrap()).unwrap();
        fs::write(&cand.target_path, b"CONCURRENT_EMULATOR_SAVE").unwrap();

        let act = import_save_candidate(&cand, SaveImportMode::NewOnly, 1_700_000_010).unwrap();
        assert_eq!(act, SaveImportAction::SkippedConflict);
        assert_eq!(
            fs::read(&cand.target_path).unwrap(),
            b"CONCURRENT_EMULATOR_SAVE"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn new_only_skips_whole_candidate_when_companion_rtc_conflicts() {
        let root = temp_dir("rtc_conflict");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        fs::create_dir_all(vol.join("roms/gba")).unwrap();
        fs::write(vol.join("roms/gba/emerald.gba"), b"ROM").unwrap();
        fs::write(vol.join("roms/gba/emerald.sav"), b"MAIN_SAVE").unwrap();
        fs::write(vol.join("roms/gba/emerald.rtc"), b"NEW_RTC").unwrap();

        let saves_dir = profile.join("apps/io.gizlet.gba.emerald/saves");
        fs::create_dir_all(&saves_dir).unwrap();
        // Case 1: main save already matches, but `.rtc` differs -> must return SkippedConflict!
        fs::write(saves_dir.join("game.srm"), b"MAIN_SAVE").unwrap();
        fs::write(saves_dir.join("game.rtc"), b"EXISTING_RTC").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let mut cache = DirCache::default();
        let cand = discover_save_for_rom(
            reg.save_import_policy("gba").unwrap(),
            reg.folder_hints("gba"),
            &vol,
            "roms/gba/emerald.gba",
            None,
            "io.gizlet.gba.emerald",
            "Emerald",
            "gba",
            "game",
            &profile,
            &mut cache,
        )
        .unwrap();
        assert_eq!(cand.state, SaveImportState::Conflict);
        assert_eq!(
            import_save_candidate(&cand, SaveImportMode::NewOnly, 1_700_000_020).unwrap(),
            SaveImportAction::SkippedConflict
        );
        assert_eq!(
            fs::read(saves_dir.join("game.rtc")).unwrap(),
            b"EXISTING_RTC"
        );

        // Case 2: main save absent, but `.rtc` exists with different bytes -> must NOT partially write main save!
        fs::remove_file(saves_dir.join("game.srm")).unwrap();
        assert_eq!(
            import_save_candidate(&cand, SaveImportMode::NewOnly, 1_700_000_021).unwrap(),
            SaveImportAction::SkippedConflict
        );
        assert!(!saves_dir.join("game.srm").exists());
        assert_eq!(
            fs::read(saves_dir.join("game.rtc")).unwrap(),
            b"EXISTING_RTC"
        );

        // Case 3: AllWithBackup backs up `.rtc` and writes both cleanly.
        assert_eq!(
            import_save_candidate(&cand, SaveImportMode::AllWithBackup, 1_700_000_022).unwrap(),
            SaveImportAction::ImportedWithBackup
        );
        assert_eq!(fs::read(saves_dir.join("game.srm")).unwrap(), b"MAIN_SAVE");
        assert_eq!(fs::read(saves_dir.join("game.rtc")).unwrap(), b"NEW_RTC");
        assert_eq!(
            fs::read(saves_dir.join("game.rtc.bak.1700000022")).unwrap(),
            b"EXISTING_RTC"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_dsv_n64_sav_symlink_files_and_symlinked_parent_directories() {
        let root = temp_dir("policy");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        let outside = root.join("outside");
        fs::create_dir_all(vol.join("roms/nds")).unwrap();
        fs::create_dir_all(vol.join("roms/n64")).unwrap();
        fs::create_dir_all(vol.join("saves")).unwrap();
        fs::create_dir_all(&outside).unwrap();

        fs::write(vol.join("roms/nds/dq9.nds"), b"NDS").unwrap();
        fs::write(vol.join("roms/nds/dq9.dsv"), b"DRASTIC").unwrap();
        fs::write(vol.join("roms/n64/mario64.z64"), b"N64").unwrap();
        fs::write(vol.join("roms/n64/mario64.sav"), b"RAW_EEPROM").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let mut cache = DirCache::default();
        assert!(discover_save_for_rom(
            reg.save_import_policy("nds").unwrap(),
            reg.folder_hints("nds"),
            &vol,
            "roms/nds/dq9.nds",
            None,
            "io.gizlet.nds.dq9",
            "DQ9",
            "nds",
            "game",
            &profile,
            &mut cache,
        )
        .is_none());
        assert!(discover_save_for_rom(
            reg.save_import_policy("n64").unwrap(),
            reg.folder_hints("n64"),
            &vol,
            "roms/n64/mario64.z64",
            None,
            "io.gizlet.n64.mario",
            "Mario 64",
            "n64",
            "game",
            &profile,
            &mut cache,
        )
        .is_none());

        // Symlinked parent directory (<vol>/saves/gba -> outside) must be rejected in BOTH discovery and read.
        #[cfg(unix)]
        {
            fs::write(outside.join("leak.sav"), b"OUTSIDE_SECRET").unwrap();
            std::os::unix::fs::symlink(&outside, vol.join("saves/gba")).unwrap();
            let mut cache2 = DirCache::default();
            assert!(discover_save_for_rom(
                reg.save_import_policy("gba").unwrap(),
                reg.folder_hints("gba"),
                &vol,
                "roms/gba/leak.gba",
                None,
                "io.gizlet.gba.leak",
                "Leak",
                "gba",
                "game",
                &profile,
                &mut cache2,
            )
            .is_none());
            // Direct read through the symlinked parent must also fail!
            assert!(read_contained_nofollow(&vol, &vol.join("saves/gba/leak.sav"), 1024).is_err());
        }

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn migrate_profile_saves_renames_main_and_companion_between_entry_stems() {
        let root = temp_dir("migrate-stem");
        let src = root.join("src/saves");
        let dst = root.join("dst/saves");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("game.srm"), b"GENERIC_SRM_DATA").unwrap();
        fs::write(src.join("game.rtc"), b"GENERIC_RTC_DATA").unwrap();

        let count = migrate_profile_saves(
            &src,
            &dst,
            Some("game"),
            Some("castlevania-aria-of-sorrow"),
            1_700_000_050,
        )
        .unwrap();
        assert_eq!(count, 2);
        assert_eq!(
            fs::read(dst.join("castlevania-aria-of-sorrow.srm")).unwrap(),
            b"GENERIC_SRM_DATA"
        );
        assert_eq!(
            fs::read(dst.join("castlevania-aria-of-sorrow.rtc")).unwrap(),
            b"GENERIC_RTC_DATA"
        );
        assert!(!dst.join("game.srm").exists());

        // Re-running with identical bytes is a no-op; differing bytes go to `.migrated.<ts>`.
        let count_dup = migrate_profile_saves(
            &src,
            &dst,
            Some("game"),
            Some("castlevania-aria-of-sorrow"),
            1_700_000_051,
        )
        .unwrap();
        assert_eq!(count_dup, 0);

        fs::write(src.join("game.srm"), b"UPDATED_GENERIC_SRM").unwrap();
        let count_diff = migrate_profile_saves(
            &src,
            &dst,
            Some("game"),
            Some("castlevania-aria-of-sorrow"),
            1_700_000_052,
        )
        .unwrap();
        assert_eq!(count_diff, 1);
        assert_eq!(
            fs::read(dst.join("castlevania-aria-of-sorrow.srm")).unwrap(),
            b"GENERIC_SRM_DATA"
        );
        assert_eq!(
            fs::read(dst.join("castlevania-aria-of-sorrow.srm.migrated.1700000052")).unwrap(),
            b"UPDATED_GENERIC_SRM"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_symlinked_destination_saves_directory_and_rolls_back_on_companion_failure() {
        let root = temp_dir("dst-safety");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        let victim = root.join("victim-app/saves");
        fs::create_dir_all(vol.join("roms/gba")).unwrap();
        fs::create_dir_all(&victim).unwrap();
        fs::write(vol.join("roms/gba/game.gba"), b"ROM").unwrap();
        fs::write(vol.join("roms/gba/game.sav"), b"INCOMING_SAVE").unwrap();
        fs::write(vol.join("roms/gba/game.rtc"), b"INCOMING_RTC").unwrap();
        fs::write(victim.join("game.srm"), b"VICTIM_PROGRESS").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let policy = reg.save_import_policy("gba").unwrap();
        let hints = reg.folder_hints("gba");

        #[cfg(unix)]
        {
            fs::create_dir_all(profile.join("apps/io.gizlet.gba.evil")).unwrap();
            std::os::unix::fs::symlink(&victim, profile.join("apps/io.gizlet.gba.evil/saves"))
                .unwrap();

            // Discovery must ignore symlinked destination `saves/`.
            let mut cache = DirCache::default();
            assert!(discover_save_for_rom(
                policy,
                hints,
                &vol,
                "roms/gba/game.gba",
                None,
                "io.gizlet.gba.evil",
                "Evil",
                "gba",
                "game",
                &profile,
                &mut cache,
            )
            .is_none());

            // Direct import against a symlinked destination `saves/` must also fail cleanly.
            let forged = SaveCandidate {
                app_id: "io.gizlet.gba.evil".into(),
                game_title: "Evil".into(),
                platform: "gba".into(),
                source_vol_root: vol.clone(),
                target_profile_root: profile.clone(),
                source_path: vol.join("roms/gba/game.sav"),
                source_size: 13,
                companion_sources: vec![],
                target_path: profile.join("apps/io.gizlet.gba.evil/saves/game.srm"),
                companion_targets: vec![],
                max_bytes: 1024,
                state: SaveImportState::Conflict,
                existing_target_size: Some(15),
            };
            assert!(
                import_save_candidate(&forged, SaveImportMode::AllWithBackup, 1_700_000_060)
                    .is_err()
            );
            assert_eq!(
                fs::read(victim.join("game.srm")).unwrap(),
                b"VICTIM_PROGRESS"
            );
        }

        // Companion failure after staging/publishing: if companion target is a non-regular dir
        // (or escapes saves_dir), the main save must NOT be left published on disk.
        let mut cache2 = DirCache::default();
        let cand = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/game.gba",
            None,
            "io.gizlet.gba.good",
            "Good",
            "gba",
            "game",
            &profile,
            &mut cache2,
        )
        .unwrap();
        let saves_dir = profile.join("apps/io.gizlet.gba.good/saves");
        fs::create_dir_all(saves_dir.join("game.rtc")).unwrap(); // non-regular dir blocks companion
        assert!(
            import_save_candidate(&cand, SaveImportMode::AllWithBackup, 1_700_000_061).is_err()
        );
        assert!(!saves_dir.join("game.srm").exists());

        // Phase-3 failure AFTER the main save has ALREADY been published (simulating a
        // concurrently created symlinked `.rtc` causing `inspect_regular` to fail):
        // `publish_staged_in_dir` must roll back `game.srm` cleanly!
        let r_root = root.join("phase3-rollback");
        let r_saves = r_root.join("apps/io.gizlet.gba.p3/saves");
        let dir = SafeSaveDir::open_under(&r_root, &r_saves).unwrap();
        let main_tmp = dir.write_temp("game.srm", b"NEW_MAIN").unwrap();
        let rtc_tmp = dir.write_temp("game.rtc", b"NEW_RTC").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(root.join("nonexistent-target"), r_saves.join("game.rtc"))
                .unwrap();
            let staged = vec![
                StagedPublish {
                    name: "game.srm".into(),
                    tmp: main_tmp,
                    state: SaveImportState::New,
                    previous_bytes: None,
                    incoming: b"NEW_MAIN".to_vec(),
                },
                StagedPublish {
                    name: "game.rtc".into(),
                    tmp: rtc_tmp,
                    state: SaveImportState::New,
                    previous_bytes: None,
                    incoming: b"NEW_RTC".to_vec(),
                },
            ];
            let res = publish_staged_in_dir(
                &dir,
                &staged,
                SaveImportMode::NewOnly,
                1024,
                1_700_000_062,
                false,
            );
            assert!(res.is_err(), "concurrent symlinked companion must fail");
            assert!(
                !r_saves.join("game.srm").exists(),
                "already-published game.srm must be rolled back on companion error"
            );

            // Empty 0-byte truncated destination save can be recovered via AllWithBackup.
            let empty_saves = profile.join("apps/io.gizlet.gba.empty/saves");
            fs::create_dir_all(&empty_saves).unwrap();
            fs::write(empty_saves.join("game.srm"), b"").unwrap();
            let mut cache3 = DirCache::default();
            let empty_cand = discover_save_for_rom(
                policy,
                hints,
                &vol,
                "roms/gba/game.gba",
                None,
                "io.gizlet.gba.empty",
                "Empty",
                "gba",
                "game",
                &profile,
                &mut cache3,
            )
            .unwrap();
            assert_eq!(empty_cand.state, SaveImportState::Conflict);
            assert_eq!(
                import_save_candidate(&empty_cand, SaveImportMode::AllWithBackup, 1_700_000_063)
                    .unwrap(),
                SaveImportAction::ImportedWithBackup
            );
            assert_eq!(
                fs::read(empty_saves.join("game.srm")).unwrap(),
                b"INCOMING_SAVE"
            );
            assert_eq!(
                fs::read(empty_saves.join("game.srm.bak.1700000063")).unwrap(),
                b""
            );

            // Existing FIFO at destination must be rejected immediately without blocking.
            let fifo_saves = profile.join("apps/io.gizlet.gba.fifo/saves");
            fs::create_dir_all(&fifo_saves).unwrap();
            let fifo_path = fifo_saves.join("game.srm");
            let fifo_c = std::ffi::CString::new(fifo_path.to_str().unwrap()).unwrap();
            assert_eq!(unsafe { libc::mkfifo(fifo_c.as_ptr(), 0o600) }, 0);
            let fifo_cand = SaveCandidate {
                app_id: "io.gizlet.gba.fifo".into(),
                game_title: "Fifo".into(),
                platform: "gba".into(),
                source_vol_root: vol.clone(),
                target_profile_root: profile.clone(),
                source_path: vol.join("roms/gba/game.sav"),
                source_size: 13,
                companion_sources: vec![],
                target_path: fifo_path,
                companion_targets: vec![],
                max_bytes: 1024,
                state: SaveImportState::Conflict,
                existing_target_size: None,
            };
            assert!(
                import_save_candidate(&fifo_cand, SaveImportMode::AllWithBackup, 1_700_000_064)
                    .is_err(),
                "FIFO destination must fail immediately without blocking"
            );
        }

        let _ = fs::remove_dir_all(&root);
    }
}
