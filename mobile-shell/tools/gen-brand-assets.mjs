/** Generate the Android brand assets from the shared IPTVnator artwork. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const icons = new URL('../../apps/web/src/assets/icons/', import.meta.url);
const resources = new URL('../android/app/src/main/res/', import.meta.url);
const launcher = await readFile(new URL('android-chrome-512x512.png', icons));
const mark = await sharp(await readFile(new URL('icon-tv-256.png', icons)))
    .trim()
    .png()
    .toBuffer();

const sizes = { mdpi: 80, hdpi: 120, xhdpi: 160, xxhdpi: 240, xxxhdpi: 320 };
for (const [density, size] of Object.entries(sizes)) {
    const dir = new URL(`mipmap-${density}/`, resources);
    const square = await sharp(launcher).resize(size, size).png().toBuffer();
    const circle = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/></svg>`);
    const round = await sharp(square).composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer();
    await writeFile(new URL('ic_launcher.png', dir), square);
    await writeFile(new URL('ic_launcher_round.png', dir), round);
}

const drawables = new URL('drawable-nodpi/', resources);
await mkdir(drawables, { recursive: true });
await writeFile(new URL('iptvnator_mark.png', drawables), mark);
// 108 dp layers at 4x density with the mark inside the central 66 dp safe zone.
const foreground = await sharp(mark)
    .resize(256, 256, { fit: 'contain', background: '#00000000' })
    .extend({ top: 88, bottom: 88, left: 88, right: 88, background: '#00000000' })
    .png()
    .toBuffer();
await writeFile(new URL('iptvnator_launcher_foreground.png', drawables), foreground);
