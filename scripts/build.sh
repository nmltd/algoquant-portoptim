#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build/classes
mapfile -t sources < <(find src/main/java -name '*.java' -type f)
"${JAVA_HOME:+$JAVA_HOME/bin/}javac" --release 21 -cp 'deps/gson-2.13.2.jar:deps/algoquant-3.3.2.jar' -d build/classes "${sources[@]}" deps/CoinbaseDailyCloseDownloader.java
cp -R src/main/resources/. build/classes/
mkdir -p build/classes/docs
cp docs/*.html docs/wiki.css build/classes/docs/
