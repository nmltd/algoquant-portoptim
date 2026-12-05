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
# Compile the cache patch against the released solver until a new distribution includes it.
algoquant_revision=ccf9d0ee0416be7dcc0a48ff150b834f71371759
source_root=core/src/main/java/tech/nmfin/algoquant
mkdir -p deps/algoquant-source
for source in data/historicaldata/coinbase/CoinbaseDailyCloseDownloader.java \
              data/historicaldata/DiskCachedEODFactory.java \
              execution/datatype/product/stock/Exchange.java; do
  destination="deps/algoquant-source/${source##*/}"
  if [[ ! -f "$destination" ]]; then
    download=$(mktemp deps/algoquant-source/download.XXXXXX)
    trap 'rm -f "$download"' EXIT
    gh api -H 'Accept: application/vnd.github.raw+json' \
      "repos/nmltd/algoquant/contents/$source_root/$source?ref=$algoquant_revision" > "$download"
    mv "$download" "$destination"
  fi
done
(cd deps && sha256sum -c ../scripts/dependencies.sha256)
