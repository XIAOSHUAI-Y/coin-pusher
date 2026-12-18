"""用真实金币录音生成单声道短接触素材；需要 numpy、soundfile，运行游戏无需 Python。"""
from pathlib import Path
import json
import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "assets/audio-source"
RATE = 48000


def prepare(samples, rate):
    """裁掉前后空白，保留攻击与短尾音，统一响度并为叠音保留峰值余量。"""
    x = samples.mean(axis=1)
    active = np.flatnonzero(abs(x) > max(abs(x).max() * .025, .001))
    x = x[max(0, active[0] - round(rate * .002)):min(len(x), active[-1] + round(rate * .012))]
    if rate != RATE:
        x = np.interp(np.arange(round(len(x) * RATE / rate)) * rate / RATE, np.arange(len(x)), x)
    x = x[:round(RATE * .36)]
    x -= x.mean()
    fade = min(round(RATE * .025), len(x) // 4)
    x[:22] *= np.linspace(0, 1, 22)
    x[-fade:] *= np.linspace(1, 0, fade)
    x *= min(.065 / np.sqrt(np.mean(x * x)), .68 / max(abs(x)))
    return x


chunks, sprites, offset = [], [], 0
# 前五段短而清脆，随后五段保留较长共鸣；末四段带真实细碎接触尾音。
for index in [5, 6, 7, 8, 9, 0, 1, 2, 3, 4]:
    data, rate = sf.read(SOURCES / f"Coins_Single_{index:02}.wav", always_2d=True)
    chunk = prepare(data, rate)
    sprites.append([offset / RATE, len(chunk) / RATE])
    chunks.extend([chunk, np.zeros(round(RATE * .03))])
    offset += len(chunk) + round(RATE * .03)
data, rate = sf.read(SOURCES / "coinsounds011015.ogg", always_2d=True)
for start, end in [(.39, .56), (.90, 1.08), (2.66, 2.90), (4.72, 4.96)]:
    chunk = prepare(data[round(start * rate):round(end * rate)], rate)
    sprites.append([offset / RATE, len(chunk) / RATE])
    chunks.extend([chunk, np.zeros(round(RATE * .03))])
    offset += len(chunk) + round(RATE * .03)
atlas = np.rint(np.concatenate(chunks) * 32768).astype(np.int16)
sf.write(ROOT / "assets/coin-contacts.wav", atlas, RATE, subtype="PCM_16")
sf.write(ROOT / "assets/coin-contacts.flac", atlas, RATE, subtype="PCM_16")
wav, _ = sf.read(ROOT / "assets/coin-contacts.wav")
flac, _ = sf.read(ROOT / "assets/coin-contacts.flac")
assert np.array_equal(wav, flac), "运行 FLAC 与 WAV 母版保持逐样本一致"
groups = {
    "coin": {"samples": list(range(5)), "rate": 1, "gain": .85},
    "peg": {"samples": list(range(5)), "rate": 1.12, "gain": 1},
    "upper": {"samples": list(range(5, 10)), "rate": 1, "gain": 1},
    "lower": {"samples": list(range(5, 10)), "rate": .92, "gain": .9},
    "ramp": {"samples": list(range(5, 10)), "rate": 1.07, "gain": .8},
    "collector": {"samples": list(range(10, 14)), "rate": 1, "gain": .7},
    "drop": {"samples": list(range(5)), "rate": 1.06, "gain": .6},
}
(ROOT / "src/coin-samples.js").write_text(
    "/** tools/prepare-coin-audio.py 生成：片段起点／时长（秒），材质分组为游戏混音选择。 */\n"
    + "export const COIN_SPRITES=" + json.dumps(sprites, separators=(",", ":")) + ";\n"
    + "export const COIN_GROUPS=" + json.dumps(groups, separators=(",", ":")) + ";\n"
)
print(json.dumps({"samples": len(sprites), "seconds": len(atlas) / RATE,
                  "wavBytes": (ROOT / "assets/coin-contacts.wav").stat().st_size,
                  "flacBytes": (ROOT / "assets/coin-contacts.flac").stat().st_size}))
