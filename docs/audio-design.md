# 龙游十一味 · 声音设计 Audio Design

> 三轨独立：配乐 BGM / 环境 Ambience / 食音 Food SFX。
> 全部本地；无人声旁白、无夸张卡通音效；动作与声音由同一时间线驱动。
> 配乐为原创合成音频（`public/assets/audio/bgm-longyou.m4a` + `.mp3` 回退）；其余全部 Web Audio 实时合成。

## 1. 三轨与声场

| 音轨 | 默认比例 | 内容 | 行为 |
|------|----------|------|------|
| **配乐 BGM** | **20%** | 本地原创配乐：~64 BPM、D 大调五声、113.1s、30 小节；竹笛/箫主旋律、二胡/中胡、古筝/琵琶拨弦、暖弦乐群、软钢琴/钢片琴、轻手鼓/木鱼/沙锤、低弦与空气感。美食纪录片式的舒缓东方气质（不采样任何现成配乐）。 | 全程连续循环；**首尾放大**：开场 1.5×（约 30%）、终章 1.5×（约 30%）、首页 1.0×（20%）、单品 0.5×（约 10%）。只改增益，不重启、不断轨；切换 0.9–1.8s 平滑淡变。 |
| **环境 Ambience** | **10%** | 极轻江南冬雨（多层滤波噪声、慢强度起伏、檐滴）、远鸟（稀疏、随机声像）、远处厨房（低暖室鸣、偶发水汽/瓷器轻碰）。 | 首次交互后持续垫底；在配乐与食音之间。默认校准为 −35 dBFS RMS，比最轻菜品底噪低约 10–12 dB。 |
| **食音 Food SFX** | **72%** | 11 套独立 ASMR 底噪 + 事件音：油炸、烘烤、酥脆断裂、汤汁流动、轻轻吸食、软糯回弹、咀嚼、嗅闻、翻炒、挤酱、落位等。 | 单品与终章的主角。食音轨同时控制菜品底噪、事件音与终章 bed；默认校准菜品底噪 ≈ −24.5 dBFS RMS、单事件峰值约 −10 至 −14 dBFS。 |

**总音量** 默认 72%（右上角滑杆）；**全局静音** 30ms 平滑到 0；三轨滑杆独立。`M` 静音，`Esc` 先收起混音面板。

### 自适应配乐（实测目标增益，已乘 master 0.72 前）

| 视图 | 模式 | 配乐系数 | 源增益（BGM 20% 时） | 说明 |
|------|------|----------|----------------------|------|
| 入场 | opening | 1.50 | 0.336 | 点击纸面后约 1.8s 扬起，约 5.2s 后回落到首页 |
| 首页 | home | 1.00 | 0.224 | 20% 基准 |
| 单品 | detail | 0.50 | 0.112 | 点击食物后 0.9s 内压低，食音为主（约 −36 dBFS） |
| 终章 | finale | 1.50 | 0.336 | 1.2s 内回升，配合 `swell`/`chime` 与美食声音蒙太奇 |

> 配乐母带（WAV）实测 RMS −14.01 dBFS、真峰值 −2.01 dBTP、综合响度 −11.1 LUFS；M4A 真峰值 −1.5 dBTP、MP3 −1.7 dBTP。引擎固定 `BGM_TRIM = 1.12`、从主旋律段（约 11.2s，第 4 小节前 50ms）起播，循环时回卷完整 0→结束。A 段本身即为正式主题（RMS −15.1 dBFS），因此“首尾放大”是可听的，而非只改数字。

## 2. 逐菜音效设计（按提供的音效表落地）

> 提供的表格含「卤猪蹄」；按 2026-12-15 的确认，卤猪蹄已从「龙游十一味」移除（现为 11 款）。因此没有卤猪蹄画面与独立音效。其「浓稠卤汁滴落 / 肉冻胶质软弹」质感由鸭头卤汁轻晃、糊的浓汤滴落/吸食与肉圆软糯回弹部分承担。若补回卤猪蹄原图，可复用现有 `slosh / squeeze / pillow / land` 音色与厚滴落配方。

