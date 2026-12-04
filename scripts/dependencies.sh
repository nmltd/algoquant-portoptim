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
(cd deps && sha256sum -c ../scripts/dependencies.sha256)
