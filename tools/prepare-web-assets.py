"""为运行时生成 WebP；保留 PNG 母版，透明图按可见范围裁切，省去首屏像素扫描。需要 Pillow。"""
from pathlib import Path
from PIL import Image
root=Path(__file__).resolve().parents[1]
# 全分辨率、透明通道保持原值；细节敏感的金币图保持92，长幅侧翼为单独加工的运行母版。
qualities={'arcade-background-v1':88,'jackpot-chest-v1':90,'machine-surfaces-v1':90,'metal-surfaces-v2':90,'prize-wheel-v2':90,'railway-token-v1':91,'wheel-jackpot-coins-v1':92}
for source in (root/'assets').glob('*.png'):
    if source.stem not in qualities:continue
    image=Image.open(source)
    if image.mode=='RGBA':
        # 与旧版运行时 alpha > 24 的可见范围一致。
        bounds=image.getchannel('A').point(lambda x:255 if x>24 else 0).getbbox()
        if bounds:image=image.crop(bounds)
    image.save(source.with_suffix('.webp'),quality=qualities[source.stem],method=6,exact=True)
