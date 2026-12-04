import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [source, target = fileURLToPath(new URL('../site/venue-schemes/assets/', import.meta.url))] = process.argv.slice(2);
if (!source) throw new Error('Usage: node build-yas-aerial.mjs master.png [assets-directory]');

const workspace = mkdtempSync(join(tmpdir(), 'yas-aerial-'));
try {
    const master = resolve(source);
    // The 3:2 artwork occupies 2400 × 1600 SVG units. Three detail pixels
    // equal the 1.5625-unit gutter used by mountAerialTiles on every side.
    const padded = join(workspace, 'padded.png');
    execFileSync('ffmpeg', ['-v', 'error', '-i', master, '-vf',
        'scale=4608:3072:flags=lanczos,format=rgb24,pad=4614:3078:3:3,fillborders=left=3:right=3:top=3:bottom=3:mode=smear',
        '-frames:v', '1', padded]);
    const encode = (input, options, output) => execFileSync('cwebp', ['-quiet', '-m', '6', '-sharp_yuv', ...options, input, '-o', join(workspace, output)]);
    const preview = 'yas-aerial.webp';
    encode(master, ['-resize', '768', '512', '-q', '76'], preview);
    const tiles = [];
    for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
            const name = col + '-' + row + '.webp';
            encode(padded, ['-crop', String(col * 1152), String(row * 768), '1158', '774', '-q', '84'], name);
            tiles.push(name);
        }
    }
    const detail = join(target, 'yas-detail');
    mkdirSync(detail, { recursive: true });
    for (const tile of tiles) copyFileSync(join(workspace, tile), join(detail, tile));
    copyFileSync(join(workspace, preview), join(target, preview));
} finally {
    rmSync(workspace, { recursive: true, force: true });
}
