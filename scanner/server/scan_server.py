#!/usr/bin/env python3
"""Air-gapped `.gzl` / `.gzla` malware scanner HTTP server for Cloudflare Containers.

Zero outbound network, zero credentials. Runs inside `ScannerContainer` (`enableInternet: false`):
- GET  /health                   -> current defs_version and clamd readiness
- PUT  /defs/<name>              -> write updated CVD / .yarx / manifest.json atomically
- POST /defs/reload              -> reload clamd database after syncing CVDs
- POST /jobs                     -> create isolated /tmp/scan/<job_id> workspace
- PUT  /jobs/<id>/chunks/<off>   -> append chunk at exact byte offset (handles 32 MiB Range streaming)
- POST /jobs/<id>/scan           -> verify SHA-256, safe-extract ZIP + nested SquashFS, run clamdscan + yr
- DELETE /jobs/<id>              -> unconditionally clean up temp directory
"""
from __future__ import annotations

import hashlib
import http.server
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path
from typing import Any
from urllib.parse import unquote

DEFS_DIR = Path("/defs")
CLAM_DIR = DEFS_DIR / "clamav"
YARA_DIR = DEFS_DIR / "yara"
SCAN_ROOT = Path("/tmp/scan")
SQUASHFS_MAGIC = b"hsqs"

MAX_ENTRIES = 20_000
MAX_UNPACKED_BYTES = 3 * 1024 * 1024 * 1024  # 3 GiB safety cap inside 8 GB container disk
CLAM_MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024  # Matches clamd.conf MaxFileSize 2048M
MAX_NESTING = 2
CHUNK_READ_BUF = 1024 * 1024
DIRECT_MAX_BYTES = 32 * 1024 * 1024

JOB_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")
ALLOWED_DEFS = {
    "main.cvd": CLAM_DIR / "main.cvd",
    "daily.cvd": CLAM_DIR / "daily.cvd",
    "bytecode.cvd": CLAM_DIR / "bytecode.cvd",
    "high-confidence.yarx": YARA_DIR / "high-confidence.yarx",
    "heuristic.yarx": YARA_DIR / "heuristic.yarx",
    "manifest.json": DEFS_DIR / "manifest.json",
}

_lock = threading.Lock()
_jobs: dict[str, dict[str, Any]] = {}
_clamd_proc: subprocess.Popen[bytes] | None = None
_clamd_last_error = ""
_defs_cond = threading.Condition()
_defs_readers = 0
_defs_writer = False

_SQFS_LINE_RE = re.compile(
    r"^([-dlbcps][rwxstST-]{9})\s+\S+\s+(\d+)\s+\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s+(squashfs-root(?:/.*)?)$"
)


class _DefsReadLock:
    def __enter__(self) -> None:
        global _defs_readers
        with _defs_cond:
            while _defs_writer:
                _defs_cond.wait()
            _defs_readers += 1

    def __exit__(self, *_: Any) -> None:
        global _defs_readers
        with _defs_cond:
            _defs_readers -= 1
            if _defs_readers == 0:
                _defs_cond.notify_all()


class _DefsWriteLock:
    def __enter__(self) -> None:
        global _defs_writer
        with _defs_cond:
            while _defs_writer or _defs_readers > 0:
                _defs_cond.wait()
            _defs_writer = True

    def __exit__(self, *_: Any) -> None:
        global _defs_writer
        with _defs_cond:
            _defs_writer = False
            _defs_cond.notify_all()


def current_defs_manifest() -> dict[str, Any]:
    path = DEFS_DIR / "manifest.json"
    if not path.is_file():
        return {"defs_version": "missing", "clamav": False, "yara": False}
    try:
        data = json.loads(path.read_text("utf-8"))
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    return {"defs_version": "invalid", "clamav": False, "yara": False}


def has_clamav_db() -> bool:
    return any(CLAM_DIR.glob("*.cvd")) or any(CLAM_DIR.glob("*.cld"))