| 食物 | 用户音效要求 | 已落地声音（底噪 + 事件） | 视觉同步（单品 `/ 终章`） |
|------|--------------|----------------------------|----------------------------|
| 烤饼 | 滋滋烘烤、红油轻微爆响、薄脆外皮清脆断裂 | 底噪：炉温低鸣 + 细油滋啦；事件：`sizzle` 烘烤呼吸、红油 `crackle` 轻爆、`drip` 油滴、`crumb` 芝麻/酥屑、`steam` 干热蒸汽。终章咬下：`bite`（薄脆多段断裂）+ `crackle` + `crumb`。 | 油光扫过时 `sizzle`；辣油珠鼓起/坠落时 `crackle` + `drip`/`plop`；酥屑滚落 `crumb`；终章咬在左饼/右饼边缘。 |
| 肉圆 | 软糯噗叽、湿润黏性的咀嚼声 | 底噪：竹笼蒸汽 + 低 simmer + 轻软落；事件：`squish` 湿润噗叽、`chew`（meaty/soft 混合的湿润咀嚼）、`pillow` 软落、`bubble`、`steam`、`crumb`。 | 肉圆轻压/回弹时 `squish` 并在 0.18s 后接 `chew`；蒸汽轻涌 `steam`；终章咬下 `bite` + `squish` + `chew`。 |
| 鸭头 | 卤汁轻轻晃动、靠近食物深吸香气 | 底噪：卤汁慢煨 + 小泡；事件：`slosh` 卤汁轻晃、`sniff` 凑近深吸（两段轻吸气 + 鼻腔低频，无夸张）、`bubble`、`steam`、`sizzle`（胶质油光）。 | 胶质高光时 `slosh` 油光/蒸汽；香气微粒聚拢时 `sniff`；卤泡 `bubble`；终章咬下 `bite`（meaty）+ `slosh` + `chew`。 |
| 发糕 | 手指戳入松软发糕的轻微噗声、细密气孔挤压 | 底噪：竹笼蒸汽 + 蓬松室温；事件：`squish`（cake tone：软弹、带气孔回弹）、`pillow` 轻落、`crumb`、`steam`。 | 米糕轻压回弹 `squish`；蒸汽与细屑对应 `steam`/`crumb`；终章 `bite` + `pillow` + `squish` + `chew`。 |
| 葱花肉 | 密集滋啦油炸、一口接一口的酥脆咔嚓 | 底噪：密集油炸滋啦 + 脆粒；事件：`sizzle`、`crackle`（多段脆裂）、`crumb`、`steam`。 | 酥壳闪光 `sizzle`；金屑蹦落 `crumb`；连续脆响 `crackle`；终章 `bite`（crisp）+ `crackle` + `crumb`。 |
| 糊 | 一口吸入温热薄糊的呼噜声 | 底噪：浓稠米糊咕嘟 + 勺旋；事件：`slurp`（温热、低通、糊状吸食）、`drip` 勺尖浓汤、`plop` 落碗、`bubble` 厚泡、`steam`、`spoon`。 | 浓汤珠胀大/坠落 `drip`→`plop`；蒸汽与涟漪聚拢后 0.16s 触发 `slurp`；终章瓷勺舀起 + `spoon`→`plop`→`slurp`→`plop`。 |
| dua肠 | 咬破肠衣的咔嚓、黏糯咀嚼 | 底噪：轻煎滋啦 + 黏糯低鸣；事件：`snap` 肠衣轻响、`wobble` 糯弹、`chew`（sticky 黏糯拉丝）、`crumb` 糯米粒、`steam`。 | 切口按压回弹：`snap` + 0.08s 后 `wobble`；糯米粒 `crumb`；油光 `sizzle`；终章 `bite`（sticky）+ `snap` + `wobble` + `chew`。 |
| 清朝馄饨 | 清汤咕嘟冒泡、气泡连续破裂 | 底噪：清汤微沸 + 细泡；事件：`bubble` 连续小泡、`slurp` 清汤吸食、`spoon` 瓷勺、`chime` 清响、`steam`。 | 气泡连破 `bubble`；勺沿轻碰 `spoon`；汤面涟漪聚拢后 `slurp`；终章舀取 `spoon`→`plop`→`slurp`→`plop`。 |
| 葱花馒头 | 葱肉笋干翻炒声、馒头依次落下的柔软噗噗声 | 底噪：蒸汽 + 细软室鸣；事件：`stirfry` 葱肉笋干翻炒（锅气 + 轻铲碰/细脆）、`pillow` 柔软落下的噗噗、`squish` 面皮轻压、`crumb`、`steam`。 | 暄软面皮轻压：`pillow` + `squish`；馅料热气/金屑翻动：`stirfry`；终章 `bite`（soft）+ `pillow` + `squish` + `chew`。 |
| 油墩子 | 热油翻滚、戳破脆壳、辣椒酱挤入 | 底噪：热油翻滚 + 细泡；事件：`crackle` 脆壳、`squeeze` 辣椒酱挤入（黏稠挤压 + 小湿尾音）、`drip` 滴油、`sizzle`、`bubble`、`steam`。 | 金壳闪光/热油 `sizzle`；脆壳 `crackle`；辣酱/萝卜丝挤落 `squeeze` + 碎屑；油滴 `drip`；终章 `bite`（crisp）+ `crackle` + `crumb` + `squeeze`。 |
| 水晶糕 | 水润柔软 QQ 弹动的啵唧、冰晶清响 | 底噪：清冷空气感 + 冰晶微响；事件：`wobble` 有重量的弹性晃动、`plop` 湿润啵唧、`chime` 冰晶、`steam`（冷雾）、`spoon`。 | 糕体阻尼回弹 `wobble`；湿润啵唧 `plop`；清光/冰晶 `chime`；终章舀取：`spoon`→`plop`→`wobble`→`slurp`→`plop`。 |

