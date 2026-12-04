#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p deps
if [[ ! -f deps/algoquant-3.3.2.jar ]]; then
  gh release download v3.3.2 -R nmltd/algoquant -p algoquant-3.3.2.jar -D deps
fi
if [[ ! -f deps/gson-2.13.2.jar ]]; then
  curl -fsSL https://repo.maven.apache.org/maven2/com/google/code/gson/gson/2.13.2/gson-2.13.2.jar -o deps/gson-2.13.2.jar
fi
# Compile this addition from AlgoQuant until it is included in a published distribution.
coinbase_source=deps/CoinbaseDailyCloseDownloader.java
if [[ ! -f "$coinbase_source" ]]; then
  download=$(mktemp deps/coinbase.XXXXXX)
  trap 'rm -f "$download"' EXIT
  gh api -H 'Accept: application/vnd.github.raw+json' \
    'repos/nmltd/algoquant/contents/core/src/main/java/tech/nmfin/algoquant/data/historicaldata/coinbase/CoinbaseDailyCloseDownloader.java?ref=9db3b899a33a8d378430849556378478c106a243' > "$download"
  mv "$download" "$coinbase_source"
fi
(cd deps && sha256sum -c ../scripts/dependencies.sha256)
