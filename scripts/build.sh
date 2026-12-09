#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Build the React frontend into frontend/dist. The Docker image builds it in its own Node stage.
if [[ "${SKIP_WEB_BUILD:-0}" != 1 ]]; then
  (
    cd frontend
    [[ node_modules/.package-lock.json -nt package-lock.json ]] || npm ci --no-audit --no-fund
    npm run build
  )
fi
rm -rf build/classes
mkdir -p build/classes
mapfile -t sources < <(find src/main/java -name '*.java' -type f)
"${JAVA_HOME:+$JAVA_HOME/bin/}javac" --release 21 -cp 'deps/gson-2.13.2.jar:deps/algoquant-3.3.2.jar' -d build/classes "${sources[@]}" deps/algoquant-source/*.java
cp -R src/main/resources/. build/classes/
mkdir -p build/classes/web build/classes/docs
cp -R frontend/dist/. build/classes/web/
cp docs/*.html docs/wiki.css build/classes/docs/
