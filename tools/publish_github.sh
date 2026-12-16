#!/bin/bash
# 一键发布到 GitHub：建仓库、push main、创建 Release 并上传成片。
# 令牌来源：$GITHUB_TOKEN / $GH_TOKEN，或已登录的 `gh auth token`。
# 用法：./tools/publish_github.sh [--dry-run] [--repo NAME] [--tag v1.0.0]
set -euo pipefail
exec python3 "$(cd "$(dirname "$0")" && pwd)/publish_github.py" "$@"
