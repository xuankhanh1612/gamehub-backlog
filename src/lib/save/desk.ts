/**
 * The play page's side of G9K.load / G9K.save / G9K.clearSave (docs/nghiep-vu/107-luu-tien-trinh-game.md §4).
 * One desk per open game: it answers the frame, keeps each save in IndexedDB, and sends an account's saves to
 * the server now and then. Free of React; loaded by use-game-save.ts only when a game asks for its save.
 *
 * A save is for playing on and nothing else: no score, record, XP or challenge is read from it.
 */
import { inTx } from '@/src/lib/player/db';
import { authHeaders } from '@/src/lib/player/sync';
import type { ActiveIdentity } from '@/src/lib/player/types';
import { readSave, writeSave, type LocalSave } from './book';
import { readCloud, writeCloud } from './cloud';
import { decide, type RemoteSave } from './decide';
import { briefOf, checkSave, clearlyFurther, isEmpty, keepRound, withoutRound, type SaveBrief } from './standard';

/** An account's save goes to the server this long after the last one; a new level goes sooner; leaving the page, at once. */
const PUSH_EVERY_MS = 30_000;
const PUSH_LEVEL_MS = 5_000;
const DAILY_WAIT_MS = 1_500;

/** Why this visit starts a new round while an unfinished one is kept. */
export type FreshReason = 'challenge' | 'daily';

export interface DeskOptions {
    game: string;
    /** The visit answers a friend's challenge: always a new round. */
    challenge: boolean;
    reply: (message: Record<string, unknown>) => void;
    /** The player chooses between two copies that grew apart. */
    ask: (here: SaveBrief, there: SaveBrief) => Promise<'here' | 'there'>;
    /** The player, once known; null when that takes too long. */
    identity: () => Promise<ActiveIdentity | null>;
    onFresh?: (why: FreshReason | null) => void;
    fetchImpl?: typeof fetch;
    now?: () => number;
}

export interface SaveDesk {
    load: (own: unknown) => Promise<void>;
    save: (state: unknown, moved?: boolean) => Promise<void>;
    clear: () => Promise<void>;
    /** The tab hides or the page is left: what the account has not seen goes now. */
    leave: () => void;
}

