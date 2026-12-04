#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
exec "${JAVA_HOME:+$JAVA_HOME/bin/}java" -cp "${NM_LICENSE_DIR:-license}:build/classes:deps/gson-2.13.2.jar:deps/algoquant-3.3.2.jar" tech.nmfin.portoptim.App
