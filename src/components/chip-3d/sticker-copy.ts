/**
 * Wording of the sticker preview (docs/nghiep-vu/142-xem-truoc-in-sticker.md).
 * Vietnamese and English ship with the page; the other ten languages are in
 * copy-locales/, loaded when chosen.
 *
 * Writing rules: this is a preview only. Say what the player does (pick a sticker,
 * drop it on an object), never that anything is bought, spent or rare.
 */
import { useLanguage } from '@/src/context/languageContext';
import { usePageCopy, type CopyLoaders } from '@/src/lib/i18n/use-page-copy';

const vi = {
    title: 'Xem trước in sticker',
    lead: 'Chọn một hình trong kho vật phẩm của Chip, thả lên Laptop, Điện Thoại hay hộp để xem trước khi in.',
    inventory: 'Kho sticker của Chip',
    group: {
        garage: 'Garage',
        station: 'Trạm',
        family: 'Họ nhà Cún',
    },
    target: {
        laptop: 'Laptop',
        phone: 'Điện Thoại',
        box: 'Hộp',
    },
    pickSticker: 'Chọn sticker, rồi bấm vào đối tượng để in thử.',
    placed: 'Đã in thử {n} sticker',
    remove: 'Bỏ sticker này',
    clear: 'Bỏ hết',
    empty: 'Chưa in thử sticker nào. Chọn một hình ở trên và bấm lên đối tượng.',
    hint: 'Kéo để xoay nhìn, Ctrl + bánh lăn để thu phóng.',
    loading: 'Chip đang mở xem trước sticker…',
};

const en: typeof vi = {
    title: 'Sticker print preview',
    lead: 'Pick a picture from Chip\'s item inventory and drop it on the Laptop, the Phone or the box to see how it prints.',
    inventory: "Chip's sticker inventory",
    group: {
        garage: 'Garage',
        station: 'Station',
        family: 'The family',
    },
    target: {
        laptop: 'Laptop',
        phone: 'Phone',
        box: 'Box',
    },
    pickSticker: 'Pick a sticker, then tap an object to print it on.',
    placed: '{n} sticker(s) printed',
    remove: 'Remove this sticker',
    clear: 'Remove all',
    empty: 'No sticker printed yet. Pick a picture above and tap an object.',
    hint: 'Drag to look around, Ctrl + scroll to zoom.',
    loading: 'Chip is opening the sticker preview…',
};

export type StickerCopy = typeof vi;

const loaders: CopyLoaders<StickerCopy> = {
    zh: () => import('./copy-locales/zh'),
    es: () => import('./copy-locales/es'),
    hi: () => import('./copy-locales/hi'),
    ar: () => import('./copy-locales/ar'),
    fr: () => import('./copy-locales/fr'),
    pt: () => import('./copy-locales/pt'),
    ru: () => import('./copy-locales/ru'),
    ja: () => import('./copy-locales/ja'),
    ko: () => import('./copy-locales/ko'),
    it: () => import('./copy-locales/it'),
};

export function useStickerCopy() {
    const { locale } = useLanguage();
    return usePageCopy(locale, vi, en, loaders);
}

/** For tests and tools: the two languages that ship together. */
export const STICKER_COPY_VI = vi;
export const STICKER_COPY_EN = en;
