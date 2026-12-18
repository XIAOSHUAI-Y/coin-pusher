# 机器表面素材

2026-10-25，使用内置 imagegen 生成；来源参照为 `design/concept-central-jackpot-v6.png`，原确认图保持原状。

- `arcade-background-v1.png`：街机厅空背景，作为 CSS 场景背景与反射环境素材。
- `machine-surfaces-v1.png`：招牌、SPIN、红金柜门与拉丝钢板图集。`View.buildSurfaceArt` 按 UV 区域映射到独立实体部件。图集上边界比例以实际产物为准：招牌约 0–27.2%，SPIN 约 27.8–45.5%，下部为柜门和钢板。

机器主体、轨道、列车、载币、桩阵与币床持续实时渲染。贴图用于表面细节和环境。

## 生成提示词

### 环境背景

Use case: precise-object-edit. Asset type: 16:9 background plate for a real time 3D arcade game. Input image is the visual style and camera reference. Create ONLY the empty arcade environment by removing the entire central coin pusher machine, every floating wallet and coin trail and all text and interface. Reconstruct the empty dark warm arcade hall behind it. Keep the same high-end photographic realism, warm amber tungsten illumination, defocused colorful arcade cabinets on the extreme left and right, glossy patterned brown/copper floor, depth of field and original fixed frontal slightly elevated camera perspective. Center 60% must be an empty unobstructed dim area and floor, without a new machine or furniture; a separately rendered 3D machine will stand there. Keep low luminance in background so warm golden real-time machine lamps can stand out. Full-frame continuous background, no borders, no watermark, no people. This image is only the environmental background asset, not a game mockup.

### 表面图集

Use case: product-mockup. Asset type: one production texture atlas for the surfaces of the real-time 3D coin pusher machine shown in the reference. Create a square 2048x2048 texture sheet, perfectly flat front orthographic views, with four exactly defined edge-to-edge regions, NO perspective, NO entire machine. Match the reference's luxurious Chinese red lacquer, yellow/gold chrome trim, fine embossed filigree, real screws and enamel details. Region A is the entire top quarter (x 0-100%, y 0-25%): a 4:1 horizontal arcade marquee, deep red glossy enamel with ornate raised gold scrollwork in both corners, gold border, star decorations and large bold cream-gold Chinese text EXACTLY '推币机', with dark outline and bevel. Region B is the entire next quarter (x 0-100%, y 25-50%): a 4:1 horizontal deep red SPIN sign, thin ornate gold trim and bold cream text EXACTLY '★ SPIN ★'. Region C is bottom-left quarter (x 0-50%, y 50-100%): square yellow-gold lacquer cabinet door with rounded raised red inset border, small embossed red stars in two corners, gold molded trim, four realistic chrome screws, central area plain yellow, no text. Region D is bottom-right quarter (x 50-100%, y 50-100%): seamless realistic brushed stainless steel texture with fine horizontal brushed grain, subtle micro scratches and restrained dark/light natural metal reflection variation, neutral silver, no frame, no text. Each region must fill its exact rectangular area, all regions separated by sharp straight edges, no margins or labels. Physically plausible surface detail, high end PBR texture asset photography. Avoid flat vector/cartoon appearance, plastic toy look, empty transparent areas, drop shadows outside panels, perspective foreshortening.

## 本轮补充素材

- `metal-surfaces-v2.png`：金币、车厢与钢板；完整提示词见 [金属素材记录](metal-surfaces-v2.md)。
- `prize-wheel-v2.png`：固定转盘的珐琅与铜制表面；完整提示词见 [转盘素材记录](prize-wheel-v2.md)。奖项文案由代码保持准确并固定显示。

## 0.4.0 补充

- `jackpot-chest-v1.png`：内置 imagegen 生成的透明红金宝箱；完整提示词与用法见 [宝箱记录](jackpot-chest-v1.md)。
- `midnight-railway.wav`：原创 104 BPM、16 小节、36.9 秒立体声循环音乐，22050 Hz PCM；无外部采样。配器为柔和键盘、拨弦低音、轻主旋律与刷鼓，游戏中低音量播放。
- 乐曲的音符、和弦和合成音色完整源代码在 `tools/compose-music.mjs`，运行 `node tools/compose-music.mjs` 可重现该 WAV。

## 大魔术师符号图标（方案 A · 金辉浮雕）

- `magic-icon-*.webp`：六个屏幕符号 `magician` / `coin` / `chest` / `token` / `wheel` / `wing`，256×256 圆角瓦片，自带深蓝底与金边，按整块绘制（`src/magic-art.js` 的 `drawSymbol`）。
- 矢量源（SVG）与预览表在 [magic-icons/sheet.html](magic-icons/sheet.html)，浏览器打开可看到方案 A/B 与 56/84px 实际尺寸预览。
- 重新导出：用无头 Chrome 截图 `sheet.html?single=A-<符号>&size=256`（透明背景），再用 `cwebp -q 92 -alpha_q 100` 转成 WebP。
- 素材清单在 `src/asset-paths.js` 的 `MAGIC_ICONS`，生产构建随 `SCENE_TEXTURES` 一同输出。

## Web 运行素材

PNG 保留为设计母版；运行 WebP 保持既有像素尺寸，RGBA 图按 alpha > 24 的可见范围预裁切，透明通道逐像素一致。执行 `python3 tools/prepare-web-assets.py`（Pillow 11.3.0）可按素材分别重建：背景质量88，宝箱／机身／钢板／转盘90，金币91，大奖币图92。侧翼运行图经过独立展开加工，脚本保留该文件；需要更改时按侧翼说明单独处理。

