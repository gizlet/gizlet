FROM --platform=linux/amd64 debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    YARA_X_VERSION=v1.25.0 \
    YARA_X_SHA256=d41f47bf8f22fd68c70ca4d72c1d26276a81b247b23afb48acc19944ac2a3cd8

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates \
      clamav \
      clamav-daemon \
      clamdscan \
      curl \
      python3 \
      squashfs-tools \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /defs/clamav /defs/yara /tmp/scan /var/run/clamav /var/log/clamav \
    && chown -R clamav:clamav /defs/clamav /var/run/clamav /var/log/clamav

# Install pinned YARA-X CLI binary verified by GitHub release SHA-256.
RUN curl -fsSL "https://github.com/VirusTotal/yara-x/releases/download/${YARA_X_VERSION}/yara-x-${YARA_X_VERSION}-x86_64-unknown-linux-gnu.tar.gz" -o /tmp/yr.tar.gz \
    && echo "${YARA_X_SHA256}  /tmp/yr.tar.gz" | sha256sum -c - \
    && tar -xzf /tmp/yr.tar.gz -C /usr/local/bin yr \
    && chmod 0755 /usr/local/bin/yr \
    && rm -f /tmp/yr.tar.gz

# Configure clamd for single-copy reload to stay inside the 4 GiB container budget.
RUN printf '%s\n' \
      'LocalSocket /var/run/clamav/clamd.ctl' \
      'FixStaleSocket true' \
      'DatabaseDirectory /defs/clamav' \
      'ConcurrentDatabaseReload no' \
      'MaxFileSize 2048M' \
      'MaxScanSize 4096M' \
      'MaxScanTime 300000' \
      'AlertExceedsMax yes' \
      'MaxRecursion 16' \
      'MaxFiles 20000' \
      'LogFile /var/log/clamav/clamd.log' \
      'Foreground true' \
      'User clamav' \
      > /etc/clamav/clamd.conf

COPY rules/ /opt/scanner/rules/
COPY server/scan_server.py /opt/scanner/scan_server.py

# Precompile baseline YARA-X rules and smoke-test unsquashfs + nested zip + yr flags against synthetic inputs.
RUN yr compile /opt/scanner/rules/high-confidence.yar -o /defs/yara/high-confidence.yarx \
    && yr compile /opt/scanner/rules/heuristic.yar -o /defs/yara/heuristic.yarx \
    && mkdir -p /tmp/smk/src /tmp/smk/pkg /tmp/smk/nested /tmp/smk/sqfs /tmp/smk/lists \
    && printf 'hello\n' > /tmp/smk/src/ok.txt \
    && printf 'space\n' > '/tmp/smk/src/space.txt ' \
    && ln -s /etc/passwd /tmp/smk/src/badlink \
    && mksquashfs /tmp/smk/src /tmp/smk/pkg/test.sqfs -noappend -quiet \
    && cp /tmp/smk/pkg/test.sqfs /tmp/smk/pkg/zpoly.sqfs \
    && printf 'TRAILER' >> /tmp/smk/pkg/zpoly.sqfs \
    && python3 -c 'import pathlib, struct, sys, zipfile, zlib; sys.path.insert(0, "/opt/scanner"); import scan_server as s; \
        love = pathlib.Path("/tmp/smk/pkg/game.love"); \
        zf = zipfile.ZipFile(love, "w", zipfile.ZIP_DEFLATED); zf.writestr("main.lua", "print(1)\n"); zf.close(); \
        plove = pathlib.Path("/tmp/smk/pkg/zpoly.love"); plove.write_bytes(love.read_bytes() + b"TRAILER"); \
        d = b"print(1)\n"; comp = zlib.compress(d)[2:-4] + b"HIDDEN_SLACK"; crc = zlib.crc32(d) & 0xFFFFFFFF; fn = b"main.lua"; \
        lfh = struct.pack("<IHHHHHIIIHH", 0x04034b50, 20, 0, 8, 0, 0, crc, len(comp), len(d), len(fn), 0) + fn; \
        cdh = struct.pack("<IHHHHHHIIIHHHHHII", 0x02014b50, 20, 20, 0, 8, 0, 0, crc, len(comp), len(d), len(fn), 0, 0, 0, 0, 0, 0) + fn; \
        eocd = struct.pack("<IHHHHIIH", 0x06054b50, 0, 0, 1, 1, len(cdh), len(lfh) + len(comp), 0); \
        slove = pathlib.Path("/tmp/smk/pkg/zslack.love"); slove.write_bytes(lfh + comp + cdh + eocd); \
        b = [0, 0]; \
        assert s.unpack_nested_zips(pathlib.Path("/tmp/smk/pkg"), pathlib.Path("/tmp/smk/nested"), b) == 1; \
        assert not love.exists() and plove.is_file() and slove.is_file(); \
        assert (pathlib.Path("/tmp/smk/nested/zip_0/main.lua")).is_file(); \
        assert s.unpack_squashfs_recursive(pathlib.Path("/tmp/smk/pkg"), pathlib.Path("/tmp/smk/sqfs"), pathlib.Path("/tmp/smk/lists"), b) == 2' \
    && test ! -e /tmp/smk/pkg/test.sqfs \
    && test -f /tmp/smk/pkg/zpoly.sqfs \
    && test -f /tmp/smk/sqfs/sqfs_0_0/ok.txt \
    && test -f '/tmp/smk/sqfs/sqfs_0_0/space.txt ' \
    && test ! -L /tmp/smk/sqfs/sqfs_0_0/badlink \
    && test ! -e /tmp/smk/sqfs/sqfs_0_0/badlink \
    && yr scan --compiled-rules --recursive /defs/yara/high-confidence.yarx /tmp/smk/sqfs \
    && yr scan --compiled-rules --recursive /defs/yara/high-confidence.yarx /tmp/smk/nested \
    && command -v clamd clamdscan unsquashfs yr \
    && clamdscan --version \
    && python3 -c 'import os, pathlib, shutil, tempfile; fd, p = tempfile.mkstemp(dir="/defs/clamav", suffix=".tmp"); os.close(fd); os.chmod(p, 0o644); shutil.chown(p, user="clamav", group="clamav"); os.replace(p, "/defs/clamav/.smoke.cvd")' \
    && su -s /bin/sh clamav -c 'test -r /defs/clamav/.smoke.cvd' \
    && rm -rf /tmp/smk /defs/clamav/.smoke.cvd \
    && printf '{"defs_version":"bootstrap-baseline","clamav":false,"yara":true}\n' > /defs/manifest.json

EXPOSE 8080
CMD ["python3", "/opt/scanner/scan_server.py"]