## 3. 事件与音色清单

### 3.1 单事件（`audio.cue(dishId, event)`）

`steam`（干/润/冷蒸汽）、`sizzle`（油/烘烤呼吸）、`crackle`（脆裂簇）、`crumb`（碎屑/细粒落）、`drip`（油/水/浓汤/酱汁滴落）、`plop`（液滴落面）、`slurp`（清/稠吸食）、`spoon`（瓷/玻璃/陶勺触）、`wobble`（水晶糕/黏糯/胶质回弹）、`squish`（面点/蛋糕/肉馅软压）、`chew`（软/黏/肉/脆咀嚼）、`bite`（按菜品特质的咬下：薄脆、松软、肉撕、糯断、晶冻、汤水）、`bubble`（厚/清/卤泡）、`chime`（晶/瓷/陶清响）、`swell`（终章暖涌）。

**v2 新增**：`sniff`（凑近深嗅）、`slosh`（卤汁轻晃）、`squeeze`（辣酱/浓酱挤入）、`stirfry`（葱肉笋干翻炒）、`pillow`（柔软落位/轻压）、`snap`（肠衣轻响）、`land`（按菜品特质的落位音）。

### 3.2 事件在画面中的同步点

- **首页入场**：每味落位瞬间触发 `land`（11 次，柔和不抢戏），与落位弹跳、纸面微尘同一帧。
- **首页悬停**：`ui('hover')` + 纸面/香气微动；不触发完整食音。
- **单品**：见 §2 表格；底部浓汤滴落、气泡破、酥屑落、勺碰、香气聚拢等都在同一时间线调用 `cue()`。
- **终章**：11 次落位 `land` → 厨房前奏（`stirfry` / `bubble` / `sizzle`）→ 4–5 次品尝（`bite` / `spoon` / `plop` / `slurp` / `wobble` / `chew` / `crackle` / `crumb` / `squeeze` / `snap` / `pillow` / `squish` / `slosh`）→ 事件间的蒙太奇点缀（`crumb`、`crackle`、`squeeze`、`pillow`、`squish`、`chew`、`snap`、`wobble`、`slosh`、`sniff`、`slurp`、`bubble`、`chime`）→ 归环前的短节奏收束 → 文案 `swell` + `chime`。