0.5.8 的8张运行贴图从2,926,518降至2,670,252字节，转盘小字、透明边缘、币面及金属细节通过同机位手机／桌面实景对照。原大奖币图和侧翼WebP逐字节保留。压缩参数按实景选择，后续变更继续保留母版与对照证据。

音乐保留 `midnight-railway.wav` 与合成脚本作为母版；运行使用 `midnight-railway.flac`，从3,256,660降至1,240,380字节。FFmpeg 7.1 命令：`ffmpeg -i assets/midnight-railway.wav -c:a flac -compression_level 12 assets/midnight-railway.flac`。22050Hz、双声道、16bit及814154个采样帧保持原值，原始PCM逐字节一致；浏览器原生解码另行对照。

生产包仅包含清单内运行素材与两张系统图标，PNG／WAV母版保留在仓库。构建生成内容指纹地址，HTML持续校验，运行素材长缓存；旧资源入口转到当前地址。`tests/production-build.test.mjs` 检查引用、指纹、缓存、旧地址和资源预算，新增资源时同时更新测量记录与预算。

## 真实金币接触音试玩（2026-11-02）

`audio-source/` 保存 Little Robot Sound Factory 的十段单币 WAV（CC-BY 3.0）和 syncopika 的真实硬币原录音（CC0）；完整署名、来源、授权链接与加工说明见 `licenses/coin-audio.txt`，生产包同步携带该说明。Cosy Coin Pusher 作为听感参考，素材来自上述独立录音。

`tools/prepare-coin-audio.py` 使用 NumPy 与 SoundFile，生成 14 段录音、2.875 秒、48kHz 单声道的短接触合集：`coin-contacts.wav` 为母版（276030 字节），`coin-contacts.flac` 为运行素材（154764 字节），PCM 逐样本一致；片段表与混音分组同步生成到 `src/coin-samples.js`。分组依据游戏中需要的清脆攻击、台面共鸣与细碎尾音确定，原素材页未注明各段的实际承接表面。裁剪、归一化和淡出均可由保留的原录音重建。

游戏复用原有法向碰撞力度、左右声像、45–65ms 限频与16声部优先级。相邻同类接触选择不同录音，并加入小幅音高／音量变化；原 SPIN、到账和大奖提示保留，录音版降低收集提示音量，为物理落币声留出空间。音效开启时异步加载单个 FLAC；加载期间及失败时使用即时合成。暂停后解码完成保持安静，后续真实事件才使用录音。

试玩参数 `?layout=42` 使用录音，`?layout=42&audio=synthetic` 使用原合成音，两者沿用相同游戏规则和布局。对照参数仅在 URL 生效；录音原始采样与材质的映射继续根据真人试听调整。

## 大奖与混音补充（2026-11-02）

`src/audio.js`的`synthesizeTrain()`生成原创两秒轮轨循环，包含低频滚动、成对车轮节奏与蒸汽脉冲；首尾交叠、直流去除和RMS统一后缓存一次。专列接车的实际角速度驱动速率与响度，横向位置驱动声像，停靠卸币时80ms淡出；暂停和音效关闭立即停止，继续行驶重新创建一个循环声部。循环复用现有16声部优先级管理，金币和大奖提示与其共同混音。

百币大奖采用单独的谐波钟声和C–E–G–C旋律，结束以和弦确认。源代码即可重建这两种原创声音，生产资源请求保持原清单。

统一混音参数位于`src/audio-mix.js`。音乐基准0.19→0.09（约降低6.5dB），专列行驶时0.045、中奖时0.03；结束后平滑恢复。投币、收集、到账及SPIN使用较轻的提示，金币仍按真实法向接触力度发声。关闭音效同时清理音乐让位状态，音乐沿自己的开关和播放位置继续。原合成音色对照也使用当前混音参数。

0.5.20依据实际试玩反馈，将六类实体接触的`coinContact`增益设为1.68（约提高4.5dB），其余音乐与大奖基准沿用原值；四场景混音峰值约0.267。录音母版、FLAC与片段分组保持一致。

0.5.21将同一增益进一步调整为2.8。固定录音选择与16次接触序列比较，经过限幅后的金币RMS仍较1.68档提高4.30dB，峰值约0.441；背景音乐、专列和中奖提示的参数保持原值。试听对照保留原始音量差。

0.5.22按实际输出再增加10dB校准，接触增益为16.8。原动态压缩器后接4倍过采样软峰值保护，再以逐采样软上限收住滤波回弹，保持小信号线性与高音量余量。48kHz固定序列实测增加10.0045dB；44.1／48kHz正常与满声部叠加场景最高峰值0.9734，原录音和FLAC保持原值。

0.5.23按试听反馈将接触增益校准为5.692，相同序列较0.5.22实际降低5.0018dB；沿用录音与峰值保护，四个采样率／叠音场景最大峰值0.9146。

## 双层台面侧翼

`wing-enamel-v2.png` 为珐琅纹样母版，`wing-enamel-v2.webp` 为运行素材。细浅压纹与古铜线保持辅助视觉层级；完整编辑提示词见 [素材说明](wing-enamel-v2.md)。侧翼、灯柱脚与接币槽裙边共用展开坐标，金属接触面单独展开。
