#!/usr/bin/env bash
# Samples the macOS runner's load through the iOS job of the mobile-e2e workflow (#1326), from before the simulator
# boots until the run is done (<stop file> exists): every HOST_LOAD_INTERVAL seconds (10), its time, the system's free
# memory, then `top`'s load, CPU, memory, swap and disk figures and its busiest processes. Kept with the job's results,
# beside Maestro's logs: a flow that waited in vain can be read against what the machine was doing meanwhile.
#
#   bash apps/mobile/maestro/ci/host-load.sh <log> <stop file>
set -uo pipefail
log="${1:?usage: host-load.sh <log> <stop file>}"
stop="${2:?usage: host-load.sh <log> <stop file>}"
interval="${HOST_LOAD_INTERVAL:-10}"
mkdir -p "$(dirname "$log")"
while true; do
  {
    echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    memory_pressure -Q 2>&1 | grep -i "free percentage"
    # Two samples a second apart: the first one's CPU figures are since boot, the second's over that second.
    top -l 2 -s 1 -n 15 -o cpu -stats pid,command,cpu,mem,rsize,state 2>&1 | awk '/^Processes:/ { n++ } n == 2'
  } >> "$log"
  [ -e "$stop" ] && exit 0
  sleep "$interval"
done
