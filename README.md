# 龙游十一味 · A Taste of Longyou

[![build](https://github.com/Hamlinliao/longyou-eleven-tastes/actions/workflows/build.yml/badge.svg)](https://github.com/Hamlinliao/longyou-eleven-tastes/actions/workflows/build.yml) [![license: MIT](https://img.shields.io/badge/license-MIT-17130f.svg)](LICENSE)

> 人生一味，龙游很美味。
> 一场江南冬雨里的手绘风物食图 —— 十一款龙游风味，沿八卦圆环次第入场，每一味都有独立的色、香、味、声。
**一个写给江南与家乡风味的互动作品**：11 张手绘水彩食物、可交互八卦食图、11 套独立动态与 ASMR、原创配乐《龙游拾味》与三轨混音、以及会真实咬下一口的终章。  
**Vite + 原生 JavaScript + GSAP + Web Audio**，无 React、无 UI 框架、无图片/音频/字体 CDN；克隆后断网也能完整运行。

再线体验：https://longyou-eleven-tastes.surge.sh/

<p>
  <img src="docs/screenshots/01-home.jpg" alt="首页 · 龙游十一味八卦图" width="100%" />
</p>

## 演示与成片

- **录屏成片（79.9s · BGM 纯享版）**：见 [Releases](https://github.com/Hamlinliao/longyou-eleven-tastes/releases) 中的 `longyou-eleven-tastes-demo-bgm.mp4`（2560×1608 / 60fps / H.264 / AAC；仅配乐，无环境音与食音；止于回到首页）。本地成片位于仓库上级目录 `../龙游十一味-BGM纯享剪辑.mp4`。
- **页面实机截图**：见下方与 [`docs/screenshots/`](docs/screenshots/)。
- **本地体验**：`npm install && npm run dev`，打开终端提示的本地地址（见「运行」）。

> 建议使用桌面 Chrome / Safari / Edge；支持 390×844 手机与 768×1024 平板。
> 首次进入是一张近乎空白的暖白燕麦色纸面，轻触纸面（或按 Enter）后，原创东方配乐、冬雨、远鸟与灶台声起，十一味依次入场。
> 声音严格在首次主动交互后启动；右上角可静音、调节总音量，点「三轨混音」可独立调节配乐 / 环境 / 食音三轨。

### English Overview

**Longyou Eleven Tastes** is an immersive, hand-painted web experience for eleven dishes from Longyou, Zhejiang. Enter through a blank sheet of warm oatmeal paper; eleven watercolour dishes arrive one by one along a bagua ring, each with its own hover micro-animation, 3:2 single-dish scene, bespoke procedural ASMR bed and trigger-synchronised sound effects. An original 113-second score, *Longyou, Eleven Tastes* (64 BPM, D major pentatonic), plays throughout with adaptive levels and a three-track mixer (BGM / Ambience / Food SFX). The finale lets random dishes take real bites or spoonfuls — with crumbs, fillings, steam and a rhythmic food-sound montage — before returning to the ring for “A Taste of Love · LONGYOU · ZHEJIANG”.

```bash
npm install && npm run dev   # Node 20.19+ / 22+ (tested on Node 24)
```

## 体验路径

### 1 · 入场 · 空白燕麦色纸面

初始仅有一枚朱砂小印与「轻触纸面 / 听一场江南冬雨」。点击后，纸面不换景，环境声起，轨道以墨线缓缓画出，十一款手绘食物自圆周上方依次落入属于自己的位置：轻微弹跳、回弹、旋转与柔和缩放，不是廉价卡通弹跳。落位后食物轻轻浮动，中央浮现：

> 人生一味，龙游很美味
> *A Taste of Longyou*

进入过程中，每款食物落位即可悬停/点击，不必等整环走完。

### 2 · 首页 · 龙游十一味八卦图

- 十一款食物沿圆形轨道排列；背景有细墨轨道、八方卦象、断续枯笔圆相与暖白水彩纸肌理。
- 悬停/聚焦（触屏为按下）：该味轻微放大、浮起，墨环与柔光展开，并按食材触发对应微动画：热气、酥屑、清光、涟漪、油光、香气微粒；同时发出极轻的纸面/气息反馈音。
- 点击进入单品沉浸展示；名称始终是独立文字图层，不随食物缩放、旋转或漂浮。
- 中央文案、英文斜体、轻提示与左右竖排小题，共同构成留白中的东方秩序。

![单品 · 烤饼](docs/screenshots/02-detail-kaobing.jpg)

### 3 · 单品 · 3:2 固定镜头沉浸展示

- 画面为 3:2 横版构图，食物主体居中，约占五成视觉空间，四周大量留白。
- 背景与纸纹在全过程保持一致，不换景、不闪白、不黑屏；切换食物时只做柔和的淡入与场景交接。
- 固定镜头，只让食物局部「活」起来。十一款各有独立动态与 ASMR 声音，动作与声音逐拍同步：

| # | 中文名 | 英文名 | 局部动态 | 主要 ASMR 质感 |
|---|--------|--------|----------|----------------|
| 01 | 烤饼 | Longyou Baked Flatbread | 辣油珠鼓起、坠落；芝麻/酥屑滚落；热气卷起；金色油光缓扫 | 滋滋烘烤、红油轻爆、薄脆外皮清脆断裂、酥屑、热气 |
| 02 | 肉圆 | Steamed Pork Meatballs | 竹笼热气翻滚、肉圆油润高光、蒸汽团轻涌、细肉屑 | 软糯噗叽、湿润黏糯的咀嚼声、竹笼蒸汽、低 simmer、气泡 |
| 03 | 鸭头 | Braised Duck Heads | 陈卤胶质高光缓扫、姜辛香气微粒、热气与卤汁小泡、凑近深嗅的香气汇聚 | 卤汁轻晃、凑近深吸香气、慢煨气泡、胶质、热气 |
| 04 | 发糕 | Longyou Steamed Rice Cake | 米糕手指轻戳般回弹、热气、细屑与米香微尘 | 手指戳入松软发糕的轻微噗声、细密气孔挤压、蒸汽、细屑 |
| 05 | 葱花肉 | Crispy Scallion Pork Fritters | 酥壳光感、碎屑蹦落、葱粒轻颤、热气与细脆油星 | 密集滋啦油炸、一口接一口的酥脆咔嚓、碎屑、热气 |
| 06 | 糊 | Savory Rice-Paste Soup | 勺尖琥珀色浓汤滴落、落入碗中荡开涟漪、绵长热气、葱花与油星 | 温热薄糊的呼噜吸食、浓汤滴落、咕嘟、舀勺、热气 |
| 07 | dua肠 | Sticky Rice Sausage | 油亮肠衣光泽缓移、切口微微糯弹、热气与糯米粒微光 | 咬破肠衣的咔嚓、黏糯咀嚼、软糯回弹、轻煎、热气 |
| 08 | 清朝馄饨 | Qing Dynasty Wontons | 清汤涟漪、热气、勺沿轻碰、葱花浮沉、馄饨轻浮 | 清汤咕嘟冒泡、连续气泡破裂、瓷勺轻碰、轻轻吸食、清响 |
| 09 | 葱花馒头 | Scallion-Stuffed Steamed Buns | 暄软面皮轻轻回弹、葱肉馅粒颤动、热气与面粉微粒 | 葱肉笋干翻炒、馒头柔软落下的噗噗声、软弹、蒸汽、细屑 |
| 10 | 油墩子 | Fried Radish Fritters | 热油细泡、金壳闪光、萝卜丝/辣酱碎屑、热气与滴油 | 热油翻滚、戳破脆壳、辣椒酱挤入、油炸、酥脆、滴油 |
| 11 | 水晶糕 | Crystal Jelly | 有重量感的水晶糕弹性晃动、薄荷轻颤、冰晶清光、冷雾 | 水润柔软 QQ 啵唧、水晶糕回弹、冰晶清响、轻落 |

> 您提供的音效表包含「卤猪蹄」，但按 2026-12-15 的确认已从「龙游十一味」移除（现为 11 款）。因此未加入卤猪蹄画面与独立音效；其「浓稠卤汁滴落 / 肉冻胶质软弹」质感目前由鸭头卤汁轻晃、糊的浓汤滴落与肉圆软糯回弹部分承担。若日后补回卤猪蹄手绘原图，可在 `dishes.js` 增加一款并复用现有 `slosh / squeeze / pillow / land` 音色。

> 名称与英文译名严格沿用提供的文字截图：鸭头、发糕、dua肠、糊、清朝馄饨、葱花肉、油墩子、肉圆、葱花馒头、水晶糕、烤饼；英文分别为 Braised Duck Heads、Longyou Steamed Rice Cake、Sticky Rice Sausage、Savory Rice-Paste Soup、Qing Dynasty Wontons、Crispy Scallion Pork Fritters、Fried Radish Fritters、Steamed Pork Meatballs、Scallion-Stuffed Steamed Buns、Crystal Jelly、Longyou Baked Flatbread。

### 4 · 终章 · A Taste of Love

十一款食物从画面各处轻弹入场（带重量感与落影），随机选 4–5 味进行品尝：

- **咬下一口**：真实挖去不规则缺口，露出对应内馅（肉馅、葱粒、糯米、萝卜丝、气孔米糕等）与酥壳边缘；碎屑/馅粒滚落，食物有短促回弹。酥脆者触发咔嚓声，软糯者触发轻柔咀嚼，肉食者触发撕咬与咀嚼，粘糯者触发糯弹与轻咂声。
- **舀取与吸食**：汤水/水晶糕类以瓷勺探入、舀起、送入口中，配合汤面涟漪、汤汁滴落、热气、舀勺声与轻轻吸食声，不套用咬痕。
- 最后所有食物沿弧线缓缓回归八卦圆环，咬痕在归途中恢复为完整原图，轻微浮动。中央浮现：

> *A Taste of Love*
> LONGYOU · ZHEJIANG

朱砂小印、细线、留白；底部可「再看一遍」或「回到食图」。右上角可随时「跳过」。

![终章 · 品尝中的一口](docs/screenshots/04-finale-bite.jpg)
![终章 · A Taste of Love](docs/screenshots/03-finale-end.jpg)

### 5 · 声音系统 · 三轨混音

整体采用**三条独立音轨**：**配乐 BGM / 环境 Ambience / 食音 Food SFX**；另有总音量与全局静音。全部本地资源，无外链、无人声旁白、无夸张卡通音效。

| 音轨 | 内容 | 默认比例 | 行为 |
|------|------|----------|------|
| 配乐 BGM | 本地原创配乐《龙游拾味》`public/assets/audio/bgm-longyou.m4a`（另附 MP3 回退）：64 BPM、D 大调五声、113.13 秒 / 30 小节、竹笛/箫、二胡、古筝/琵琶、暖弦乐、软钢琴与轻手鼓；《舌尖上的中国》式美食纪录片气质，旋律原创，不采样任何现成配乐；母带 −14.0 dBFS RMS / −11.1 LUFS | **20%** | 全程连续循环；**首尾放大**：开场与终章自动升到约 30%，**点击单品时压到约 10%**；切换用 0.9–2.0 秒平滑淡变；从主旋律段（11.2s）起播，避免开头过轻；全视图同一播放源，不断轨 |
| 环境 Ambience | 极轻江南冬雨（多层滤波噪声 + 强度起伏 + 檐滴）、远鸟（稀疏随机声像）、远处厨房（低暖环境、偶发瓷器/水汽） | **10%** | 首次交互后持续；在配乐与食音之间做底色；实测比最轻的菜品底噪低约 10–12 dB |
| 食音 Food SFX | 11 套独立 ASMR 底噪 + 事件音（咬下、咔嚓、啵唧、噗叽、吸食、滴落、气泡、勺碰、回弹、咀嚼、嗅闻、翻炒、挤酱、落位等）；全部 Web Audio 实时合成 | **72%** | 单品为主角；终章形成有节奏的“落位 → 咬/吸 → 碎屑/咀嚼/回弹”美食声音蒙太奇 |

- 右上角：扬声器按钮（全局静音）、总音量细滑杆、混音按钮（打开三轨滑杆，并显示实时百分比）。`M` 快捷静音；`Esc` 先收起混音面板。
- 自适应声场：入场/首页/单品/终章自动切换配乐比例；状态切换不中断 BGM，不会闪断或重启。
- 动作同步：食物在首页与终章落位时触发柔和落位音；单品场景按视觉节拍触发对应声音（油滴坠落即滴落声、气泡冒出即咕嘟、酥壳闪动即咔嚓、勺尖滴落即 plop、香气聚拢即轻嗅、切口轻压即肠衣轻响等）；终章落位、咬下、酥裂、碎屑、咀嚼、吸食、回弹逐拍对应。
- 音量与淡变：三条轨各自独立平滑调节；静音/取消静音 30ms 平滑；切换视图 0.9–2.0 秒淡变；环境与配乐始终让位于食音。

![三轨混音](docs/screenshots/07-mixer.jpg)

![配乐《龙游拾味》波形 · 30 小节 / 64 BPM / D 大调五声](docs/screenshots/08-bgm-waveform.png)

![手机 · 首页](docs/screenshots/05-mobile-home.jpg)
![手机 · 终章](docs/screenshots/06-mobile-finale.jpg)

![手机 · 首页](docs/screenshots/05-mobile-home.jpg)
![手机 · 终章](docs/screenshots/06-mobile-finale.jpg)

## 录屏成片 · BGM 纯享版

- 成片：[Releases](https://github.com/Hamlinliao/longyou-eleven-tastes/releases) → `longyou-eleven-tastes-demo-bgm.mp4`；不直接提交进仓库（约 40MB），以 Release 附件分发。本地成片：`../龙游十一味-BGM纯享剪辑.mp4`；发布脚本会自动上传。
- 规格：**2560×1608 / 60fps / H.264 High@5.1 / AAC 256k 48kHz / 79.90s / ≈40MB**，`faststart`，可直接分享或上传。
- 画面剪辑：保留 `0 – 79.90s`；录屏 `78.0s` 起由终章回到首页，`79.90s` 首页稳定，`79.95s` 起出现黑屏/窗口切换与重复首页，其后（至 111.33s）全部剪掉。实际结尾停在首页，停留约 1.9 秒。
- 声音：**仅保留配乐《龙游拾味》**，不含环境音、食物音效或其它声音（原始录屏本身没有音轨）；自配乐主旋律（11.2s）起播，画面 0.15s 开始、0.9s 淡入；77.7s 起 2.2s 淡出；整体 **−15.0 LUFS**，真峰值 −6.0 dBFS，AAC 立体声。
- 复现：`tools/video/make_demo_edit.sh`（`REC=/path/to/recording.mov FF=/path/to/ffmpeg ./tools/video/make_demo_edit.sh`；原始录屏不随仓库分发）。

## 控制

| 控件 | 说明 |
|------|------|
| 上一款 / 下一款 | 单品间切换；首页时打开相邻一款；自动播放中保持连续播放 |
| 自动播放 / 暂停 / 继续播放 | 首页按下即从上一款开始自动巡礼；单品内自动前进（每味约 7.6 秒）；最后一味后自动进入终章。主页底部的细红线是自动进度 |
| 返回食图 | 随时回到首页（详情页 `Esc` 同效） |
| 终章 | 进入最终场景；途中可「跳过」，结束可「再看一遍 / 回到食图」 |
| 声音按钮 / 总音量 | 右上角；静音后图标带斜线；总音量即时生效 |
| 三轨混音 | 右上角混音图标；展开配乐 / 环境 / 食音三条独立滑杆（默认 20 / 10 / 72），百分比实时显示；点击外部或 `Esc` 收起 |
| 键盘 | `←` `→` 上一款/下一款，`Space` 自动播放/暂停，`M` 静音，`Esc` 收起混音面板 / 返回首页 / 退出终章；`Enter` 进入 |

## 素材与合规

- **严格使用项目作者提供的最终手绘原图与文字标识**：原图副本在 `tools/raw-*.png`（11 款，均 3:2 原始手绘）；未替换食物、未重绘、未生成不同风格插画、未使用旧版截图或带字旧图。
- 最终采用 11 款（项目确认：肉圆已更新；卤猪蹄移除；烤饼保留；标题「龙游十一味」）。
- 原图文字已全部清理：每张带字原图先按墨迹范围排除底部文字区，再以内容感知 alpha 羽化、保留水彩笔触/阴影/飞溅/蒸汽/勺柄；`tools/check_text_remnants.py` 审计通过（所有文字框 alpha = 0），并逐张 100% 目检。
- 背景与 烤饼母图 对齐：目标 `#F2E8D8`（`rgb(242,232,216)`）；纸张底纹取自实测纸色并归一化，精灵纸边/投影与页面统一。页面中心实测约 `rgb(238,228,212)`，与目标相差 3–4 个色阶，保留暖白纸感；无矩形卡片、无边框、无明显拼接缝。
- 字体全部站内自托管：中文草书 **Zhi Mang Xing**；英文古典衬线 **Cormorant Garamond**（500/600/italic）；中文衬线 **Noto Serif SC**（500/600）。名称均为实时 HTML 文字，不烘焙进图像。
- 配乐《龙游拾味》为专门为本项目原创合成的本地音频（`tools/audio/compose_bgm.py` 可重现；WAV 母带 `tools/audio/bgm-longyou.wav`），器乐与旋律均为原创，**未使用或采样《舌尖上的中国》原声**；环境音、食音与全部音效为 Web Audio 实时合成，未使用第三方音频采样。
- 无外链请求，配乐/字体/精灵/纸纹全部本地，断网可完整运行。

## 运行

```bash
git clone https://github.com/Hamlinliao/longyou-eleven-tastes.git
cd longyou-eleven-tastes
npm install
npm run dev        # http://127.0.0.1:4173
npm run build && npm run preview
```

- 环境：Node 20.19+ / 22+（本项目在 Node 24 下开发与验收）/ Vite 7 / GSAP 3；无 React、无 CSS 框架、无图片/音频 CDN。
- 仓库已提交 `package-lock.json`；也可用 `npm ci` 复现依赖。
- 需要 Python + Pillow + numpy 才能重跑素材/配乐管线；仅运行站点不需要 Python。
- 仓库已发布：**<https://github.com/Hamlinliao/longyou-eleven-tastes>**；`v1.0.0` Release 与成片见 [Releases](https://github.com/Hamlinliao/longyou-eleven-tastes/releases/tag/v1.0.0)。后续版本的一键发布流程见 [`docs/publishing.md`](docs/publishing.md)。

## 目录

```
index.html                   页面骨架、无障碍标签、初始入场
src/main.js                  圆环几何、入场、悬停 FX、详情切换、自动播放、终章接线、声音控件
src/styles/main.css          纸张、字体、圆环、单品、HUD、响应式与 reduced-motion
src/data/dishes.js           11 味菜名/英文/色板/原始锚点/备注（固定顺序）
src/data/art.json            精灵尺寸、裁剪、重映射锚点（由素材管线生成；运行时合并进 dishes）
src/audio/audio-engine.js    Web Audio 引擎（环境声、11 套底噪、事件音、全局/UI 音）
src/audio/README.md          音频增益结构、事件映射与校准记录
src/scenes/fx-engine.js      全屏水彩粒子引擎（蒸汽/涟漪/液滴/碎屑/清光/气泡/香气/油光/尘雾）
src/scenes/detail-scenes.js  11 款单品独立动态场景
src/scenes/finale.js         终章（入场、随机品尝、真实咬痕/舀取、归环、结尾、重播/跳过）
public/assets/fonts/         自托管字体（woff2）
public/assets/food/          11 张 RGBA 透明手绘精灵（WebP，共 ≈1.9MB）
public/assets/textures/      paper-grain.png（近白可平铺纸纹）、paper-wash.png（暖白晕染）
public/assets/audio/         bgm-longyou.m4a（主用，AAC）、bgm-longyou.mp3（回退）
tools/audio/                 原创配乐合成脚本、WAV 母版、分析/解码质检脚本
tools/                       素材处理脚本、原图副本（raw-*.png）、contact sheet、文字审计
tools/audio/                 配乐合成/分析/解码脚本、WAV 母版（20MB）、波形/频谱、统计 JSON
tools/video/                 录屏成片复现脚本（成片作为 Release 附件分发）
tools/publish_github.sh      一键发布：建仓库、push、创建 Release 并上传成片
docs/screenshots/            本说明引用的实机截图
docs/publishing.md           发布到 GitHub 的步骤（gh / Token / 手动）
docs/release-notes-v1.0.0.md Release v1.0.0 说明文案
docs/audio-notes.md          配乐 BPM/调式/结构/响度/循环说明
docs/audio-design.md         三轨声音设计、逐菜音效映射与调音/验收记录
docs/licenses/               字体 OFL 许可原文
CONTRACT.md                  构建期的模块契约与设计约束（开发记录）
LICENSE                      MIT 许可（代码 + 手绘素材 + 原创配乐 + 文档）
.github/workflows/build.yml  GitHub Actions：Node 22 / npm ci / npm run build
```

## 验收记录

- `npm run build` 通过（Vite 7，产物约 334KB JS + 33KB CSS gzip 后约 113KB；配乐 M4A/MP3、字体、精灵、纸纹为静态资源）。
- Playwright（真实 Chrome）桌面 1440×900、平板 768×1024、手机 390×844 与 375×667 全流程走查：
  - 入场/11 味依次落位/中心文案/悬停微动/点击入详情/单品逐个切换/上一款/下一款/返回食图/自动播放·暂停·继续/自动巡礼进入终章/跳过/再看一遍/回到食图/`Esc`/键盘方向键/静音/音量，全部通过，无 console error、无 page error。
  - 首页文字与食物无重叠、无出界；名称基线、字号、居中与行距在全站一致；手机端名称不裁切、不压食物。
  - 自动播放暂停后进度保留、按钮显示「继续播放」；最后一味自动进入终章；终章退出后自动状态归零、圆环与浮动恢复。
  - 音频：首次点击即 `AudioContext=running`，本地配乐与冬雨环境声启动；开场配乐约 30% → 首页 20% → 单品压到约 10% → 终章回升至约 30%，切换不中断；三轨滑块、总音量、静音、`M`、`Esc` 关闭混音面板均生效；食音触发与视觉节拍同步。
  - 逐菜身份音：鸭头 sniff/slosh、糊与馄饨 slurp、葱花馒头 stirfry/pillow、油墩子 squeeze、dua肠 snap、烤饼 crackle 等均已触发；终章 11 次落位 + 随机品尝 + 蒙太奇点缀音全部触发，无报错。
  - 终章：随机 4–5 味（至少含酥脆、软糯、汤水类）；咬痕为真实缺口 + 对应内馅与碎屑；舀取有勺、涟漪、滴落与蒸汽；归环前恢复完整；结尾文案、印章、按钮齐全；手机端终章结构完整。
  - 减弱动效模式（`prefers-reduced-motion`）可正常进入并完成圆环展示。
- 详细素材质检见 `tools/README-assets.md`、`tools/contact-sheet.jpg`、`tools/audio/bgm-waveform.png`、`tools/audio/bgm-spectrogram.png`；`tools/_preview/`、`tools/masters/` 为本地中间质检文件，已加入 `.gitignore`，可按 `tools/README-assets.md` 重新生成。

## 说明

- 「dua肠」严格保留原文写法，`dua` 以同一草书字体的拉丁字形呈现，`肠` 为中文草书；英文为 Sticky Rice Sausage。
- 单品 3:2 构图由舞台比例（aspect-ratio 3/2）与主体占比约束共同实现，不加可见画框/卡片。
- 终章会自动调用 `audio.enterFinale()`：配乐回升、食音与蒙太奇加强；退出时恢复首页配乐与环境声；从终章返回后自动巡礼从第一味重新开始。
- 配乐默认从主旋律段（第 4 小节，约 11.2s）起播，因此开场即饱满；循环回卷时会经过安静的三小节引子再回到主题。详见 `docs/audio-notes.md`。
- 本作品中的手绘图像、原创配乐与音效均为项目原创素材；以 MIT 许可开源，详见下方与 `LICENSE`。

## 许可 License

本项目以 **MIT License** 开源：**代码、手绘原图与处理后精灵、原创配乐《龙游拾味》（WAV/M4A/MP3）、界面文案与截图**均以 MIT 许可发布，见 [`LICENSE`](LICENSE)。你可以自由使用、修改、再分发与商用，只需保留版权与许可声明。

- **字体**：Zhi Mang Xing、Cormorant Garamond、Noto Serif SC，均按 SIL Open Font License 1.1 使用，许可原文见 [`docs/licenses/`](docs/licenses/)；字体文件本身不适用 MIT。
- **第三方依赖**：Vite（MIT）、GSAP（标准许可，免费用于本作品展示）、Playwright（仅开发验收使用，Apache-2.0）、ffmpeg（仅开发期视频/音频处理，LGPL/GPL 视构建而定）。依赖许可归各自作者所有。

## 致谢 Credits

- **手绘与文字素材**：项目作者原创手绘与文案。
- **配乐与音效**：原创配乐《龙游拾味》与本项目 Web Audio 声音引擎；未使用任何现成歌曲、影视原声或音频采样。
- **字体**：Zhi Mang Xing（钟齐志莽行书）、Cormorant Garamond、Noto Serif SC。
- **工具**：Vite、GSAP、Playwright、Pillow、numpy、ffmpeg（仅开发期使用）。

如果这个项目让你想起了某一家乡味，欢迎点一个 Star ⭐，或提 Issue 聊聊你的龙游记忆。
