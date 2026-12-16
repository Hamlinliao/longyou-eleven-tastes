# 发布到 GitHub · Publishing

**当前状态：已发布** — 仓库 <https://github.com/Hamlinliao/longyou-eleven-tastes>，`v1.0.0` Release 与成片 `longyou-eleven-tastes-demo-bgm.mp4` 已上传，CI 构建通过。

本文档保留为**后续版本 / 重新发布**的操作说明。首次发布即通过下方「一键脚本」完成（GitHub CLI 设备码授权 → 自动建库、push、Release、上传成片）。

---

## 方式 A · 一键脚本（推荐）

脚本会：创建公开仓库 → 设置 topics → push `main` → 创建 `v1.0.0` Release → 上传成片 `longyou-eleven-tastes-demo-bgm.mp4`（若存在）。

### 1. 准备令牌

任选一种：

- **GitHub CLI（推荐）**：
  ```bash
  brew install gh
  gh auth login          # GitHub.com → HTTPS → Login with a web browser
  ./tools/publish_github.sh --dry-run   # 先看计划（不联网、不写入）
  ./tools/publish_github.sh --tag v1.0.1
  ```
  `gh auth token` 会被脚本自动读取，无需手动复制。

- **Personal Access Token**：
  在 <https://github.com/settings/tokens> 新建 token（Classic 勾选 `repo` + `workflow`；Fine-grained 需给目标账号 *Administration: Read and write*、*Contents: Read and write*、*Workflows: Read and write*）。
  ```bash
  GITHUB_TOKEN=ghp_xxx ./tools/publish_github.sh --dry-run
  GITHUB_TOKEN=ghp_xxx ./tools/publish_github.sh
  ```

> `workflow` 权限是必须的：仓库包含 `.github/workflows/build.yml`；缺少时 GitHub 会拒绝推送该文件。

### 2. 自定义参数

```bash
./tools/publish_github.sh \
  --repo longyou-eleven-tastes \
  --visibility public \
  --tag v1.0.0 \
  --video ../龙游十一味-BGM纯享剪辑.mp4 \
  --asset-name longyou-eleven-tastes-demo-bgm.mp4
```

脚本不会强制覆盖已有仓库：如果同名仓库已存在且属于你，会尝试普通 push；push 失败会保留现状并给出提示。  
令牌只通过环境变量传给 `git`/`curl`，不会写入 `.git/config` 或仓库文件。  
对已存在的 tag，脚本会复用现有 Release，并跳过已上传的同名附件；发布新版本时请用 `--tag vX.Y.Z`。

### 3. 脚本会得到什么

- `https://github.com/<you>/longyou-eleven-tastes`（public）
- `https://github.com/<you>/longyou-eleven-tastes/releases/tag/v1.0.0`，附件 `longyou-eleven-tastes-demo-bgm.mp4`
- GitHub Actions 自动运行 `build` workflow（Node 22 / `npm ci` / `npm run build`）

---

## 方式 B · 手动上传

1. 在 <https://github.com/new> 新建 **Public** 仓库 `longyou-eleven-tastes`，**不要**勾选 README / .gitignore / License（避免与本地首次提交冲突）。
2. 在本目录执行：
   ```bash
   git remote add origin https://github.com/<you>/longyou-eleven-tastes.git
   git push -u origin main
   ```
   （若尚未登录 GitHub，macOS 会提示使用浏览器登录或粘贴 token。）
3. 进入仓库 **Releases → Draft a new release**：
   - Tag：`v1.0.0`；Title：`龙游十一味 · A Taste of Longyou — v1.0.0`
   - 说明文案可直接粘贴 [`docs/release-notes-v1.0.0.md`](release-notes-v1.0.0.md)
   - 附件上传仓库上级目录的 `龙游十一味-BGM纯享剪辑.mp4`，建议命名为 `longyou-eleven-tastes-demo-bgm.mp4`（约 40MB）
4. 发布后，README 中的 `../../releases` 相对链接会指向仓库 Releases 页。

---

## 推送前检查

```bash
git status --short          # 应为空（除已忽略文件）
git log --oneline -1        # 初始提交
npm ci && npm run build     # 本地构建验证
git ls-files | wc -l        # ≈ 85 个文件；raw 原图 + 配乐母带已包含
du -sh .git                 # 仓库体积约 60MB 量级
```

## 常见问题

- **没有 `gh` 或不想装**：用 Personal Access Token 方式，或手动上传（方式 B）。
- **设备码授权总失败**：设备码 15 分钟有效；必须打开 <https://github.com/login/device> 输入代码，并在下一页点 **Authorize github**。也可以直接用 Token。
- **push 被拒绝（workflow）**：给 token 加 `workflow` scope，或先删除 `.github/workflows/build.yml` 再推送（不推荐）。
- **大文件**：成片 40MB 不进入 git 历史，只作为 Release 附件；仓库内最大文件为 20MB 的配乐 WAV 母带，低于 GitHub 100MB 限制。
- **Git 提交署名**：当前初始提交署名为 `Longyou Eleven Tastes <longyou-eleven-tastes@users.noreply.github.com>`。若想改成自己的名字/邮箱，可在推送前执行：
  ```bash
  git config user.name "YOUR NAME" && git config user.email "YOUR EMAIL"
  git commit --amend --reset-author --no-edit
  ```