def clamd_diag(rc: int | None = None) -> str:
    sizes = []
    for p in sorted(CLAM_DIR.glob("*")):
        try:
            st = p.stat()
            sizes.append(f"{p.name}:{st.st_size}:{oct(st.st_mode & 0o777)}")
        except OSError:
            pass
    log_tail = ""
    for lp in (Path("/var/log/clamav/clamd.log"), Path("/var/log/clamav/clamd-stderr.log")):
        try:
            if lp.is_file():
                log_tail += f"\n[{lp.name}]\n" + lp.read_text("utf-8", errors="replace")[-600:]
        except OSError:
            pass
    return f"rc={rc} files={','.join(sizes)}{log_tail}"[:1400]


def ensure_clamd() -> bool:
    global _clamd_proc, _clamd_last_error
    if not has_clamav_db():
        _clamd_last_error = "no_clamav_db"
        return False
    if _clamd_proc is not None and _clamd_proc.poll() is None:
        return True
    try:
        # Firecracker mounts a fresh tmpfs over /run (symlinked by /var/run) at boot.
        for runtime_dir in (Path("/var/run/clamav"), Path("/var/log/clamav")):
            runtime_dir.mkdir(parents=True, exist_ok=True)
            try:
                shutil.chown(runtime_dir, user="clamav", group="clamav")
            except LookupError:
                pass
            os.chmod(runtime_dir, 0o755)
        stderr_file = open("/var/log/clamav/clamd-stderr.log", "wb")
        try:
            _clamd_proc = subprocess.Popen(
                ["clamd", "-c", "/etc/clamav/clamd.conf"],
                stdout=stderr_file,
                stderr=stderr_file,
            )
        finally:
            stderr_file.close()
        sock = Path("/var/run/clamav/clamd.ctl")
        for _ in range(180):
            if sock.exists():
                _clamd_last_error = ""
                return True
            rc = _clamd_proc.poll()
            if rc is not None:
                _clamd_last_error = clamd_diag(rc)
                return False
            time.sleep(0.5)
        _clamd_last_error = clamd_diag(None) + " (socket_timeout)"
    except Exception as exc:
        _clamd_last_error = f"spawn_exc={exc}"
        return False
    return False


def reload_clamd() -> bool:
    global _clamd_proc
    if _clamd_proc is not None and _clamd_proc.poll() is None:
        _clamd_proc.terminate()
        try:
            _clamd_proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            _clamd_proc.kill()
    _clamd_proc = None
    return ensure_clamd()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            buf = f.read(CHUNK_READ_BUF)
            if not buf:
                break
            h.update(buf)
    return h.hexdigest()


