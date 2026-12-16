# 龙游十一味 · A Taste of Longyou — v1.0.0

> 人生一味，龙游很美味。

首个公开版本：一个用 **Vite + 原生 JavaScript + GSAP + Web Audio** 写成的江南风物食图 —— 11 款手绘龙游风味沿八卦圆环入场，每一味有独立的色、香、味、声；终章会真实咬下一口，再回到圆环说一句 *A Taste of Love · LONGYOU · ZHEJIANG*。

## 成片（本 Release 附件）

- **`longyou-eleven-tastes-demo-bgm.mp4`**：79.90s 录屏成片，2560×1608 / 60fps / H.264 High@5.1 / AAC 256k 48kHz / faststart / ≈40MB。
- 仅配乐《龙游拾味》，无环境音与食音；保留 0–79.90s，从终章回到首页后结束（剪去尾部黑屏与重复首页）。
- 配乐自 11.2s 主旋律起播，0.9s 淡入、2.2s 淡出；−15.0 LUFS，真峰值 −6.0 dBFS。

## 亮点

- **入场**：空白燕麦色纸面，轻触后墨线画出八卦圆环，十一味依次落位。
- **首页**：手绘水彩食物沿圆环排布，悬停/触摸有各自的气、屑、光、涟漪与油光。
- **单品**：3:2 固定镜头、局部动态、逐拍同步的 ASMR 事件。
- **声音**：三轨独立（配乐 / 环境 / 食音）+ 总音量 + 静音 + 三轨混音面板；配乐开场与终章放大、单品压低，全程不断轨。
  - 原创配乐《龙游拾味》：64 BPM、D 大调五声、30 小节 / 113.13s；竹笛/箫、二胡、古筝/琵琶、暖弦乐、软钢琴与轻手鼓；本地 M4A 主用 + MP3 回退。
  - 环境音：江南冬雨、远鸟、远处厨房（10%）；食音：11 套独立底噪 + 30 余种 Web Audio 合成事件。
  - 无环境/食音采样、无卡通音效、无人声旁白；未使用任何现成影视配乐。
- **终章**：随机 4–5 味品尝；真实不规则咬痕 + 内馅 + 碎屑/回弹；汤水/晶冻用瓷勺舀取；11 味归环；结尾可「再看一遍 / 回到食图」。
- **适配**：桌面 1440×900、平板 768×1024、手机 390×844 / 375×667；`prefers-reduced-motion`；键盘 `←` `→` `Space` `M` `Esc` `Enter`。

## 技术

- 纯静态：无后端、无运行时外链；字体、精灵、纸纹、配乐全部本地。
- 源码：`src/`（约 570KB）、`public/`（约 13MB）、`tools/` 素材/配乐/视频管线。
- 复现构建：`npm ci && npm run build`（Node 20.19+ / 22+；本机 Node 24）。
- 重新生成素材：`tools/README-assets.md`；重新合成配乐：`tools/audio/compose_bgm.py`（约 2.4 分钟）；复现成片：`tools/video/make_demo_edit.sh`。
- GitHub Actions 自动构建（`.github/workflows/build.yml`）。

## 许可

- 代码、手绘素材、原创配乐、文案与截图：**MIT License**（见 `LICENSE`）。
- 字体（Zhi Mang Xing / Cormorant Garamond / Noto Serif SC）：SIL Open Font License 1.1（`docs/licenses/`）。
- 第三方依赖归各自作者所有。

## 致谢

感谢每一位愿意慢下来、点开一张纸面的人。  
如果这些味道让你想起了家乡，欢迎点一个 Star ⭐，或提 Issue 聊聊你的龙游记忆。
