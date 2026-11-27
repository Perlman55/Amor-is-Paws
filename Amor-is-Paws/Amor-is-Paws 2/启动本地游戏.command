#!/bin/sh
set -eu
cd "$(dirname "$0")"

node_bin=$(command -v node || true)
if [ -z "$node_bin" ] || ! "$node_bin" -e 'process.exit(process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  node_bin='/Applications/ChatGPT.app/Contents/Resources/node'
fi
if [ ! -x "$node_bin" ] || ! "$node_bin" -e 'process.exit(process.versions.node.split(".")[0] >= 22 ? 0 : 1)'; then
  printf '请先安装 Node.js 22 或更新版本，然后重新打开这个启动器。\n' >&2
  exit 1
fi

printf '启动后请在浏览器打开 http://127.0.0.1:4173 。保持这个窗口打开，游戏房间才能继续使用。\n'
exec "$node_bin" server.mjs
