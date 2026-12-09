"""Export the unified Krasnodar map from its master image and transparent annex."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

def build(source, annex_source, assets):
    # The standalone SVG uses a grid of 6 × 6 tiles, each 300 map units wide
    # with a one-unit bleed on every side. Two pixels per unit preserves registration.
    scale = 2
    side = 1800 * scale
    core = 300 * scale
    bleed = scale
    detail = assets / 'krasnodar-sparse-detail'
    detail.mkdir(exist_ok=True, parents=True)
    (assets / 'full').mkdir(exist_ok=True)
    with Image.open(source) as source_image:
        if source_image.width != source_image.height:
            raise ValueError('Expected a square map master')
        raster = source_image.convert('RGB').resize((side, side), Image.Resampling.LANCZOS)
    padded = np.pad(np.asarray(raster), ((bleed, bleed), (bleed, bleed), (0, 0)), mode='edge')

    def tile(pos):
        x, y = pos
        region = padded[y*core:(y+1)*core+2*bleed, x*core:(x+1)*core+2*bleed]
        Image.fromarray(region).save(detail / f'{x}-{y}.webp', quality=60, method=6)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(tile, ((x, y) for y in range(6) for x in range(6))))
    raster.resize((640, 640), Image.Resampling.LANCZOS).save(
        assets / 'krasnodar-sparse-aerial.webp', quality=56, method=6)
    with Image.open(annex_source) as src:
        annex = src.convert('RGBA').resize((782*scale, 214*scale), Image.Resampling.LANCZOS)
    annex_file = assets / 'krasnodar-annex.webp'
    annex.save(annex_file, quality=68, method=6)
    raster.paste(annex, ((93+415)*scale, (4+535)*scale), annex.getchannel('A'))
    raster.save(assets / 'full' / 'krasnodar-sparse.webp', quality=60, method=6)

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('source', 'annex_source', 'assets'):
        parser.add_argument(name, type=Path)
    build(**vars(parser.parse_args()))
