#!/usr/bin/env bash
# Runs ON the VM (copied there by deploy/vm/deploy.sh). Usage: bash remote-setup.sh <git-sha>
set -euo pipefail
SHA="${1:?git sha}"
DIR="$HOME/tinderbox"
REPO="https://github.com/RohanGlitched/tinderbox.git"
DROP=/tmp/tinderbox-drop
if [ ! -d "$DIR/.git" ]; then git clone --quiet "$REPO" "$DIR"; fi
cd "$DIR"
git fetch --quiet origin
git checkout --quiet --force "$SHA"
npm ci --no-audit --no-fund --loglevel=error --omit=dev --ignore-scripts
# tsx is a devDependency; the worker needs it
npm install --no-save --no-audit --no-fund --loglevel=error tsx@4.20.5 typescript@5.9.2 >/dev/null
if [ -f "$DROP/env" ]; then install -m 600 "$DROP/env" "$DIR/.env.local"; fi
if [ -f "$DROP/keys.tgz" ]; then mkdir -p "$HOME/.config/long-tail/tinderbox" && chmod 700 "$HOME/.config/long-tail" "$HOME/.config/long-tail/tinderbox" && tar -xzf "$DROP/keys.tgz" -C "$HOME/.config/long-tail/tinderbox" && chmod -R go-rwx "$HOME/.config/long-tail"; fi
if [ -f "$DROP/cache.tgz" ] && [ ! -d "$DIR/data/cache" ]; then mkdir -p "$DIR/data" && tar -xzf "$DROP/cache.tgz" -C "$DIR/data"; fi
sed -e "s#__USER__#$(whoami)#g" -e "s#__DIR__#$DIR#g" "$DROP/tinderbox-worker.service" | sudo tee /etc/systemd/system/tinderbox-worker.service >/dev/null
find "$DROP" -type f -delete 2>/dev/null || true
sudo systemctl daemon-reload
sudo systemctl enable --quiet tinderbox-worker
sudo systemctl restart tinderbox-worker
sleep 10
systemctl --no-pager --lines=0 status tinderbox-worker | head -5
journalctl -u tinderbox-worker --no-pager -n 20 -o cat