export function createDesk(o: DeskOptions): SaveDesk {
    const now = o.now ?? Date.now;
    const fetchImpl = o.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    const iso = () => new Date(now()).toISOString();
    let owner: Exclude<ActiveIdentity, { kind: 'ephemeral' }> | null = null;
    let local: LocalSave | null = null;
    let fresh: FreshReason | null = null;
    let answered = false;
    /** The account's copy is clearly further: this one stays here and the player is asked at the next opening. */
    let held = false;
    let pushedAt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let timerAt = 0;
    let pushing: Promise<void> | null = null;
    let writes: Promise<unknown> = Promise.resolve();

    /** One write at a time; while one runs, only the newest state waits. */
    let queued = false;
    function keep(): Promise<unknown> {
        if (queued) return writes;
        queued = true;
        writes = writes
            .catch(() => undefined)
            .then(() => {
                queued = false;
                const [row, id] = [local, owner];
                return row && id ? inTx(['meta'], 'readwrite', (tx) => writeSave(tx, id.playerId, row)) : undefined;
            });
        return writes;
    }

    /**
     * The account has `rev` now. Only that is noted on the row as it stands: this answer may come after the
     * page was left and the game opened again, with a newer save already written.
     */
    async function seen(playerId: string, rev: number, at: string): Promise<void> {
        await writes.catch(() => undefined);
        await inTx(['meta'], 'readwrite', async (tx) => {
            const row = await readSave(tx, playerId, o.game);
            if (row) await writeSave(tx, playerId, { ...row, base: rev, dirty: row.at !== at });
        });
    }

    async function push(keepalive = false): Promise<void> {
        if (timer) clearTimeout(timer);
        timer = null;
        if (owner?.kind !== 'account' || !local?.dirty || held) return;
        if (pushing && !keepalive) return pushing;
        const { playerId } = owner;
        const run = async () => {
            let aside = false;
            for (let turn = 0; turn < 2; turn++) {
                const sent: LocalSave = local!;
                pushedAt = now();
                const r = await writeCloud(playerId, { game: o.game, state: sent.state, base: sent.base, keep: aside }, { keepalive, fetchImpl });
                if (!r || !local) return;
                if ('rev' in r) {
                    local = { ...local, base: r.rev, dirty: local !== sent };
                    await seen(playerId, r.rev, sent.at).catch(() => undefined);
                    return;
                }
                // Another device saved meanwhile. Never over a copy that is clearly further; otherwise the server puts that one aside.
                if (clearlyFurther(r.conflict.state, local.state)) {
                    held = true;
                    return;
                }
                local = { ...local, base: r.conflict.rev };
                aside = true;
            }
        };
        pushing = run().finally(() => {
            pushing = null;
        });
        return pushing;
    }
    function pushSoon(gap: number) {
        if (owner?.kind !== 'account' || held) return;
        const at = Math.max(now() + 1_000, pushedAt + gap);
        if (timer && timerAt <= at) return;
        if (timer) clearTimeout(timer);
        timerAt = at;
        timer = setTimeout(() => void push(), at - now());
    }

    /** Today's daily challenge is this game and is still open: it is played with a new round. */
    async function dailyOpen(id: ActiveIdentity): Promise<boolean> {
        try {
            const signal = 'timeout' in AbortSignal ? AbortSignal.timeout(DAILY_WAIT_MS) : undefined;
            const r = await fetchImpl('/api/daily', { headers: authHeaders(id), credentials: 'same-origin', cache: 'no-store', signal });
            if (!r.ok) return false;
            const d = (await r.json()) as { challenge: { gameSlug: string } | null; progress: { done: boolean } | null };
            return d.challenge?.gameSlug === o.game && !d.progress?.done;
        } catch {
            return false;
        }
    }

    async function load(own: unknown): Promise<void> {
        // ↻ or a new frame: what the last one said is written first.
        answered = false;
        await writes.catch(() => undefined);
        await pushing?.catch(() => undefined);
        held = false;
        const id = await o.identity();
        const off = () => {
            owner = null;
            fresh = o.challenge ? 'challenge' : null;
            o.reply({ type: 'g9k:restore', off: true, fresh: o.challenge });
        };
        if (!id || id.ephemeral) return off();
        owner = id;
        try {
            local = await inTx(['meta'], 'readonly', (tx) => readSave(tx, id.playerId, o.game));
        } catch {
            return off();
        }
        const before = local;

        // Played while the game stood alone (offline page): taken in unless the page has one clearly further.
        const alone = own as { state?: unknown; at?: unknown } | null | undefined;
        const mine = alone && typeof alone.at === 'number' && Number.isFinite(alone.at) ? checkSave(alone.state).save : null;
        if (mine && (!local || (alone!.at as number) > Date.parse(local.at)) && !clearlyFurther(local?.state ?? null, mine))
            local = { game: o.game, state: mine, at: new Date(Math.min(alone!.at as number, now())).toISOString(), base: local?.base ?? null, dirty: true, ...(local?.state ? { prev: { state: local.state, at: local.at } } : {}) };

        if (id.kind === 'account') {
            const cloud = await readCloud(o.game, fetchImpl);
            if (cloud) await settle(cloud.save, cloud.offsetMs);
        }
        const why: FreshReason | null = o.challenge ? 'challenge' : local?.state?.round != null && (await dailyOpen(id)) ? 'daily' : null;
        fresh = why;
        o.onFresh?.(local?.state?.round != null ? why : null);
        if (local !== before) void keep().catch(() => undefined);
        answered = true;
        const state = local?.state ?? null;
        o.reply({ type: 'g9k:restore', state: why ? withoutRound(state) : state, known: local !== null, fresh: why !== null });
        if (local?.dirty) pushSoon(PUSH_LEVEL_MS);
    }

    async function settle(remote: RemoteSave | null, offsetMs: number): Promise<void> {
        let pick = decide(local, remote, offsetMs);
        if (pick === 'ask' && local && remote) pick = (await o.ask(briefOf(local.state, new Date(Date.parse(local.at) + offsetMs).toISOString()), briefOf(remote.state, remote.at))) === 'here' ? 'local' : 'remote';
        if (!remote) return;
        if (pick === 'remote') {
            const aside = local?.dirty && local.state ? { prev: { state: local.state, at: local.at } } : local?.prev ? { prev: local.prev } : {};
            local = { game: o.game, state: remote.state, at: remote.at, base: remote.rev, dirty: false, ...aside };
        } else if (local && local.base !== remote.rev) {
            // The server keeps the copy that was not chosen (keep: true below), and so does this device.
            const chosen = pick === 'local';
            local = { ...local, base: remote.rev, dirty: chosen, ...(chosen && remote.state ? { prev: { state: remote.state, at: remote.at } } : {}) };
            if (chosen && owner) {
                const r = await writeCloud(owner.playerId, { game: o.game, state: local.state, base: remote.rev, keep: true }, { fetchImpl });
                if (r && 'rev' in r) local = { ...local, base: r.rev, dirty: false };
            }
        }
    }

    async function save(input: unknown, moved = false): Promise<void> {
        if (!answered || !owner) return;
        const { save: state, error } = checkSave(input);
        if (!state) return o.reply({ type: 'g9k:saved', ok: false, error });
        // A new round played for a challenge does not take the place of the unfinished one.
        const next = fresh && !moved ? keepRound(local?.state ?? null, state) : state;
        const empty = isEmpty(next);
        if (empty && (fresh || !local?.state)) return o.reply({ type: 'g9k:saved', ok: true });
        const was = local?.state ?? null;
        const aside = !empty && was && clearlyFurther(was, next) ? { prev: { state: was, at: local!.at } } : local?.prev ? { prev: local.prev } : {};
        local = { game: o.game, state: empty ? null : next, at: iso(), base: local?.base ?? null, dirty: true, ...aside };
        pushSoon((next.level ?? null) !== (was?.level ?? null) || empty ? PUSH_LEVEL_MS : PUSH_EVERY_MS);
        try {
            await keep();
            o.reply({ type: 'g9k:saved', ok: true });
        } catch {
            o.reply({ type: 'g9k:saved', ok: false, error: 'store' });
        }
    }

    async function clear(): Promise<void> {
        if (!answered || !owner || !local?.state) return;
        local = { game: o.game, state: null, at: iso(), base: local.base, dirty: true, prev: { state: local.state, at: local.at } };
        fresh = null;
        o.onFresh?.(null);
        await keep().catch(() => undefined);
        await push();
    }

    return { load, save, clear, leave: () => void push(true).catch(() => undefined) };
}
