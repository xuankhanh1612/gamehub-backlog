'use client';

/**
 * The 2D fallback of the sticker preview (docs/nghiep-vu/142-xem-truoc-in-sticker.md),
 * shown until the player presses "3D" (or if WebGL is unavailable). It states what the
 * page is and points at the 3D view; the full interaction lives in the 3D stage.
 */
import { useStickerCopy } from '@/src/components/chip-3d/sticker-copy';

export function StickerFallback() {
    const c = useStickerCopy();
    return (
        <div className="mx-auto w-full pb-10">
            <h1 className="text-2xl font-bold text-color_main sm:text-3xl">{c.title}</h1>
            <p className="mt-2 max-w-2xl text-color_text">{c.lead}</p>
            <p className="mt-4 rounded-xl border border-border_detail bg-color_sec px-4 py-3 text-sm text-color_text">
                {c.pickSticker}
            </p>
        </div>
    );
}
