#!/bin/zsh
# Double-click to launch Stage 12 locally on this Mac.
set -eu
cd -- "${0:A:h}"
export PATH="$HOME/.local/stage12-node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null; then
  printf '%s\n' 'Install Node.js 22.14 or later from nodejs.org, then launch again.'
  exit 1
fi
if [[ ! -x node_modules/.bin/vite || ! -x node_modules/.bin/wrangler ]]; then
  npm ci
fi
if curl -fsS --max-time 2 http://127.0.0.1:5173/ 2>/dev/null | grep -q '<title>Stage 12'; then
  open http://127.0.0.1:5173/
  if curl -fsS --max-time 2 http://localhost:8787/health 2>/dev/null | grep -q 'Stage 12'; then
    exit 0
  fi
  exec npm run rooms
fi
if ! curl -fsS --max-time 2 http://localhost:8787/health 2>/dev/null | grep -q 'Stage 12'; then
  node tools/pack.mjs rooms
  ./node_modules/.bin/wrangler dev --port 8787 &
  room_pid=$!
  trap 'kill -TERM "$room_pid" 2>/dev/null || true' EXIT
fi
npm run dev -- --host 127.0.0.1 --strictPort --open
