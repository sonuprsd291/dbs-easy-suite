#!/bin/bash
# Gives this server read-only access to the private GitHub repo (needed for the Update button). Run once, as the
# user that owns this folder (root on most servers), from the app folder:
#   bash scripts/setup-deploy-key.sh
# It creates a key just for this folder (~/.ssh/deploy_<folder>), so several apps on one server each have their own
# (GitHub accepts a deploy key on one repo only), points git at it for THIS folder only, switches the GitHub remote
# to SSH and tests the connection.
set -e
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
NAME="$(basename "$ROOT" | tr -c "A-Za-z0-9_\n-" "_")"
KEY="$HOME/.ssh/deploy_${NAME}"
# Older installs of the CRM used this name; keep using it there
[ "$NAME" = smb-crm ] && [ -f "$HOME/.ssh/deploy_smb_crm" ] && KEY="$HOME/.ssh/deploy_smb_crm"
mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
if [ ! -f "$KEY" ]; then
  ssh-keygen -t ed25519 -N "" -C "${NAME}-deploy@$(hostname)" -f "$KEY" -q
  echo "Created a new key."
fi
grep -q "^github.com " "$HOME/.ssh/known_hosts" 2>/dev/null || ssh-keyscan -t ed25519,rsa github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null

# Git only tries default key names on its own, so point this repo at the key explicitly
git config core.sshCommand "ssh -i $KEY -o IdentitiesOnly=yes"

# Deploy keys work over SSH only: https://github.com/owner/repo(.git) → git@github.com:owner/repo.git
url="$(git remote get-url origin 2>/dev/null || true)"
if [[ "$url" =~ ^https://([^@/]+@)?github\.com/([^/]+)/([^/]+)$ ]]; then
  repo="${BASH_REMATCH[3]%.git}"
  git remote set-url origin "git@github.com:${BASH_REMATCH[2]}/${repo}.git"
  echo "GitHub remote switched to SSH: $(git remote get-url origin)"
fi
REPO_PATH="$(git remote get-url origin | sed -E 's#^git@github.com:##; s#\.git$##')"

out="$(ssh -i "$KEY" -o IdentitiesOnly=yes -T git@github.com 2>&1 || true)"
if echo "$out" | grep -q "successfully authenticated" && git ls-remote -q origin HEAD >/dev/null 2>&1; then
  echo "Connected to GitHub ($REPO_PATH). Updates will work."
else
  echo
  echo "GitHub does not know this key yet. Add it as a read-only deploy key:"
  echo "  https://github.com/$REPO_PATH/settings/keys/new"
  echo "  Title: $(hostname) $NAME   ·   leave 'Allow write access' off   ·   Key:"
  echo
  cat "$KEY.pub"
  echo
  echo "Then run this script again to check."
  exit 1
fi