### 3.3 环境与 UI

- 环境：冬雨三层（粉噪雨幕、左右高频细雨、低频屋檐滴答）+ 低室鸣 + 远鸟（每 4.6–9.6s 随机、声像变化）+ 檐滴 + 远处厨房（偶发瓷碰/水汽）。
- 全局：`chime`、`swell`、`paper`、`whoosh`。
- UI：`hover`、`select`、`back`、`toggle`、`tick`；独立 UI 总线，不受食音轨影响，但受总音量/静音控制。

## 4. 终章声音蒙太奇

- **出现**：11 款按不同入场延迟落位，依次触发 `land`（脆/软/糯/汤/肉各有不同落位音色），与落影、回弹、纸尘同步。
- **品尝**：随机 4–5 味，事件间隔约 1.4–1.9s 且互相重叠；每次咬/舀的声事件按秒级时间线精确触发。酥脆为 `bite`+`crackle`+`crumb`；软糯为 `bite`+`pillow`/`squish`+`chew`；粘糯为 `bite`+`snap`+`wobble`+`chew`；肉食为 `bite`+`slosh`+`chew`；汤水/晶冻为 `spoon`+`plop`+`slurp`(+`wobble`)。
- **穿插点缀**：每个品尝事件后 1.2–1.8s 插入该味的第二质感（`crumb`、`crackle`、`squeeze`、`pillow`、`squish`、`chew`、`snap`、`wobble`、`slosh`、`sniff`、`slurp`、`bubble`、`chime`）；归环前 2 秒有一段轻快收束（`chew` → `crackle` → `slurp` → `wobble` → `crumb` → `pillow`）。
- **归环/文案**：`swell` 在文案前 0.45s 起，`chime` 在标题后约 0.58s 轻响；终章 bed 与配乐（1.5×）共同托底。
- 声音数量上限：全局 64 声部；同菜同事件 40ms 节流、全局 50ms 节流，避免堆叠爆音；终章使用 4–5 味而不是 11 味同时咬，保持节奏与清晰度。

## 5. 调音与电平

- 总线：`master 0.72 → limiter(−10 dB, 12:1) → soft-clip → destination`；BGM 源增益如上；环境/食音轨映射：
  - `ambienceBus = 0.28 × (amb / 0.10)^0.55`（0 → 静音；默认 10 → 0.28；20 → 0.41；100 → 约 0.99）
  - `sfx` 系数 `= min(1.55, (sfx / 0.72)^1.05)`；作用于 dish 0.55 / cue 0.90 / finale 0.36
- BGM：文件（WAV 母带）RMS −14.01 dBFS；`BGM_TRIM = 1.12`；默认 20% 时总线输出实测（master/limiter 前，到最终输出约再 −0.6 dB）：
  - 开场（A 段）：源增益 0.336 → **−25.4 dBFS**；终章 **−25.2 dBFS**
  - 首页：源增益 0.224 → **−30.1 dBFS**（随段落 −28 至 −31 浮动）
  - 单品（糊）：源增益 0.112 → **−35.3 dBFS**（比菜品底噪低约 10.7 dB；与环境大致齐平）
- 环境实测：开场 −35.7、首页 −33.8、单品 −35.2、终章 −37.6 dBFS RMS（随机雨势/事件自然浮动，长期约 −35）；菜品底噪实测 −24.6 dBFS（糊）；终章 bed −28.6 dBFS。
- 因此：首页 BGM 比环境高约 4–5 dB；单品 BGM 比食音低约 10–11 dB、与环境的“10% 底噪”同量级；首尾 BGM 抬升约 5–6 dB，仍是“食音为主、配乐托底”的纪录片声场。
- BGM 峰值：WAV 母带 −2.01 dBTP；M4A −1.5 dBTP；MP3 −1.7 dBTP。整体 0 clip（母带 0 clipped samples，limiter 未触发）；播放链 limiter 仅作保护。

