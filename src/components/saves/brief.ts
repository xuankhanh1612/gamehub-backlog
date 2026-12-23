import type { SaveBrief } from '@/src/lib/save/standard';
import type { SavesCopy } from './copy';

/** "Màn 4 · 1.200 điểm", with what the game told; '' when it told neither. */
export function progressLine(b: Pick<SaveBrief, 'level' | 'score'>, c: SavesCopy, locale: string): string {
    const n = (x: number) => x.toLocaleString(locale);
    return [b.level ? c.level.replace('{n}', n(b.level)) : '', b.score ? c.score.replace('{n}', n(b.score)) : ''].filter(Boolean).join(' · ');
}
