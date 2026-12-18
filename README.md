<div align="center">

# 推币机 · 3D Coin Pusher

*浏览器里的实时 3D 物理推币机——看准摆头节奏投下金币，推倒币塔，接住专列送来的百币大奖。*

[![Live Play](https://img.shields.io/badge/在线试玩-tuibiji.craster.top-f59e0b?style=for-the-badge)](https://tuibiji.craster.top/)
[![Physics](https://img.shields.io/badge/PhysX%205.12-WASM%2060Hz-20e47c?style=for-the-badge)](PHYSICS-STABILITY.md)
[![Tests](https://img.shields.io/badge/Automated%20Tests-172%20Passed-38bdf8?style=for-the-badge)](#快速开始)
[![License](https://img.shields.io/badge/Code-MIT-3b82f6?style=for-the-badge)](LICENSE)

[**立即在线游玩**](https://tuibiji.craster.top/) · [**物理稳定性分析**](PHYSICS-STABILITY.md) · [**渲染与移动端性能优化**](PERFORMANCE.md) · [**更多作品**](https://craster.top/games/)

<br>

<img src="docs/demo.webp" alt="3D 推币机实机演示：摆头投币、PhysX 5.12 金币堆叠碰撞、转盘开奖与环绕专列推进" width="640"><br>
<sub><b>实机演示</b> · 摆头投币 → PhysX 5.12 刚体堆叠推进 → A 奖表转盘开奖 → 专列前进与金币入袋</sub>

<br><br>

<img src="docs/cover.webp" alt="3D 推币机与金色火车视觉预览" width="640">

</div>

---

## 核心特色

- **浏览器原生 PhysX 5.12 WASM 刚体物理**：456 枚实模金币（含八根高柱与双层散铺）在固定 `60Hz` 确定性步长下实时堆叠碰撞；二层前沿采用真实凸包连续接触校验，防止薄片穿透与边缘抖动。
- **完整街机玩法闭环**：摆动投币槽精准落点、红金珐琅侧翼与弧面侧回收通道、A 奖表转盘（2/4/6 枚、前进一站与百币大奖）、六站环绕专列触发 60 枚火车大奖。
- **移动端 60 FPS 渲染工程**：不透明绘制与场景合批、HalfFloat 硬件过滤环境贴图、低模金币阴影代理、默认帧缓冲裁剪快清、火车车轮实例化与自动平衡降压模式。
- **真实金币录音与跨周存档**：采用真实金币碰撞录音随力度与位置动态混音、无损 FLAC 专列配乐；配套同源边缘函数 `functions/api/settings.js` 提供第一方 `HttpOnly` Cookie 偏好备份，抵御 iOS Safari 7 天清理本地存储。

---

## 机台纹理与细节预览

<table>
  <tr>
    <td align="center" width="33%">
      <img src="assets/prize-wheel-v2.webp" width="210" alt="A 奖表转盘"><br>
      <b>A 奖表转盘</b><br>
      <sub>2/4/6 枚 · 前进一站 · 百币大奖</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/jackpot-chest-v1.webp" width="210" alt="大奖宝箱"><br>
      <b>中控大奖宝箱</b><br>
      <sub>六站专列接车与百币连爆演出</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/railway-token-v1.webp" width="210" alt="专列金币纹样"><br>
      <b>铁路纪念币材质</b><br>
      <sub>带 Mipmap 的预计算法线贴图与金属高光</sub>
    </td>
  </tr>
</table>

---

## 工程文档

| 文档 | 内容 |
| --- | --- |
| [PHYSICS-STABILITY.md](PHYSICS-STABILITY.md) | 凸包连续接触、456 枚金币稳态堆叠与 10,800 步跨版本物理一致校验 |
| [PERFORMANCE.md](PERFORMANCE.md) | WebGL 合批、阴影代理、裁剪绘制与 iPhone Safari 实测性能基线 |
| [EXPERIENCE.md](EXPERIENCE.md) | 镜头比例、转盘奖表、专列演出与手势交互体验设计 |
| [assets/README.md](assets/README.md) | 贴图、真实金币录音与音频母版重建说明 |

---

## 快速开始

环境要求：**Node.js 20+**（推荐 Node.js 22）。

```bash
# 安装依赖
npm ci

# 启动本地开发服务（含 /api/settings 边缘函数本地模拟）
npm run dev

# 运行全量自动化回归测试（172 项，含 PhysX WASM 物理与渲染验证）
npm run check

# 开发构建与生产构建（生成带内容指纹与 _headers / _redirects 的 dist/）
npm run build
npm run build:pages
```

---

## 目录结构

```text
.
├── src/                # PhysX 物理世界、双层机台几何、Three.js 渲染管线、音效与存档逻辑
├── assets/             # WebP 材质贴图、FLAC/WAV 音乐与真实金币碰撞录音
├── functions/          # EdgeOne / Pages 边缘函数（/api/settings 第一方 Cookie 持久化）
├── icons/              # 多端网站与移动端主屏幕图标
├── tests/              # 物理接触、账本守恒、渲染合批、构建预算与多语言回归测试
├── tools/              # esbuild 构建脚本、Node PhysX 驱动、本地服务与验收工具
└── licenses/           # PhysX、physx-js-webidl 及开源金币音效完整许可副本
```

---

## 许可证与第三方致谢

- **源代码**：采用 [MIT License](LICENSE) 开源。
- **原创素材**：原创机台视觉与背景配乐版权归 **Craster** 所有；仅限随本项目体验与学习，商业复用需授权。
- **第三方许可**（完整文本位于 [licenses/](licenses/)）：
  - NVIDIA PhysX 5.12.0：[BSD 3-Clause](licenses/physx.txt)
  - `physx-js-webidl`：[MIT License](licenses/physx-js-webidl.txt)
  - 金币碰撞录音（Little Robot Sound Factory / syncopika）：[CC BY 3.0 & CC0 1.0](licenses/coin-audio.txt)
