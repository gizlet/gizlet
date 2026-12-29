#!/usr/bin/env python3
"""Unit and security regression tests for scanner/server/scan_server.py."""
from __future__ import annotations

import pathlib
import shutil
import stat
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile
import zlib
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import scan_server as s


def _build_raw_zip(
    entries: list[tuple[bytes, bytes, int, int, int, bytes]],
    *,
    prefix: bytes = b"",
    inter_gap: bytes = b"",
    trailer: bytes = b"",
    comment: bytes = b"",
) -> bytes:
    """Build a raw ZIP archive from `(filename_bytes, compressed_bytes, crc, uncomp_size, method, extra)` tuples."""
    buf = bytearray(prefix)
    cd = bytearray()
    for idx, (fn, comp, crc, uncomp_size, method, extra) in enumerate(entries):
        if idx > 0 and inter_gap:
            buf.extend(inter_gap)
        off = len(buf)
        lfh = (
            struct.pack(
                "<IHHHHHIIIHH",
                0x04034B50,
                20,
                0,
                method,
                0,
                0,
                crc,
                len(comp),
                uncomp_size,
                len(fn),
                len(extra),
            )
            + fn
            + extra
        )
        buf.extend(lfh)
        buf.extend(comp)
        cd.extend(
            struct.pack(
                "<IHHHHHHIIIHHHHHII",
                0x02014B50,
                20,
                20,
                0,
                method,
                0,
                0,
                crc,
                len(comp),
                uncomp_size,
                len(fn),
                len(extra),
                0,
                0,
                0,
                0,
                off,
            )
            + fn
            + extra
        )
    cd_off = len(buf)
    buf.extend(cd)
    buf.extend(
        struct.pack(
            "<IHHHHIIH",
            0x06054B50,
            0,
            0,
            len(entries),
            len(entries),
            len(cd),
            cd_off,
            len(comment),
        )
    )
    buf.extend(comment)
    buf.extend(trailer)
    return bytes(buf)


class ScanServerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="scan_server_test_"))

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_unpack_squashfs_retains_original_image_for_unused_interior_scanning(self) -> None:
        pkg = self.tmp / "pkg"
        sqfs_root = self.tmp / "sqfs"
        lists_root = self.tmp / "lists"
        pkg.mkdir()
        eicar = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
        sb = bytearray(96)
        sb[0:4] = b"hsqs"
        struct.pack_into("<HH", sb, 28, 4, 0)
        struct.pack_into("<Q", sb, 40, 96 + len(eicar))
        img = pkg / "runtime.sqfs"
        img.write_bytes(bytes(sb) + eicar)

        def fake_unsquashfs(cmd: list[str], **_: object) -> subprocess.CompletedProcess[str]:
            if "-lln" in cmd:
                return subprocess.CompletedProcess(
                    cmd, 0, stdout="-rw-r--r-- 0/0 6 2026-01-01 00:00 squashfs-root/ok.txt\n", stderr=""
                )
            out_dir = pathlib.Path(cmd[cmd.index("-d") + 1])
            (out_dir / "ok.txt").write_text("hello\n", encoding="utf-8")
            return subprocess.CompletedProcess(cmd, 0, stdout="", stderr="")

        budget = [1, img.stat().st_size]
        with mock.patch.object(subprocess, "run", side_effect=fake_unsquashfs):
            unpacked = s.unpack_squashfs_recursive(pkg, sqfs_root, lists_root, budget)
        self.assertEqual(unpacked, 1)
        self.assertTrue((sqfs_root / "sqfs_0_0/ok.txt").is_file())
        # Original image must stay in `pkg/` so hidden bytes in unused interior SquashFS space are still scanned.
        self.assertTrue(img.is_file())
        self.assertIn(eicar, img.read_bytes())

    def test_unpack_nested_zips_clean_stored_deflated_empty_multichunk_and_data_descriptor(self) -> None:
        pkg = self.tmp / "pkg"
        nested = self.tmp / "nested"
        pkg.mkdir()
        big = b"0123456789abcdef" * 100_000  # 1.6 MB (> CHUNK_READ_BUF)
        love = pkg / "game.love"
        with zipfile.ZipFile(love, "w") as zf:
            zf.writestr(zipfile.ZipInfo("stored.txt"), b"hello stored", compress_type=zipfile.ZIP_STORED)
            zf.writestr(zipfile.ZipInfo("main.lua"), b"print('ok')\n", compress_type=zipfile.ZIP_DEFLATED)
            zf.writestr(zipfile.ZipInfo("empty.lua"), b"", compress_type=zipfile.ZIP_DEFLATED)
            zf.writestr(zipfile.ZipInfo("big.bin"), big, compress_type=zipfile.ZIP_DEFLATED)

        # Also include a streamed ZIP entry using a data descriptor (flag_bits = 0x08).
        data = b"return 42\n"
        comp = zlib.compress(data)[2:-4]
        crc = zlib.crc32(data) & 0xFFFFFFFF
        fn = b"dd.lua"
        lfh = struct.pack("<IHHHHHIIIHH", 0x04034B50, 20, 0x08, 8, 0, 0, 0, 0, 0, len(fn), 0) + fn
        dd = struct.pack("<IIII", 0x08074B50, crc, len(comp), len(data))
        cd_off = len(lfh) + len(comp) + len(dd)
        cdh = (
            struct.pack(
                "<IHHHHHHIIIHHHHHII",
                0x02014B50,
                20,
                20,
                0x08,
                8,
                0,
                0,
                crc,
                len(comp),
                len(data),
                len(fn),
                0,
                0,
                0,
                0,
                0,
                0,
            )
            + fn
        )
        eocd = struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, 1, 1, len(cdh), cd_off, 0)
        dd_love = pkg / "streamed.love"
        dd_love.write_bytes(lfh + comp + dd + cdh + eocd)

        budget = [2, love.stat().st_size + dd_love.stat().st_size]
        self.assertEqual(s.unpack_nested_zips(pkg, nested, budget), 2)
        self.assertFalse(love.exists())
        self.assertFalse(dd_love.exists())
        self.assertEqual((nested / "zip_0/stored.txt").read_bytes(), b"hello stored")
        self.assertEqual((nested / "zip_0/main.lua").read_bytes(), b"print('ok')\n")
        self.assertEqual((nested / "zip_0/empty.lua").read_bytes(), b"")
        self.assertEqual((nested / "zip_0/big.bin").read_bytes(), big)
        self.assertEqual((nested / "zip_1/dd.lua").read_bytes(), data)
        self.assertEqual(budget[0], 7)

    def test_unpack_nested_zips_preserves_internal_deflate_slack_and_polyglots(self) -> None:
        pkg = self.tmp / "pkg"
        nested = self.tmp / "nested"
        pkg.mkdir()

        plain = b"print(1)\n"
        raw_deflate = zlib.compress(plain)[2:-4]
        crc = zlib.crc32(plain) & 0xFFFFFFFF

        # 1. Internal compressed-data slack inside DEFLATE stream (both small and > CHUNK_READ_BUF)
        slack_small = raw_deflate + b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
        (pkg / "deflate_slack.love").write_bytes(
            _build_raw_zip([(b"main.lua", slack_small, crc, len(plain), zipfile.ZIP_DEFLATED, b"")])
        )
        slack_large = raw_deflate + (b"Z" * (s.CHUNK_READ_BUF + 1024))
        (pkg / "deflate_slack_large.love").write_bytes(
            _build_raw_zip([(b"main.lua", slack_large, crc, len(plain), zipfile.ZIP_DEFLATED, b"")])
        )

        # 2. Trailing polyglot bytes, prepended bytes, inter-entry slack, ZIP comment, large extra field
        clean_entry = (b"a.lua", raw_deflate, crc, len(plain), zipfile.ZIP_DEFLATED, b"")
        (pkg / "trailing.love").write_bytes(_build_raw_zip([clean_entry], trailer=b"TRAILER"))
        (pkg / "prepended.love").write_bytes(_build_raw_zip([clean_entry], prefix=b"#!/bin/sh\n"))
        (pkg / "inter_gap.love").write_bytes(
            _build_raw_zip(
                [clean_entry, (b"b.lua", raw_deflate, crc, len(plain), zipfile.ZIP_DEFLATED, b"")],
                inter_gap=b"SLACK_GAP",
            )
        )
        (pkg / "comment.love").write_bytes(_build_raw_zip([clean_entry], comment=b"hidden"))
        small_extra = b"\xaa\xbb" + struct.pack("<H", 12) + b".ssh/id_rsa!"
        (pkg / "extra.love").write_bytes(
            _build_raw_zip([(b"a.lua", raw_deflate, crc, len(plain), zipfile.ZIP_DEFLATED, small_extra)])
        )

        # 3. Symlink, non-empty dir entry, duplicate normalized path, file/dir collision, path traversal
        with zipfile.ZipFile(pkg / "symlink.love", "w", zipfile.ZIP_DEFLATED) as zf:
            zi = zipfile.ZipInfo("link")
            zi.external_attr = (stat.S_IFLNK | 0o777) << 16
            zf.writestr(zi, "/etc/passwd")
        with zipfile.ZipFile(pkg / "dir_payload.love", "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("dir/", b"HIDDEN_DIR_PAYLOAD")
            zf.writestr("main.lua", b"print(1)\n")
        with zipfile.ZipFile(pkg / "dup.love", "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("a.lua", "clean")
            zf.writestr("./a.lua", "evil")
        with zipfile.ZipFile(pkg / "collide.love", "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("foo", "file")
            zf.writestr("foo/bar.lua", "nested")
        with zipfile.ZipFile(pkg / "trav.love", "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("../escape.lua", "evil")

        # 4. Local File Header vs Central Directory filename mismatch
        raw_mismatch = bytearray(_build_raw_zip([clean_entry]))
        raw_mismatch[30:35] = b"x.lua"  # mutate LFH filename while CD keeps a.lua
        (pkg / "fn_mismatch.love").write_bytes(bytes(raw_mismatch))

        expected = sorted(p.name for p in pkg.iterdir())
        self.assertEqual(s.unpack_nested_zips(pkg, nested, [len(expected), 1000]), 0)
        self.assertEqual(sorted(p.name for p in pkg.iterdir()), expected)
        self.assertFalse(nested.exists())

    def test_unpack_nested_zips_bounds_eocd_and_zip64_before_opening_zipfile(self) -> None:
        pkg = self.tmp / "pkg"
        nested = self.tmp / "nested"
        pkg.mkdir()

        # 1. Standard EOCD claiming > MAX_ENTRIES entries
        eocd_many = (
            b"PK\x03\x04"
            + b"\x00" * 60
            + struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, s.MAX_ENTRIES + 1, s.MAX_ENTRIES + 1, 64, 0, 0)
        )
        (pkg / "many_entries.love").write_bytes(eocd_many)

        # 2. ZIP64 EOCD claiming millions of entries
        z64_off = 64
        z64_eocd = struct.pack(
            "<IQHHIIQQQQ",
            0x06064B50,
            44,
            45,
            45,
            0,
            0,
            2_000_000,
            2_000_000,
            64,
            0,
        )
        z64_loc = struct.pack("<IIQI", 0x07064B50, 0, z64_off, 1)
        eocd_z64 = struct.pack("<IHHHHIIH", 0x06054B50, 0, 0, 0xFFFF, 0xFFFF, 0xFFFFFFFF, 0xFFFFFFFF, 0)
        (pkg / "zip64_many.love").write_bytes(b"PK\x03\x04" + b"\x00" * 60 + z64_eocd + z64_loc + eocd_z64)

        # 3. Oversized central directory (> MAX_NESTED_ZIP_CD_BYTES) with consistent offsets
        z64_big_cd = struct.pack(
            "<IQHHIIQQQQ",
            0x06064B50,
            44,
            45,
            45,
            0,
            0,
            10,
            10,
            64,
            0,
        )
        (pkg / "big_cd.love").write_bytes(b"PK\x03\x04" + b"\x00" * 60 + z64_big_cd + z64_loc + eocd_z64)

        # ZipFile must NOT even be constructed for any of these oversized EOCDs.
        with (
            mock.patch.object(s, "MAX_NESTED_ZIP_CD_BYTES", 32),
            mock.patch.object(zipfile, "ZipFile", side_effect=AssertionError("ZipFile must not open oversized EOCD")),
        ):
            self.assertEqual(s.unpack_nested_zips(pkg, nested, [3, 1000]), 0)
        for name in ("many_entries.love", "zip64_many.love", "big_cd.love"):
            self.assertTrue((pkg / name).is_file())
        self.assertFalse(nested.exists())

    def test_clamav_limit_subcodes_malware_precedence_and_timeout(self) -> None:
        self.assertEqual(s._clamav_limit_code("Heuristics.Limits.Exceeded.MaxScanTime"), "clamav_limit_max_scan_time")
        self.assertEqual(s._clamav_limit_code("Heuristics.Limits.Exceeded.MaxFiles"), "clamav_limit_max_files")
        self.assertEqual(s._clamav_limit_code("Heuristics.Limits.Exceeded.MaxFileSize"), "clamav_limit_max_file_size")
        self.assertEqual(s._clamav_limit_code("Heuristics.Limits.Exceeded.MaxScanSize"), "clamav_limit_max_scan_size")
        self.assertEqual(s._clamav_limit_code("Heuristics.Limits.Exceeded.MaxRecursion"), "clamav_limit_max_recursion")
        self.assertEqual(s._clamav_limit_code("Heuristics.Limits.Exceeded"), "clamav_limit_exceeded")

        scan_dir = self.tmp / "scan"
        scan_dir.mkdir()
        f1 = scan_dir / "big.bin"
        f2 = scan_dir / "evil.bin"
        f1.write_bytes(b"A" * 10)
        f2.write_bytes(b"EICAR")

        # Confirmed malware finding must take precedence over a limit-exceeded decoy.
        mixed = subprocess.CompletedProcess(
            args=["clamdscan"],
            returncode=1,
            stdout=f"{f1}: Heuristics.Limits.Exceeded.MaxScanTime FOUND\n{f2}: Eicar-Signature FOUND\n",
            stderr="",
        )
        with (
            mock.patch.object(s, "has_clamav_db", return_value=True),
            mock.patch.object(s, "ensure_clamd", return_value=True),
            mock.patch.object(subprocess, "run", return_value=mixed),
        ):
            findings = s.run_clamav(scan_dir, "pkg.gzl", "0" * 64, {"clamav": True})
        self.assertEqual(len(findings), 1)
        self.assertEqual(findings[0]["rule"], "Eicar-Signature")

        limit_only = subprocess.CompletedProcess(
            args=["clamdscan"],
            returncode=1,
            stdout=f"{f1}: Heuristics.Limits.Exceeded.MaxScanTime FOUND\n",
            stderr="",
        )
        with (
            mock.patch.object(s, "has_clamav_db", return_value=True),
            mock.patch.object(s, "ensure_clamd", return_value=True),
            mock.patch.object(subprocess, "run", return_value=limit_only),
        ):
            with self.assertRaises(s.ScanError) as ctx:
                s.run_clamav(scan_dir, "pkg.gzl", "0" * 64, {"clamav": True})
        self.assertEqual(ctx.exception.code, "clamav_limit_max_scan_time")
        self.assertIn("MaxScanTime", ctx.exception.detail)
        self.assertIn("big.bin", ctx.exception.detail)

        with (
            mock.patch.object(s, "has_clamav_db", return_value=True),
            mock.patch.object(s, "ensure_clamd", return_value=True),
            mock.patch.object(subprocess, "run", side_effect=subprocess.TimeoutExpired("clamdscan", 600)),
        ):
            with self.assertRaises(s.ScanError) as ctx:
                s.run_clamav(scan_dir, "pkg.gzl", "0" * 64, {"clamav": True})
        self.assertEqual(ctx.exception.code, "clamd_timeout")


if __name__ == "__main__":
    unittest.main()
