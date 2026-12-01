#!/usr/bin/env bash
# 本地开发启动：php -S 内置服务器
# 用法：./serve.sh [端口]
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8765}"
echo "鸡尾酒配方库 → http://127.0.0.1:${PORT}/"
exec php -S "127.0.0.1:${PORT}" -t public public/router.php
