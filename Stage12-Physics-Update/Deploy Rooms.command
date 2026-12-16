#!/bin/zsh
# Run once after uploading the matching game to GitHub.
set -eu
here="${0:A:h}"
cd -- "$here/../Stage12"
export PATH="$HOME/.local/stage12-node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
for file in server/room.ts src/{vehicle,powertrain,sim,wire}.ts; do
  if ! cmp -s "$file" "$here/Stage12-GitHub/$file"; then
    echo "The game in $PWD and this update differ in $file. Use the matching project to deploy."
    exit 1
  fi
done
if [[ ! -x node_modules/.bin/wrangler ]]; then
  npm ci
fi
echo "Checking Stage 12 before publishing stage12-rooms on Cloudflare…"
npm test
npm run deploy:rooms -- --keep-vars
echo "Cloudflare deployment complete. Refresh the game on all devices."
