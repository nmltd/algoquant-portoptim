#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/build.sh
(cd frontend && npm test)
mkdir -p build/test-classes
classpath='build/classes:deps/gson-2.13.2.jar:deps/algoquant-3.3.2.jar'
mapfile -t tests < <(find src/test/java -name '*.java' -type f)
"${JAVA_HOME:+$JAVA_HOME/bin/}javac" --release 21 -cp "$classpath" -d build/test-classes "${tests[@]}"
"${JAVA_HOME:+$JAVA_HOME/bin/}java" -Dlogback.configurationFile=build/classes/portoptim-logback.xml \
  -cp "${NM_LICENSE_DIR:-license}:build/test-classes:$classpath" tech.nmfin.portoptim.CoinbaseHistoryConcurrencyTest
"${JAVA_HOME:+$JAVA_HOME/bin/}java" -cp "build/test-classes:$classpath" tech.nmfin.portoptim.PriceTableTest
"${JAVA_HOME:+$JAVA_HOME/bin/}java" -Dlogback.configurationFile=build/classes/portoptim-logback.xml \
  -cp "${NM_LICENSE_DIR:-license}:build/test-classes:$classpath" tech.nmfin.portoptim.RunningMarkowitzTest
"${JAVA_HOME:+$JAVA_HOME/bin/}java" -Dlogback.configurationFile=build/classes/portoptim-logback.xml \
  -cp "${NM_LICENSE_DIR:-license}:build/test-classes:$classpath" tech.nmfin.portoptim.SocpMarkowitzTest
