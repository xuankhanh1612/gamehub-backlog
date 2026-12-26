/**
 * Xem trước in sticker (docs/nghiep-vu/142-xem-truoc-in-sticker.md): the sticker
 * inventory is drawn from Chip's own item pictures (garage / station / family), every
 * artwork resolves, the three target objects are present, and nothing here is random,
 * bought or spent — it is a preview only.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
    STICKER_GROUPS,
    STICKER_ITEMS,
    TARGET_OBJECTS,
    removeSticker,
    stickersOf,
    type StickerGroup,
} from '../../src/lib/chip/sticker-preview';
import { STICKER_COPY_EN, STICKER_COPY_VI } from '../../src/components/chip-3d/sticker-copy';

const ROOT = path.join(__dirname, '..', '..');

/** A static-file artwork path (not a data URL) resolves to a real file. */
function staticArtResolves(art: string): boolean {
    if (art.startsWith('data:')) return true;
    const file = path.join(ROOT, 'public', art.replace(/^\//, ''));
    return existsSync(file);
}

test('the three target objects are Laptop, Phone and box', () => {
    assert.deepEqual(
        TARGET_OBJECTS.map((t) => t.id),
        ['laptop', 'phone', 'box'],
    );
});

test('the inventory is grouped garage, station, family, and every group has stickers', () => {
    assert.deepEqual(
        STICKER_GROUPS.map((g) => g.id),
        ['garage', 'station', 'family'],
    );
    for (const g of STICKER_GROUPS) {
        assert.ok(stickersOf(g.id).length > 0, `${g.id} has no stickers`);
    }
    // Every sticker's group matches the group it is listed under.
    for (const s of STICKER_ITEMS) {
        assert.ok(STICKER_GROUPS.some((g) => g.id === s.group), `${s.id} has an unknown group`);
    }
});

test('every garage and family artwork is a real file, station artwork is inline SVG', () => {
    for (const s of STICKER_ITEMS) {
        assert.ok(staticArtResolves(s.art), `${s.id} artwork does not resolve: ${s.art}`);
        if (s.group === 'station') {
            assert.ok(s.art.startsWith('data:image/svg+xml,'), `${s.id} station art should be inline SVG`);
        }
    }
});

test('sticker ids are unique', () => {
    const ids = STICKER_ITEMS.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length);
});

test('the garage stickers come from the chip-items catalogue icons', () => {
    const garage = stickersOf('garage');
    // A representative set spanning vehicles, parts, accessories, paints, decals, shelf.
    for (const id of ['9kcar', '9kship', 'decal-star', 'paint-classic', 'shelf-globe']) {
        assert.ok(garage.some((s) => s.id === id), `missing garage sticker ${id}`);
    }
    for (const s of garage) {
        assert.match(s.art, /^\/brand\/chip-items\/.+-icon\.svg$/, `${s.id} art is not a chip-items icon`);
    }
});

test('the family stickers are the ten portraits', () => {
    const family = stickersOf('family');
    assert.equal(family.length, 10);
    for (const s of family) {
        assert.match(s.art, /^\/brand\/chip-fox\/family\/.+\.svg$/, `${s.id} art is not a family portrait`);
    }
});

test('the station stickers are the ten pieces, as inline SVG', () => {
    const station = stickersOf('station');
    assert.equal(station.length, 10);
    const ids = station.map((s) => s.id).sort();
    assert.deepEqual(ids, [
        'car-bay', 'lights', 'microscope', 'orrery', 'radio',
        'records', 'star-map', 'telescope', 'window', 'workbench',
    ].sort());
});

test('removing a sticker leaves the others in place', () => {
    const list = [
        { id: 'a', target: 'laptop' as const, stickerId: 'x', art: '', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, size: 1, rotation: 0 },
        { id: 'b', target: 'phone' as const, stickerId: 'y', art: '', x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, size: 1, rotation: 0 },
    ];
    const after = removeSticker(list, 'a');
    assert.equal(after.length, 1);
    assert.equal(after[0].id, 'b');
});

test('the copy has every group and target label in both shipped languages', () => {
    for (const copy of [STICKER_COPY_VI, STICKER_COPY_EN]) {
        for (const g of STICKER_GROUPS) {
            assert.ok(copy.group[g.id], `missing group label ${g.id}`);
        }
        for (const t of TARGET_OBJECTS) {
            assert.ok(copy.target[t.id], `missing target label ${t.id}`);
        }
    }
});

test('the sticker preview is a preview only: no buy, spend or random language', () => {
    // The copy must not promise anything bought, spent, rare or time-limited.
    const forbidden = ['mua', 'tiêu', 'chỉ còn', 'sắp hết', 'hiếm', 'may rủi', 'buy', 'spend', 'rare'];
    for (const copy of [STICKER_COPY_VI, STICKER_COPY_EN]) {
        const text = JSON.stringify(copy).toLowerCase();
        for (const w of forbidden) assert.ok(!text.includes(w), `copy mentions "${w}"`);
    }
});
