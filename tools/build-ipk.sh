#!/usr/bin/env bash
# Standalone webOS .ipk packager (does NOT require ares-cli or GNU ar).
# Usage: tools/build-ipk.sh [app dir, default webos-app] [output dir]
#   tools/build-ipk.sh              -> webOS影视 (io.github.lgwebos.vod)
#   tools/build-ipk.sh live-app     -> webOS直播 (io.github.lgwebos.live)
# Writes a strictly compliant Debian/GNU ar archive so macOS ar symbol tables
# never cause LG webOS TVs to reject the package.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$(cd "${1:-$ROOT_DIR/webos-app}" && pwd)"
OUT_DIR="${2:-$ROOT_DIR}"

if [ ! -f "$APP_DIR/appinfo.json" ]; then
  echo "Error: appinfo.json not found in $APP_DIR" >&2
  exit 1
fi

# Run Chromium 68 syntax check before packaging
node "$ROOT_DIR/tools/check-syntax.js"

APP_ID=$(python3 -c "import json; print(json.load(open('$APP_DIR/appinfo.json'))['id'])")
APP_VER=$(python3 -c "import json; print(json.load(open('$APP_DIR/appinfo.json'))['version'])")
APP_TITLE=$(python3 -c "import json; print(json.load(open('$APP_DIR/appinfo.json'))['title'])")
APP_VENDOR=$(python3 -c "import json; print(json.load(open('$APP_DIR/appinfo.json')).get('vendor', 'Home'))")
OUT_IPK="$OUT_DIR/${APP_ID}_${APP_VER}_all.ipk"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# 1. debian-binary
printf '2.0\n' > "$TMP_DIR/debian-binary"

# 2. data.tar.gz -> usr/palm/applications/<appId>/
DATA_ROOT="$TMP_DIR/data_root"
mkdir -p "$DATA_ROOT/usr/palm/applications/$APP_ID"
cp -R "$APP_DIR/"* "$DATA_ROOT/usr/palm/applications/$APP_ID/"
# Files the app shares with webos-app (one path per line in shared.txt)
if [ -f "$APP_DIR/shared.txt" ]; then
  while IFS= read -r f || [ -n "$f" ]; do
    case "$f" in ''|'#'*) continue ;; esac
    mkdir -p "$(dirname "$DATA_ROOT/usr/palm/applications/$APP_ID/$f")"
    cp "$ROOT_DIR/webos-app/$f" "$DATA_ROOT/usr/palm/applications/$APP_ID/$f"
  done < "$APP_DIR/shared.txt"
  rm -f "$DATA_ROOT/usr/palm/applications/$APP_ID/shared.txt"
fi
# Clean macOS metadata if any
find "$DATA_ROOT" -name '.DS_Store' -delete

# Installed-Size in KB
INSTALLED_KB=$(du -sk "$DATA_ROOT" | awk '{print $1}')

# Build data.tar.gz with GNU/ustar format and zero uid/gid
COPYFILE_DISABLE=1 tar --format=ustar -czf "$TMP_DIR/data.tar.gz" -C "$DATA_ROOT" ./usr

# 3. control.tar.gz
CTRL_ROOT="$TMP_DIR/ctrl_root"
mkdir -p "$CTRL_ROOT"
cat > "$CTRL_ROOT/control" <<EOF
Package: $APP_ID
Version: $APP_VER
Section: misc
Priority: optional
Architecture: all
Installed-Size: $INSTALLED_KB
Maintainer: $APP_VENDOR
Description: $APP_TITLE
webOS-Package-Format-Version: 2
webOS-Packager-Version: 1.0.0
EOF

COPYFILE_DISABLE=1 tar --format=ustar -czf "$TMP_DIR/control.tar.gz" -C "$CTRL_ROOT" ./control

# 4. Write standard GNU ar archive (debian-binary, control.tar.gz, data.tar.gz)
python3 - "$TMP_DIR" "$OUT_IPK" <<'PYEOF'
import os, sys, time

tmp_dir, out_ipk = sys.argv[1], sys.argv[2]
members = ['debian-binary', 'control.tar.gz', 'data.tar.gz']
mtime = str(int(time.time()))

with open(out_ipk, 'wb') as out:
    out.write(b'!<arch>\n')
    for name in members:
        path = os.path.join(tmp_dir, name)
        with open(path, 'rb') as f:
            data = f.read()
        header = (
            name.ljust(16)[:16] +
            mtime.ljust(12)[:12] +
            '0'.ljust(6) +
            '0'.ljust(6) +
            '100644'.ljust(8) +
            str(len(data)).ljust(10)[:10] +
            '`\n'
        ).encode('ascii')
        assert len(header) == 60
        out.write(header)
        out.write(data)
        if len(data) % 2 == 1:
            out.write(b'\n')

print(f'Successfully built IPK: {out_ipk} ({os.path.getsize(out_ipk)} bytes)')
PYEOF
