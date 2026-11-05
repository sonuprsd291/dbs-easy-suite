#!/bin/bash
# Gives this server read-only access to the private GitHub repo (needed for updates). Run once from the CRM folder:
#   bash scripts/setup-deploy-key.sh
# It creates ~/.ssh/deploy_smb_crm if missing, tells git to use it for THIS folder only, and tests the connection.
set -e
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
KEY="$HOME/.ssh/deploy_smb_crm"
mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"
if [ ! -f "$KEY" ]; then
  ssh-keygen -t ed25519 -N "" -C "crm-deploy@$(hostname)" -f "$KEY" -q
  echo "Created a new key."
fi
grep -q "^github.com " "$HOME/.ssh/known_hosts" 2>/dev/null || ssh-keyscan -t ed25519,rsa github.com >> "$HOME/.ssh/known_hosts" 2>/dev/null

# Git only tries default key names on its own, so point this repo at the key explicitly
git config core.sshCommand "ssh -i $KEY -o IdentitiesOnly=yes"

out="$(ssh -i "$KEY" -o IdentitiesOnly=yes -T git@github.com 2>&1 || true)"
if echo "$out" | grep -q "successfully authenticated"; then
  echo "Connected to GitHub. Updates will work."
else
  echo
  echo "GitHub does not know this key yet. Add it as a read-only deploy key:"
  echo "  GitHub repo → Settings → Deploy keys → Add deploy key (leave 'Allow write access' off), paste:"
  echo
  cat "$KEY.pub"
  echo
  echo "Then run this script again to check."
  exit 1
fi