> 注：RMS 与 BS.1770 LUFS 不是同一标度。为匹配既有声场与 `BGM_TRIM`，配乐母带按 **−14.0 dBFS RMS** 交付；对应综合响度约 −11 至 −12 LUFS，属于温暖饱满的纪录片配乐母带，在站内被 20% 轨增益压到背景位置。详见 `docs/audio-notes.md`。

## 6. 音频控制与交互

- 右上角：
  - 扬声器按钮：全局静音/恢复（图标切换，带斜线；`aria-pressed`）。
  - 总音量滑杆：默认 72。
  - 混音按钮：开/合「三轨混音」小纸笺（`配乐 BGM` / `环境 Ambience` / `食音 Food SFX`），各自 0–100、默认 20/10/72；显示实时数值；点击面板外或 `Esc` 收起。
- 键盘：`M` 静音；`Esc` 依次收起面板 / 返回食图 / 退出终章。
- 首次交互前绝不发声；初始界面为空白纸面；点击纸面后才解锁、起 BGM 与环境声，并触发开场 1.5× 的配乐轻扬。
- 自动巡礼：进入单品自动压低配乐；末味自动进入终章并回升；退出终章恢复首页 20%。

## 7. 验收记录（Chrome 实机）

- 配乐：
  - `tools/audio/qa-decode.mjs`：M4A/MP3 在真实 Chrome 中本地 fetch + `decodeAudioData` 通过；时长 113.132s、双声道 44.1 kHz、帧数与 WAV 母带一致；循环探测正常；编码/填充静音，无点击声。
  - 本机整站实测：解锁后 BGM 解码并起播（offset 11.2s，113.13s）；开场 target 0.336 → 首页 target 0.224 → 单品 target 0.112（0.9s 内到位）→ 首页回落 0.224 → 终章 0.336；全程 `_bgm.src` 引用不变（不断轨、不重启）；`openingSwell()` 5.2s 后回落且不会覆盖单品/终章。
  - 终章配乐与 finale bed / ambient 同时存在；未触发 limiter 报警；无 `[AudioEngine]` 警告、无 `pageerror`。
- 混音：默认三轨 20/10/72；实测把 BGM/Ambience/SFX 调为 40/20/55 后，`ambientBus`、`dishBus`、`cueBus`、`finaleBus` 与 BGM 源增益全部按预期变化（终章 BGM 0.672；退出终章回首页仍保持 0.448）；静音/取消静音、总音量、`M`、`Esc` 收起面板全部通过；移动端 390×844 面板完整可见。
- 实测总线 RMS（AnalyserNode，master 前）：开场 BGM −25.4 / 环境 −35.7；首页 BGM −30.1 / 环境 −33.8；糊单品 BGM −35.3 / 环境 −35.2 / 食音 −24.6；终章 BGM −25.2 / finale bed −28.6 / 环境 −37.6 dBFS。
- 逐菜事件（Chrome 实机日志）：
  - 鸭头：`steam → sizzle → slosh → bubble → sniff → ...`，循环含 `slosh`/`sniff` 各 ≥1 次。
  - 糊：`drip → plop → slurp → steam → ...`，`slurp` 与勺尖/涟漪同步。
  - 馄饨：`spoon → slurp → steam → bubble → chime → slurp`。
  - 葱花馒头：`pillow → squish → stirfry → crumb → steam → ...`。
  - 油墩子：`crackle → drip → squeeze → sizzle → steam → ...`。
  - dua肠：`snap → wobble → crumb → ...`，肠衣轻响与糯弹先后同步。
- 终章：11 次 `land` + 厨房前奏 + 随机品尝 cues + 蒙太奇点缀 + 收束；无 `pageerror`/console error；音效不爆音。
- 多次实测无 `pageerror`；静音/音量/三轨切换即时、无残留节点；退出终章后配乐回到首页 20%，食音 bed 关闭。
- 备注：无头 Chrome 用于自动化验证，无法替代真实扬声器听感；音色设计以频谱、包络与电平测量验收，若实际听感上某味偏轻/偏重，可直接调 `docs/audio-design.md` 对应系数或 `BGM_TRIM`。