def safe_rel(raw: str) -> Path | None:
    clean = raw.replace("\\", "/")
    if clean.startswith("/") or "\x00" in clean:
        return None
    parts = [p for p in clean.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        return None
    return Path(*parts) if parts else None


def safe_extract_zip(archive: Path, dest: Path, budget: list[int]) -> int:
    """Safely extract regular files from a ZIP archive with strict byte/entry caps."""
    count = 0
    with zipfile.ZipFile(archive, "r") as zf:
        for info in zf.infolist():
            mode = (info.external_attr >> 16) & 0o170000
            if mode in (stat.S_IFLNK, stat.S_IFBLK, stat.S_IFCHR, stat.S_IFIFO, stat.S_IFSOCK):
                raise ValueError(f"forbidden_entry_type:{info.filename[:80]}")
            if info.is_dir():
                continue
            rel = safe_rel(info.filename)
            if rel is None:
                raise ValueError(f"path_traversal:{info.filename[:80]}")
            count += 1
            budget[0] += 1
            if budget[0] > MAX_ENTRIES:
                raise ValueError("too_many_entries")
            budget[1] += max(0, info.file_size)
            if budget[1] > MAX_UNPACKED_BYTES:
                raise ValueError("unpacked_limit_exceeded")
            target = (dest / rel).resolve()
            if dest.resolve() not in target.parents:
                raise ValueError("path_escape")
            target.parent.mkdir(parents=True, exist_ok=True)
            written = 0
            with zf.open(info, "r") as src, target.open("wb") as out:
                while True:
                    buf = src.read(CHUNK_READ_BUF)
                    if not buf:
                        break
                    written += len(buf)
                    if written > max(info.file_size, 0) + 1024:
                        raise ValueError("zip_size_mismatch")
                    out.write(buf)
    return count


def list_regular_squashfs_entries(archive: Path, budget: list[int]) -> list[str]:
    """Allowlist regular file paths verbatim and enforce entry/byte budgets BEFORE extraction.

    Rejects ambiguous listings (such as filenames containing literal newlines) and preserves
    trailing spaces so `unsquashfs -ef -no-wildcards` never silently omits files.
    """
    res = subprocess.run(
        ["unsquashfs", "-lln", str(archive)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=60,
        check=False,
    )
    if res.returncode != 0:
        raise ValueError("unsquashfs_list_failed")
    included: list[str] = []
    est_entries = 0
    est_bytes = 0
    for line in res.stdout.splitlines():
        if not line:
            continue
        m = _SQFS_LINE_RE.match(line)
        if m is None:
            raise ValueError("unsquashfs_ambiguous_listing")
        mode_str, size_str, full_path = m.group(1), m.group(2), m.group(3)
        if mode_str[0] != "-":
            continue
        if not full_path.startswith("squashfs-root/"):
            continue
        raw_path = full_path.removeprefix("squashfs-root/")
        if not raw_path or "\n" in raw_path or "\r" in raw_path or raw_path.startswith("/") or ".." in Path(raw_path).parts:
            raise ValueError("unsquashfs_unsafe_path")
        est_entries += 1
        est_bytes += max(0, int(size_str))
        if budget[0] + est_entries > MAX_ENTRIES:
            raise ValueError("too_many_entries")
        if budget[1] + est_bytes > MAX_UNPACKED_BYTES:
            raise ValueError("unpacked_limit_exceeded")
        included.append(raw_path)
    return included


def unpack_squashfs_recursive(
    root: Path,
    sqfs_root: Path,
    lists_root: Path,
    budget: list[int],
    counter: list[int] | None = None,
    depth: int = 0,
) -> int:
    """Extract SquashFS images found under `root` into disjoint dirs under `sqfs_root`.

    Control lists live under `lists_root` (outside the scanned tree) and never touch
    publisher-controlled directories.
    """
    if depth >= MAX_NESTING:
        for path in root.rglob("*"):
            if not path.is_file() or path.is_symlink():
                continue
            try:
                with path.open("rb") as f:
                    if f.read(4) == SQUASHFS_MAGIC:
                        raise ValueError("squashfs_nesting_limit_exceeded")
            except OSError:
                continue
        return 0
    if counter is None:
        counter = [0]
    unpacked = 0
    sqfs_root.mkdir(parents=True, exist_ok=True)
    lists_root.mkdir(parents=True, exist_ok=True)
    for path in list(root.rglob("*")):
        if not path.is_file() or path.is_symlink():
            continue
        try:
            with path.open("rb") as f:
                magic = f.read(4)
        except OSError:
            continue
        if magic != SQUASHFS_MAGIC:
            continue
        idx = counter[0]
        counter[0] += 1
        included = list_regular_squashfs_entries(path, budget)
        unpacked += 1
        if not included:
            continue
        out_dir = sqfs_root / f"sqfs_{depth}_{idx}"
        out_dir.mkdir(parents=True, exist_ok=True)
        include_file = lists_root / f"sqfs_{depth}_{idx}.txt"
        try:
            include_file.write_text("\n".join(included) + "\n", encoding="utf-8")
            res = subprocess.run(
                ["unsquashfs", "-no-xattrs", "-no-wildcards", "-f", "-d", str(out_dir), "-ef", str(include_file), str(path)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                timeout=180,
                check=False,
            )
            if res.returncode != 0:
                raise ValueError("unsquashfs_failed")
        finally:
            include_file.unlink(missing_ok=True)
        for rel in included:
            expected = out_dir / rel
            if not expected.exists() or expected.is_symlink() or not stat.S_ISREG(expected.lstat().st_mode):
                raise ValueError("unsquashfs_missing_file")
        for child in out_dir.rglob("*"):
            st = child.lstat()
            if stat.S_ISLNK(st.st_mode) or not (stat.S_ISREG(st.st_mode) or stat.S_ISDIR(st.st_mode)):
                try:
                    child.unlink()
                except OSError:
                    raise ValueError("unsafe_squashfs_entry")
                continue
            if stat.S_ISREG(st.st_mode):
                budget[0] += 1
                budget[1] += st.st_size
                if budget[0] > MAX_ENTRIES:
                    raise ValueError("too_many_entries")
                if budget[1] > MAX_UNPACKED_BYTES:
                    raise ValueError("unpacked_limit_exceeded")
        unpacked += unpack_squashfs_recursive(out_dir, sqfs_root, lists_root, budget, counter, depth + 1)
    return unpacked


def run_clamav(scan_dir: Path, pkg_file: str, pkg_sha: str, manifest: dict[str, Any]) -> list[dict[str, str]]:
    if not has_clamav_db():
        if manifest.get("clamav"):
            raise ValueError("clamav_db_missing")
        return []
    if not ensure_clamd():
        raise ValueError("clamd_unavailable")
    for p in scan_dir.rglob("*"):
        if p.is_file() and not p.is_symlink() and p.stat().st_size > CLAM_MAX_FILE_BYTES:
            raise ValueError("clamav_size_limit_exceeded")
    res = subprocess.run(
        ["clamdscan", "--multiscan", "--fdpass", "--no-summary", "--infected", str(scan_dir)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=300,
        check=False,
    )
    if res.returncode not in (0, 1):
        raise ValueError(f"clamd_exit_{res.returncode}")
    findings: list[dict[str, str]] = []
    for line in res.stdout.splitlines():
        if not line.endswith(" FOUND"):
            continue
        parts = line.rsplit(": ", 1)
        if len(parts) != 2:
            continue
        hit_path = Path(parts[0])
        rule = parts[1].removesuffix(" FOUND").strip()[:160]
        if rule.startswith("Heuristics.Limits.Exceeded"):
            raise ValueError("clamav_limit_exceeded")
        rel = str(hit_path.relative_to(scan_dir)) if scan_dir in hit_path.parents else hit_path.name
        inner_sha = sha256_file(hit_path) if hit_path.is_file() else ""
        findings.append(
            {
                "package_file": pkg_file,
                "package_sha256": pkg_sha,
                "engine": "clamav",
                "rule": rule,
                "severity": "high",
                "inner_path": rel[:300],
                "inner_sha256": inner_sha,
            }
        )
    if res.returncode == 1 and not findings:
        raise ValueError("clamd_scan_error")
    return findings


def run_yara(compiled: Path, engine: str, severity: str, scan_dir: Path, pkg_file: str, pkg_sha: str) -> list[dict[str, str]]:
    if not compiled.is_file():
        raise ValueError(f"yara_rules_missing_{engine}")
    res = subprocess.run(
        ["yr", "scan", "--compiled-rules", "--recursive", str(compiled), str(scan_dir)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=180,
        check=False,
    )
    if res.returncode not in (0, 1):
        raise ValueError(f"yara_exit_{res.returncode}")
    findings: list[dict[str, str]] = []
    for line in res.stdout.splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split(None, 1)
        if len(parts) != 2:
            continue
        rule, raw_path = parts[0][:160], parts[1]
        hit_path = Path(raw_path)
        rel = str(hit_path.relative_to(scan_dir)) if scan_dir in hit_path.parents else hit_path.name
        inner_sha = sha256_file(hit_path) if hit_path.is_file() else ""
        findings.append(
            {
                "package_file": pkg_file,
                "package_sha256": pkg_sha,
                "engine": engine,
                "rule": rule,
                "severity": severity,
                "inner_path": rel[:300],
                "inner_sha256": inner_sha,
            }
        )
    if res.returncode == 1 and not findings:
        raise ValueError(f"yara_scan_error_{engine}")
    return findings


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        return

    def _json(self, code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or "0")
        return self.rfile.read(length) if length > 0 else b""

    def do_GET(self) -> None:
        if self.path == "/health":
            manifest = current_defs_manifest()
            self._json(
                200,
                {
                    "ok": True,
                    "defs_version": manifest.get("defs_version", "missing"),
                    "clamav_ready": has_clamav_db(),
                    "clamd_running": _clamd_proc is not None and _clamd_proc.poll() is None,
                    "yara_high": (YARA_DIR / "high-confidence.yarx").is_file(),
                    "yara_heuristic": (YARA_DIR / "heuristic.yarx").is_file(),
                },
            )
            return
        self._json(404, {"error": "not_found"})

    def do_PUT(self) -> None:
        if self.path.startswith("/defs/"):
            name = self.path.removeprefix("/defs/")
            target = ALLOWED_DEFS.get(name)
            if target is None:
                self._json(400, {"error": "invalid_def_name"})
                return
            target.parent.mkdir(parents=True, exist_ok=True)
            remaining = int(self.headers.get("Content-Length") or "0")
            with _DefsWriteLock():
                fd, tmp_name = tempfile.mkstemp(dir=str(target.parent), prefix=f".{name}.", suffix=".tmp")
                tmp_path = Path(tmp_name)
                try:
                    with os.fdopen(fd, "wb") as f:
                        while remaining > 0:
                            chunk = self.rfile.read(min(remaining, CHUNK_READ_BUF))
                            if not chunk:
                                break
                            f.write(chunk)
                            remaining -= len(chunk)
                    if remaining != 0:
                        raise ValueError("truncated_upload")
                    os.chmod(tmp_path, 0o644)
                    if target.parent == CLAM_DIR:
                        try:
                            shutil.chown(tmp_path, user="clamav", group="clamav")
                        except LookupError:
                            pass
                    os.replace(tmp_path, target)
                except Exception:
                    tmp_path.unlink(missing_ok=True)
                    raise
            self._json(200, {"ok": True, "name": name})
            return

        m = re.match(r"^/jobs/([a-zA-Z0-9_-]{1,80})/chunks/([0-9]+)$", self.path)
        if m:
            job_id, offset = m.group(1), int(m.group(2))
            with _lock:
                meta = _jobs.get(job_id)
            if meta is None:
                self._json(404, {"error": "job_not_found"})
                return
            pkg_path = Path(meta["archive"])
            remaining = int(self.headers.get("Content-Length") or "0")
            mode = "r+b" if pkg_path.exists() else "wb"
            with pkg_path.open(mode) as f:
                f.seek(offset)
                while remaining > 0:
                    chunk = self.rfile.read(min(remaining, CHUNK_READ_BUF))
                    if not chunk:
                        break
                    f.write(chunk)
                    remaining -= len(chunk)
            self._json(200, {"ok": True, "offset": offset})
            return
        self._json(404, {"error": "not_found"})

    def _execute_scan(self, work: Path, archive: Path, expected_sha: str, pkg_file: str) -> None:
        scan_root = work / "scan"
        extract_dir = scan_root / "pkg"
        sqfs_root = scan_root / "sqfs"
        lists_root = work / "lists"
        started = time.monotonic()
        status_code = 200
        payload: dict[str, Any]
        try:
            if not archive.is_file():
                raise ValueError("archive_missing")
            actual_sha = sha256_file(archive)
            if actual_sha != expected_sha:
                raise ValueError("sha256_mismatch")
            extract_dir.mkdir(parents=True, exist_ok=True)
            budget = [0, 0]
            zip_files = safe_extract_zip(archive, extract_dir, budget)
            sqfs_count = unpack_squashfs_recursive(extract_dir, sqfs_root, lists_root, budget)
            with _DefsReadLock():
                manifest = current_defs_manifest()
                findings = []
                findings.extend(run_clamav(scan_root, pkg_file, actual_sha, manifest))
                findings.extend(run_yara(YARA_DIR / "high-confidence.yarx", "yara-high", "high", scan_root, pkg_file, actual_sha))
                findings.extend(run_yara(YARA_DIR / "heuristic.yarx", "yara-heuristic", "review", scan_root, pkg_file, actual_sha))
                clam_tag = "clamav+yara-x" if has_clamav_db() else "yara-x"
            verdict = "clean"
            if any(f["severity"] == "high" for f in findings):
                verdict = "infected"
            elif findings:
                verdict = "review"
            payload = {
                "verdict": verdict,
                "engine": clam_tag,
                "defs_version": manifest.get("defs_version", "missing"),
                "duration_ms": int((time.monotonic() - started) * 1000),
                "files_scanned": budget[0] or zip_files,
                "squashfs_unpacked": sqfs_count,
                "findings": findings[:100],
                "scanned_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
        except Exception as err:
            status_code = 422
            code = str(err).split(":", 1)[0][:80]
            payload = {"error": code}
            if code == "clamd_unavailable" and _clamd_last_error:
                payload["detail"] = _clamd_last_error
        finally:
            shutil.rmtree(work, ignore_errors=True)
        self._json(status_code, payload)

    def do_POST(self) -> None:
        if self.path == "/defs/reload":
            with _DefsWriteLock():
                ready = reload_clamd()
                has_db = has_clamav_db()
            if has_db and not ready:
                self._json(500, {"ok": False, "clamav_ready": False, "error": "clamd_reload_failed", "detail": _clamd_last_error or clamd_diag()})
                return
            self._json(200, {"ok": True, "clamav_ready": ready})
            return

        if self.path == "/scan-direct":
            job_id = str(self.headers.get("X-Scan-Job-Id") or "")
            expected_sha = str(self.headers.get("X-Scan-Sha256") or "").lower()
            pkg_file = re.sub(r"[\x00-\x1f\x7f]", "_", unquote(str(self.headers.get("X-Scan-File") or "")))[:200]
            if not JOB_ID_RE.match(job_id) or not re.match(r"^[0-9a-f]{64}$", expected_sha):
                self.close_connection = True
                self._json(400, {"error": "invalid_job"})
                return
            raw_len = self.headers.get("Content-Length")
            try:
                remaining = int(raw_len) if raw_len is not None else -1
            except ValueError:
                remaining = -1
            if remaining < 0 or remaining > DIRECT_MAX_BYTES:
                self.close_connection = True
                self._json(413 if remaining > DIRECT_MAX_BYTES else 400, {"error": "invalid_content_length"})
                return
            work = SCAN_ROOT / job_id
            if work.exists():
                shutil.rmtree(work, ignore_errors=True)
            work.mkdir(parents=True, exist_ok=True)
            archive = work / "package.gzl"
            try:
                with archive.open("wb") as f:
                    while remaining > 0:
                        chunk = self.rfile.read(min(remaining, CHUNK_READ_BUF))
                        if not chunk:
                            break
                        f.write(chunk)
                        remaining -= len(chunk)
                if remaining != 0:
                    raise ValueError("truncated_upload")
            except Exception as err:
                shutil.rmtree(work, ignore_errors=True)
                self.close_connection = True
                code = str(err).split(":", 1)[0][:80]
                self._json(422, {"error": code})
                return
            self._execute_scan(work, archive, expected_sha, pkg_file)
            return

        if self.path == "/jobs":
            try:
                body = json.loads(self._read_body().decode("utf-8"))
            except Exception:
                self._json(400, {"error": "invalid_json"})
                return
            job_id = str(body.get("job_id", ""))
            expected_sha = str(body.get("sha256", "")).lower()
            pkg_file = str(body.get("file", ""))[:200]
            if not JOB_ID_RE.match(job_id) or not re.match(r"^[0-9a-f]{64}$", expected_sha):
                self._json(400, {"error": "invalid_job"})
                return
            work = SCAN_ROOT / job_id
            if work.exists():
                shutil.rmtree(work, ignore_errors=True)
            work.mkdir(parents=True, exist_ok=True)
            archive = work / "package.gzl"
            with _lock:
                _jobs[job_id] = {"work": str(work), "archive": str(archive), "sha256": expected_sha, "file": pkg_file}
            self._json(201, {"ok": True, "job_id": job_id})
            return

        m = re.match(r"^/jobs/([a-zA-Z0-9_-]{1,80})/scan$", self.path)
        if m:
            job_id = m.group(1)
            with _lock:
                meta = _jobs.pop(job_id, None)
            if meta is None:
                self._json(404, {"error": "job_not_found"})
                return
            self._execute_scan(Path(meta["work"]), Path(meta["archive"]), meta["sha256"], meta["file"])
            return
        self._json(404, {"error": "not_found"})

    def do_DELETE(self) -> None:
        m = re.match(r"^/jobs/([a-zA-Z0-9_-]{1,80})$", self.path)
        if m:
            job_id = m.group(1)
            with _lock:
                meta = _jobs.pop(job_id, None)
            if meta is not None:
                shutil.rmtree(meta["work"], ignore_errors=True)
            self._json(200, {"ok": True})
            return
        self._json(404, {"error": "not_found"})


if __name__ == "__main__":
    SCAN_ROOT.mkdir(parents=True, exist_ok=True)
    server = http.server.ThreadingHTTPServer(("0.0.0.0", 8080), Handler)
    server.serve_forever()
