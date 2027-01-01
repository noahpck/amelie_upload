#!/bin/sh
# What the Mac app runs: app.sh start <path to node> | busy | stop
cd "$(dirname "$0")/.." || exit 1
url="http://localhost:${PORT:-3000}"

running() {
  # Check the command too, because an old number may now belong to another program.
  pid=$(cat data/app.pid 2>/dev/null) && ps -p "$pid" -o command= | grep -q 'server\.js'
}
answers() { curl -sf -m 5 -o /dev/null "$url/accounts"; }

case $1 in
start)
  if ! answers; then
    if [ ! -f .env ]; then
      echo "The .env file with your keys is missing from $PWD. See step 4 in the README." >&2
      exit 1
    fi
    mkdir -p -m 700 data
    "$2" --env-file=.env server.js </dev/null >data/app.log 2>&1 &
    echo $! >data/app.pid
    # Keeps the Mac awake for as long as the server runs.
    caffeinate -i -w $! </dev/null >/dev/null 2>&1 &
    tries=0
    until answers; do
      tries=$((tries + 1))
      if [ $tries -ge 40 ] || ! running; then
        echo "The uploader could not start." >&2
        tail -n 12 data/app.log >&2
        exit 1
      fi
      sleep 0.25
    done
  fi
  open "$url"
  ;;
busy) running && grep -qs '"status": "publishing"' data/posts/*.json ;;
stop) if running; then kill "$pid"; fi ;;
esac
