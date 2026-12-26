/**
 * Xem trước in sticker lên Laptop, Điện Thoại, hộp cho Chip (docs/nghiep-vu/142-xem-truoc-in-sticker.md).
 *
 * Pure data, no React, no database: safe on the server, in tests and in the browser.
 * The sticker artwork comes from Chip's own item inventory — the same pictures the
 * Garage, the Station and the family tree already draw:
 *   - garage:  the `<id>-icon.svg` grid tiles in public/brand/chip-items/
 *   - family:  the portraits in public/brand/chip-fox/family/
 *   - station: the ten pieces have no 2D file (they are drawn in 3D), so each gets a
 *              small flat inline SVG here, in the same sticker style.
 *
 * The three target objects (Laptop, Điện Thoại, hộp) are drawn by the 3D scene
 * (src/components/chip-3d/sticker-scene.ts). Nothing here is random, bought or spent:
 * this is a preview only, the stickers are not a currency and do not change any score.
 */

/** Which of Chip's three pages a sticker's picture comes from. */
export type StickerGroup = 'garage' | 'station' | 'family';

/** A sticker the player can drag onto a target object to preview the print. */
export interface StickerItem {
    id: string;
    group: StickerGroup;
    /** Artwork: a path to a static SVG file, or a `data:image/svg+xml,...` URL. */
    art: string;
}

/** Order the inventory is shown in, and the words for each group. */
export const STICKER_GROUPS: readonly { id: StickerGroup; labelKey: string }[] = [
    { id: 'garage', labelKey: 'chip.sticker.group.garage' },
    { id: 'station', labelKey: 'chip.sticker.group.station' },
    { id: 'family', labelKey: 'chip.sticker.group.family' },
] as const;

const CHIP_ITEMS = '/brand/chip-items';
const CHIP_FOX = '/brand/chip-fox/family';

/**
 * Garage stickers: the grid-tile pictures of Chip's items. One flat icon each, the
 * same art the Garage shows in its grid — vehicles, ship parts, accessories, paints,
 * decals and the shelf. A representative set, all from the existing catalogue.
 */
const GARAGE_STICKERS: readonly string[] = [
    '9kcar',
    '9kship',
    'plow',
    'part-frame',
    'part-hull',
    'part-engines',
    'part-nose',
    'part-solar',
    'part-dish',
    'backpack',
    'beanie',
    'goggles',
    'hat-builder',
    'helmet',
    'headband',
    'parka',
    'scarf-blue',
    'scarf-voyage',
    'scarf-winter',
    'sunglasses',
    'paint-classic',
    'paint-sunset',
    'paint-night',
    'paint-snow',
    'decal-star',
    'decal-ship',
    'decal-earth',
    'decal-boot',
    'decal-rings',
    'decal-blossom',
    'shelf-globe',
    'shelf-logbook',
    'shelf-trophy',
    'shelf-moon-rock',
] as const;

/** Family stickers: the ten portraits of Họ nhà Cún. */
const FAMILY_FILE: Record<string, string> = {
    grandpa: 'grandpa',
    grandma: 'grandma',
    dad: 'dad',
    mom: 'mom',
    brotherInLaw: 'brother-in-law',
    sister: 'sister',
    chip: 'chip',
    brother: 'brother',
    niece: 'niece',
    nephew: 'nephew',
};

/**
 * Station stickers: the ten pieces of the Trạm. They have no 2D file (the room draws
 * them in 3D), so each gets a small flat inline SVG in the sticker style — a coloured
 * shape with a dark outline on a transparent background, the same look as the Garage
 * icons. Drawn from the piece's own 3D shape (src/components/chip-3d/scene.ts).
 */
