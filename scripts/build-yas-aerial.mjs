import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [source, target = fileURLToPath(new URL('../site/venue-schemes/assets/', import.meta.url))] = process.argv.slice(2);
if (!source) throw new Error('Usage: node build-yas-aerial.mjs master.png [assets-directory]');

const workspace = mkdtempSync(join(tmpdir(), 'yas-aerial-'));
const master = resolve(source);
const layers = [
    { input: master, folder: 'yas-detail', preview: 'yas-aerial', width: 4608, height: 3072, count: 4, gutter: 3, previewWidth: 768, quality: 84 },
    ...['north', 'south'].map(side => ({
        input: join(dirname(master), 'surroundings-' + side + '.png'), folder: 'yas-' + side, preview: 'yas-' + side,
        width: 4608, height: 4608, count: 4, gutter: 3, previewWidth: 768, quality: 84
    }))
];

try {
    for (const { input, folder, preview, width, height, count, gutter, previewWidth, quality } of layers) {
        const directory = join(workspace, folder);
        mkdirSync(directory);
        const padded = join(directory, 'padded.png');
        // Three source pixels occupy 1.5625 SVG units on every layer.
        const filter = [
            'scale=' + width + ':' + height + ':flags=lanczos', 'format=rgb24',
            'pad=' + (width + 2 * gutter) + ':' + (height + 2 * gutter) + ':' + gutter + ':' + gutter,
            'fillborders=left=' + gutter + ':right=' + gutter + ':top=' + gutter + ':bottom=' + gutter + ':mode=smear'
        ];
        execFileSync('ffmpeg', ['-v', 'error', '-i', input, '-vf', filter.join(','), '-frames:v', '1', padded]);
        const encode = (file, options, output) => execFileSync('cwebp', ['-quiet', '-m', '6', '-sharp_yuv', ...options, file, '-o', output]);
        encode(input, ['-resize', String(previewWidth), '0', '-q', '76'], join(workspace, preview + '.webp'));
        const w = width / count, h = height / count;
        for (let row = 0; row < count; row++) {
            for (let col = 0; col < count; col++) {
                encode(padded, ['-crop', String(col * w), String(row * h), String(w + gutter * 2), String(h + gutter * 2), '-q', String(quality)],
                    join(directory, col + '-' + row + '.webp'));
            }
        }
    }
    for (const { folder, preview, count } of layers) {
        mkdirSync(join(target, folder), { recursive: true });
        for (let row = 0; row < count; row++) {
            for (let col = 0; col < count; col++) {
                const tile = join(folder, col + '-' + row + '.webp');
                copyFileSync(join(workspace, tile), join(target, tile));
            }
        }
        copyFileSync(join(workspace, preview + '.webp'), join(target, preview + '.webp'));
    }
} finally {
    rmSync(workspace, { recursive: true, force: true });
}
