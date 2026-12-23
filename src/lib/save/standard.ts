/**
 * The Game9K save standard, version 1 (docs/nghiep-vu/107-luu-tien-trinh-game.md §3): what a game hands to
 * G9K.save() and gets back from G9K.load(). One shape for Game9K's own games and every studio's:
 *
 *   { version, level?, score?, progress?, done?, data?, round? }
 *
 * `data` stays from round to round; `round` is the unfinished round, left out when a visit must start a new
 * one (a challenge, today's daily game). Pure: the play page, the API, the checker on /playground/test-game
 * and the tests read the same rules. public/g/g9k.js repeats them, so a game's author sees the reason at once.
 */

/** Bytes of the whole save as JSON (UTF-8). Half of what a page may still send while it closes (64 KB). */
export const SAVE_MAX_BYTES = 32_768;
export const SAVE_FIELDS = ['version', 'level', 'score', 'progress', 'done', 'data', 'round'] as const;
const NUMBERS = ['level', 'score', 'progress'] as const;
export const SAVE_VERSION_MAX = 9999;
const NUMBER_MAX = 1e12;
/** The other copy is "clearly further" when its progress is more than this share ahead. */
const AHEAD = 0.1;

export interface GameSave {
    /** The game's own number for the shape of data and round. */
    version: number;
    level?: number | null;
    score?: number | null;
    /** Only grows while the player gets further. */
    progress?: number | null;
    /** Nothing is left to play: the save is kept, the game is not listed as unfinished. */
    done?: boolean;
    data?: unknown;
    round?: unknown;
}

export type SaveProblem = 'json' | 'field' | 'version' | 'number' | 'done' | 'size' | 'text' | 'personal';
export interface SaveReport {
    save: GameSave | null;
    error: SaveProblem | null;
    /** The field at fault, when there is one. */
    field?: string;
    bytes: number;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const EMAIL = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i;
/** Postgres keeps neither NUL nor half an emoji in jsonb; JSON.stringify writes both as escapes. */
const UNSTORABLE = /\\u(0000|d[89a-f][0-9a-f]{2})/i;

/** Text or an object from a game: the save as plain JSON, or what is wrong with it. */
export function checkSave(input: unknown): SaveReport {
    let text: string | undefined;
    let raw: unknown;
    try {
        raw = typeof input === 'string' ? JSON.parse(input) : input;
        text = JSON.stringify(raw);
        // A copy without functions, dates or anything else that is not JSON.
        raw = text === undefined ? undefined : JSON.parse(text);
    } catch {
        return { save: null, error: 'json', bytes: 0 };
    }
    if (!isObject(raw) || text === undefined) return { save: null, error: 'json', bytes: 0 };
    const bytes = new TextEncoder().encode(text).length;
    const no = (error: SaveProblem, field?: string): SaveReport => ({ save: null, error, bytes, ...(field ? { field } : {}) });
    const extra = Object.keys(raw).find((k) => !(SAVE_FIELDS as readonly string[]).includes(k));
    if (extra !== undefined) return no('field', extra.slice(0, 40));
    if (!Number.isInteger(raw.version) || (raw.version as number) < 1 || (raw.version as number) > SAVE_VERSION_MAX) return no('version');
    for (const f of NUMBERS) {
        const n = raw[f];
        if (n !== undefined && n !== null && (!Number.isInteger(n) || (n as number) < 0 || (n as number) > NUMBER_MAX)) return no('number', f);
    }
    if (raw.done !== undefined && typeof raw.done !== 'boolean') return no('done');
    if (bytes > SAVE_MAX_BYTES) return no('size');
    if (UNSTORABLE.test(text)) return no('text');
    if (EMAIL.test(text)) return no('personal');
    return { save: raw as unknown as GameSave, error: null, bytes };
}

/** Only a version: a game says this when its round is over and it has nothing else to keep. */
export const isEmpty = (s: GameSave | null | undefined): boolean =>
    !s || ([s.level, s.score, s.progress, s.data, s.round] as unknown[]).every((v) => v === undefined || v === null);

/** `a` is clearly further than `b`: a higher level, else more progress (or score) by over a tenth. */
export function clearlyFurther(a: GameSave | null, b: GameSave | null): boolean {
    if (isEmpty(a)) return false;
    if (isEmpty(b)) return true;
    const level = (a!.level ?? 0) - (b!.level ?? 0);
    if (level !== 0) return level > 0;
    const of = (s: GameSave) => s.progress ?? s.score ?? 0;
    return of(a!) - of(b!) > of(b!) * AHEAD;
}

/** A save without its round. When neither data nor level is left, its score was that round's and goes with it. */
function lasting({ round: _round, ...rest }: GameSave): GameSave {
    return rest.data == null && rest.level == null ? { version: rest.version } : rest;
}
/** What a visit that must start a new round gets: everything but the unfinished round. */
export function withoutRound(s: GameSave | null): GameSave | null {
    const rest = s && lasting(s);
    return isEmpty(rest) ? null : rest;
}

/** A save made during such a visit: what stays is the new one's, the unfinished round is still the old one. */
export function keepRound(kept: GameSave | null, next: GameSave): GameSave {
    if (!kept) return lasting(next);
    const { round: _new, ...rest } = next;
    const most = (a?: number | null, b?: number | null) => (a == null ? b : b == null ? a : Math.max(a, b));
    return {
        ...rest,
        data: rest.data ?? kept.data,
        level: most(kept.level, rest.level),
        progress: most(kept.progress, rest.progress),
        score: kept.round != null ? kept.score : rest.score,
        ...(kept.round != null ? { round: kept.round } : {}),
    };
}

/** One game in "Đang chơi dở" and one side of the question when two devices differ. */
export interface SaveBrief {
    level: number | null;
    score: number | null;
    /** ISO, server time where it is known. */
    at: string;
}
export const briefOf = (s: GameSave | null, at: string): SaveBrief => ({ level: s?.level ?? null, score: s?.score ?? null, at });
