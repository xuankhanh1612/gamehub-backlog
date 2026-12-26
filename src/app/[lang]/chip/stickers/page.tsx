import { Navbar } from '@/src/components/navbar/navbar';
import { Footer } from '@/src/components/footer';
import { ChipTabs } from '@/src/components/chip/chip-tabs';
import { View3D } from '@/src/components/chip-3d/view-3d';
import { StickerFallback } from './sticker-fallback';
import { metadataFor, seoMetadata } from '@/src/lib/seo/meta';

export const generateMetadata = metadataFor((locale) => seoMetadata('chipStickers', undefined, { locale }));

/**
 * Xem trước in sticker (docs/nghiep-vu/142-xem-truoc-in-sticker.md): pick a picture from
 * Chip's item inventory and preview it printed on the Laptop, the Phone or the box.
 * The 3D view loads on the "3D" press; the 2D fallback states the page and points at it.
 */
export default function ChipStickersPage() {
    return (
        <main className="relative min-h-screen bg-background pt-20 sm:pt-32 lg:pt-24">
            <Navbar />
            <ChipTabs current="/chip/stickers" width="max-w-[1680px] px-4 lg:px-6 2xl:px-8" />
            <View3D layout="sticker" width="max-w-[1680px] px-4 lg:px-6 2xl:px-8">
                <StickerFallback />
            </View3D>
            <Footer />
        </main>
    );
}
