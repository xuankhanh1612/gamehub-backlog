'use client';

/**
 * The sticker preview stage (docs/nghiep-vu/142-xem-truoc-in-sticker.md): a 3D view of
 * Chip's Laptop, Điện Thoại and hộp, with his item inventory as the sticker source.
 * Pick a sticker, tap an object to print it on, tap a printed sticker to remove it.
 *
 * The scene is loaded only when the stage mounts (three.js is heavy); if WebGL or the
 * code does not load, the stage reports failure and the page falls back to 2D. Nothing
 * is stored: the placed stickers live in React state for this visit only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
    STICKER_GROUPS,
    STICKER_ITEMS,
    TARGET_OBJECTS,
    removeSticker,
    stickersOf,
    type PlacedSticker,
    type StickerGroup,
    type StickerItem,
} from '@/src/lib/chip/sticker-preview';
import { useStickerCopy } from './sticker-copy';

type SceneApi = ReturnType<typeof import('./sticker-scene').createStickerScene>;

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-color_accent';
const TAB = 'min-h-11 rounded-full border px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-color_accent';

/** Read an SVG's aspect ratio from its markup (or a file's natural size). */
function aspectOf(art: string): number {
    if (art.startsWith('data:image/svg+xml,')) {
        const svg = decodeURIComponent(art.slice('data:image/svg+xml,'.length));
        const vb = /viewBox="([^"]+)"/.exec(svg)?.[1];
        if (vb) {
            const [, , w, h] = vb.split(/\s+/).map(Number);
            if (w && h) return w / h;
        }
        return 1;
    }
    return 1;
}

export function StickerStage({ onFail }: { onFail: () => void }) {
    const c = useStickerCopy();
    const canvas = useRef<HTMLCanvasElement>(null);
    const scene = useRef<SceneApi | null>(null);
    const armedRef = useRef<StickerItem | null>(null);
    const [armed, setArmed] = useState<StickerItem | null>(null);
    const [placed, setPlaced] = useState<PlacedSticker[]>([]);
    const [group, setGroup] = useState<StickerGroup>('garage');

    const items = stickersOf(group);

    // Keep the ref in sync so the scene's drop callback always sees the armed sticker.
    useEffect(() => {
        armedRef.current = armed;
    }, [armed]);

    // Build the scene once; rebuild the placed stickers whenever the list changes.
    useEffect(() => {
        if (!canvas.current) return;
        let live = true;
        import('./sticker-scene')
            .then(({ createStickerScene }) => {
                if (!live || !canvas.current) return;
                const api = createStickerScene(
                    canvas.current,
                    (hit, size) => {
                        const item = armedRef.current;
                        if (!item) return;
                        setPlaced((list) => [
                            ...list,
                            {
                                id: `${item.id}-${Date.now()}-${list.length}`,
                                target: hit.target,
                                stickerId: item.id,
                                art: item.art,
                                x: hit.x,
                                y: hit.y,
                                z: hit.z,
                                nx: hit.nx,
                                ny: hit.ny,
                                nz: hit.nz,
                                size,
                                rotation: 0,
                            },
                        ]);
                    },
                    (id) => {
                        if (id) setPlaced((list) => removeSticker(list, id));
                    },
                );
                scene.current = api;
                api.setPlaced(placed);
            })
            .catch(() => {
                if (!live) return;
                onFail();
            });
        return () => {
            live = false;
            scene.current?.dispose();
            scene.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        scene.current?.setPlaced(placed);
    }, [placed]);

    // Show / hide the drag preview when a sticker is armed / disarmed.
    useEffect(() => {
        if (!scene.current) return;
        if (armed) scene.current.showDrag(armed.art, aspectOf(armed.art));
        else scene.current.hideDrag();
    }, [armed]);

    const arm = useCallback((item: StickerItem) => {
        setArmed((cur) => (cur?.id === item.id ? null : item));
    }, []);

    const placedCount = placed.length;

    return (
        <section aria-label={c.title} className="overflow-hidden rounded-2xl border border-border_detail bg-[#070a1f]">
            <canvas
                ref={canvas}
                aria-label={c.title}
                role="img"
                className="block aspect-square w-full cursor-grab touch-pan-y sm:aspect-[16/10]"
            />

            {/* The target objects, as a selector and a hint. */}
            <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
                <span className="text-sm font-semibold text-amber-300">{c.target.laptop} · {c.target.phone} · {c.target.box}</span>
                <span className="text-xs text-slate-400">{c.hint}</span>
            </div>

            {/* The placed stickers, with a clear-all when there are any. */}
            <div className="flex items-center gap-2 px-3 pt-2">
                <span className="text-xs text-slate-400">{c.placed.replace('{n}', String(placedCount))}</span>
                {placedCount > 0 && (
                    <button
                        type="button"
                        onClick={() => setPlaced([])}
                        className={`${TAB} border-white/20 text-slate-200 hover:border-amber-300 hover:text-amber-300`}
                    >
                        {c.clear}
                    </button>
                )}
                {armed && (
                    <button
                        type="button"
                        onClick={() => setArmed(null)}
                        className={`${TAB} border-amber-300 text-amber-300`}
                    >
                        {c.pickSticker}
                    </button>
                )}
            </div>
            {placedCount === 0 && !armed && (
                <p className="px-3 py-1 text-xs text-slate-500">{c.empty}</p>
            )}

            {/* The inventory: one group at a time, as a row of sticker tiles. */}
            <div className="px-3 pb-3">
                <div className="flex flex-wrap gap-2">
                    {STICKER_GROUPS.map((g) => (
                        <button
                            key={g.id}
                            type="button"
                            aria-pressed={group === g.id}
                            onClick={() => setGroup(g.id)}
                            className={`${TAB} ${
                                group === g.id
                                    ? 'border-color_reverse bg-color_reverse text-color_main'
                                    : 'border-white/20 text-slate-200 hover:border-amber-300'
                            }`}
                        >
                            {c.group[g.id]}
                        </button>
                    ))}
                </div>
                <p className="pt-2 text-xs text-slate-400">{c.pickSticker}</p>
                <ul className="flex flex-wrap gap-2 pt-2">
                    {items.map((item) => {
                        const on = armed?.id === item.id;
                        return (
                            <li key={item.id}>
                                <button
                                    type="button"
                                    aria-pressed={on}
                                    aria-label={item.id}
                                    onClick={() => arm(item)}
                                    title={item.id}
                                    className={`flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border-2 transition-colors ${
                                        on
                                            ? 'border-amber-300 bg-white/10'
                                            : 'border-white/15 bg-white/5 hover:border-amber-300'
                                    } ${FOCUS}`}
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element -- small SVG tile, nothing to optimise */}
                                    <img src={item.art} alt="" draggable={false} className="h-14 w-14 object-contain" />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </div>
        </section>
    );
}

/** The target objects, exported for the page's selector if needed. */
export { TARGET_OBJECTS, STICKER_ITEMS };
