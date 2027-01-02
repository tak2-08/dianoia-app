# Builds the package from a finished build of the app: bash packaging/dianoia/build.sh <built renderer> <built electron> <built web app> <out folder> <version> <python> [rcedit-x64.exe]
# Takes every changed or new file of the agent from a list (git status against Hermes Agent 1.0.7) given in CHANGED, one path a line.
set -e; HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd); DIST=$1 EDIST=$2 WEB=$3 OUT=$4 VER=$5 PY=$6 RC=$7
N=Dianoia-for-Hermes-Agent-$VER; P=$OUT/$N; rm -rf "$P" "$OUT/$N.zip"; mkdir -p "$P/files/agent"
cp "$HERE/Install Dianoia.cmd" "$HERE/README.txt" "$ROOT/LICENSE" "$P/"; cp "$HERE/NOTICES.txt" "$P/"; cp -r "$HERE/setup" "$P/setup"
mkdir "$P/files/dist"; cp -r "$DIST/." "$P/files/dist/"; cp "$EDIST"/electron-*.mjs "$EDIST"/electron-*.js "$EDIST/preview-guest-preload.js" "$P/files/dist/" 2>/dev/null || cp "$EDIST"/electron-* "$EDIST/preview-guest-preload.js" "$P/files/dist/"
cp -r "$WEB" "$P/files/dist-webapp"; find "$P/files" -name '*.map' -delete
while read -r f; do mkdir -p "$P/files/agent/$(dirname "$f")"; cp "$ROOT/$f" "$P/files/agent/$f"; done < "$CHANGED"
cp "$HERE/files.config.yaml" "$P/files/config.yaml"; cp "$KO" "$P/files/ko.desktop.yaml"; cp "$ICON" "$P/files/icon.ico"; cp "$RC" "$P/files/rcedit-x64.exe"; echo "$VER" > "$P/files/version.txt"
"$PY" -I - "$OUT" "$N" <<'X'
import os,sys,zipfile,hashlib
out,n=sys.argv[1:]; z=os.path.join(out,n+'.zip')
with zipfile.ZipFile(z,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as f:
    for d,_,names in os.walk(os.path.join(out,n)):
        for x in sorted(names): p=os.path.join(d,x); f.write(p,os.path.relpath(p,out))
print(os.path.getsize(z)//1000000,'MB',hashlib.sha256(open(z,'rb').read()).hexdigest())
X
