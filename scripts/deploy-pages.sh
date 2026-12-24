#!/usr/bin/env bash
# 发布静态站到 GitHub Pages：构建 dist/ → 推到 Liu233jh/nebula-daily 的 gh-pages 分支
# 需要先 gh auth login（或已配置可推送的 git 凭据）。可选 PUBLIC_API_BASE=https://xxx 指向真实后端。
set -euo pipefail
cd "$(dirname "$0")/.."
REMOTE="${PAGES_REMOTE:-git@github.com:Liu233jh/nebula-daily.git}"
npm run build:static
TMP=$(mktemp -d)
cp -r dist/. "$TMP"/
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="Liu233jh" -c user.email="liu233jh@users.noreply.github.com" commit -q -m "deploy: static snapshot $(date +%F)"
git remote add origin "$REMOTE"
git push -q --force origin gh-pages
echo "已推送到 $REMOTE 的 gh-pages 分支"