const STATION_SVG: Record<string, string> = {
    lights: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M50 14a26 26 0 0 0-16 46v8h32v-8a26 26 0 0 0-16-46Z" fill="#FBBF24" stroke="#1E1B4B" stroke-width="3" stroke-linejoin="round"/><rect x="42" y="70" width="16" height="8" rx="2" fill="#1E1B4B"/><path d="M50 86v8" stroke="#1E1B4B" stroke-width="3" stroke-linecap="round"/></svg>',
    radio: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="26" y="52" width="48" height="34" rx="6" fill="#F97316" stroke="#1E1B4B" stroke-width="3"/><rect x="34" y="60" width="32" height="14" rx="2" fill="#1E1B4B"/><path d="M50 52V28" stroke="#1E1B4B" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="24" r="5" fill="#FBBF24" stroke="#1E1B4B" stroke-width="3"/></svg>',
    microscope: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="28" y="70" width="44" height="10" rx="3" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><path d="M50 70V44" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="40" r="12" fill="#60A5FA" stroke="#1E1B4B" stroke-width="3"/><path d="M62 44l14-8" stroke="#34448C" stroke-width="4" stroke-linecap="round"/></svg>',
    telescope: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="34" y="30" width="10" height="48" rx="3" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><circle cx="39" cy="44" r="14" fill="#1E1B4B"/><circle cx="39" cy="44" r="9" fill="#0EA5E9"/><path d="M60 50l22-14" stroke="#34448C" stroke-width="5" stroke-linecap="round"/></svg>',
    workbench: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="18" y="52" width="64" height="12" rx="3" fill="#F97316" stroke="#1E1B4B" stroke-width="3"/><rect x="24" y="64" width="8" height="22" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><rect x="68" y="64" width="8" height="22" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><rect x="42" y="38" width="16" height="14" rx="2" fill="#2563EB" stroke="#1E1B4B" stroke-width="3"/></svg>',
    window: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="22" y="20" width="56" height="60" rx="6" fill="#0A1650" stroke="#F4F6FF" stroke-width="4"/><circle cx="38" cy="38" r="3" fill="#FBBF24"/><circle cx="62" cy="34" r="2" fill="#FBBF24"/><circle cx="50" cy="52" r="2.5" fill="#FBBF24"/><circle cx="40" cy="66" r="2" fill="#FBBF24"/><path d="M22 50h56M50 20v60" stroke="#F4F6FF" stroke-width="3"/></svg>',
    orrery: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="46" y="64" width="8" height="20" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><circle cx="50" cy="48" r="22" fill="none" stroke="#34448C" stroke-width="2.5"/><circle cx="50" cy="48" r="6" fill="#FBBF24" stroke="#1E1B4B" stroke-width="2.5"/><circle cx="72" cy="48" r="4" fill="#3B82F6" stroke="#1E1B4B" stroke-width="2"/><circle cx="30" cy="48" r="3" fill="#EF6B4A" stroke="#1E1B4B" stroke-width="2"/><circle cx="50" cy="26" r="3" fill="#F5C26B" stroke="#1E1B4B" stroke-width="2"/></svg>',
    records: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="24" y="58" width="52" height="28" rx="4" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><rect x="32" y="44" width="10" height="14" rx="1" fill="#60A5FA"/><rect x="46" y="34" width="10" height="24" rx="1" fill="#FBBF24"/><rect x="60" y="48" width="10" height="10" rx="1" fill="#34D399"/></svg>',
    'star-map': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="28" y="28" width="44" height="44" rx="6" fill="#2563EB" stroke="#1E1B4B" stroke-width="3"/><path d="M36 64l14-20 14 14" stroke="#FBBF24" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="36" cy="64" r="3" fill="#FBBF24"/><circle cx="64" cy="58" r="3" fill="#FBBF24"/><circle cx="36" cy="44" r="2.5" fill="#FBBF24"/></svg>',
    'car-bay': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="16" y="40" width="68" height="34" rx="8" fill="#F4F6FF" stroke="#1E1B4B" stroke-width="3"/><path d="M28 40v-8h24a8 8 0 0 1 8 8v8" fill="none" stroke="#1E1B4B" stroke-width="3"/><circle cx="32" cy="74" r="6" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/><circle cx="68" cy="74" r="6" fill="#34448C" stroke="#1E1B4B" stroke-width="3"/></svg>',
};

function dataUrl(svg: string): string {
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The full sticker inventory, in display order: garage, then station, then family. */
export const STICKER_ITEMS: readonly StickerItem[] = [
    ...GARAGE_STICKERS.map((id) => ({ id, group: 'garage' as const, art: `${CHIP_ITEMS}/${id}-icon.svg` })),
    ...(Object.keys(STATION_SVG) as string[]).map((id) => ({ id, group: 'station' as const, art: dataUrl(STATION_SVG[id]) })),
    ...(Object.keys(FAMILY_FILE) as string[]).map((id) => ({ id, group: 'family' as const, art: `${CHIP_FOX}/${FAMILY_FILE[id]}.svg` })),
];

/** Stickers of one group, in inventory order. */
export function stickersOf(group: StickerGroup): StickerItem[] {
    return STICKER_ITEMS.filter((s) => s.group === group);
}

/** The three target objects a sticker can be previewed on. */
export type TargetObject = 'laptop' | 'phone' | 'box';

export const TARGET_OBJECTS: readonly { id: TargetObject; labelKey: string }[] = [
    { id: 'laptop', labelKey: 'chip.sticker.target.laptop' },
    { id: 'phone', labelKey: 'chip.sticker.target.phone' },
    { id: 'box', labelKey: 'chip.sticker.target.box' },
] as const;

/** A sticker placed on a target object: where, and which picture. */
export interface PlacedSticker {
    /** Stable id so the list and the scene agree on one sticker. */
    id: string;
    target: TargetObject;
    stickerId: string;
    /** The artwork, so the scene can load its texture. */
    art: string;
    /** Position on the object's surface, in the object's own local units. */
    x: number;
    y: number;
    z: number;
    /** Outward normal of the face, in the object's local frame. */
    nx: number;
    ny: number;
    nz: number;
    /** Size of the printed sticker, relative to the object (0.3..1). */
    size: number;
    /** Rotation in degrees. */
    rotation: number;
}

/** A sticker lifted off a target object. */
export function removeSticker(list: PlacedSticker[], id: string): PlacedSticker[] {
    return list.filter((s) => s.id !== id);
}
