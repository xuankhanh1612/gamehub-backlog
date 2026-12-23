/** The account's copy of saved progress, over /api/player/saves. Guests have none: theirs stays on the device until they sign in. */
import { inTx } from '@/src/lib/player/db';
import type { ActiveIdentity } from '@/src/lib/player/types';
import { allSaves, readSave, writeSave, type LocalSave } from './book';
import type { RemoteSave } from './decide';
import type { GameSave, SaveBrief } from './standard';

type FetchLike = typeof fetch;
const PATH = '/api/player/saves';
/** A slow network must not keep the game waiting: past this it opens with what the device has. */
export const READ_WAIT_MS = 2_500;
/** The server takes one write per game each second. */
const PUSH_GAP_MS = 300;

const limit = (ms: number) => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? { signal: AbortSignal.timeout(ms) } : {});

/** undefined: the account cannot be read now. `offsetMs`: the server's clock minus this device's. */
export async function readCloud(game: string, fetchImpl: FetchLike = fetch): Promise<{ save: RemoteSave | null; offsetMs: number } | undefined> {
    try {
        const r = await fetchImpl(`${PATH}?game=${encodeURIComponent(game)}`, { credentials: 'same-origin', cache: 'no-store', ...limit(READ_WAIT_MS) });
        if (!r.ok) return undefined;
        const data = (await r.json()) as { save: RemoteSave | null; now: string };
        return { save: data.save, offsetMs: Date.parse(data.now) - Date.now() || 0 };
    } catch {
        return undefined;
    }
}

export type PushResult = { rev: number } | { conflict: RemoteSave } | null;

/** null: not sent; it stays on the device and goes with the next save or visit. */
export async function writeCloud(
    playerId: string,
    save: { game: string; state: GameSave | null; base: number | null; keep?: boolean },
    options: { keepalive?: boolean; fetchImpl?: FetchLike } = {}
): Promise<PushResult> {
    try {
        const r = await (options.fetchImpl ?? fetch)(PATH, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            keepalive: options.keepalive,
            body: JSON.stringify({ playerId, ...save }),
        });
        if (r.status === 409) {
            const data = (await r.json()) as { save?: RemoteSave };
            return data.save ? { conflict: data.save } : null;
        }
        return r.ok ? { rev: ((await r.json()) as { rev: number }).rev } : null;
    } catch {
        return null;
    }
}

/** After sign-in: sends what the device kept. A game the account already has is left for its next opening, where the two are compared. */
export async function pushAll(playerId: string, fetchImpl: FetchLike = fetch): Promise<void> {
    const waiting = (await inTx(['meta'], 'readonly', (tx) => allSaves(tx, playerId))).filter((s) => s.dirty && s.state);
    for (const save of waiting) {
        const r = await writeCloud(playerId, { game: save.game, state: save.state, base: save.base }, { fetchImpl });
        if (r === null) return; // offline or refused: the next opening of each game sends it
        if ('rev' in r)
            await inTx(['meta'], 'readwrite', async (tx) => {
                const now = await readSave(tx, playerId, save.game);
                // Played on meanwhile: that one still has to go.
                if (now) await writeSave(tx, playerId, { ...now, base: r.rev, dirty: now.at !== save.at });
            });
        await new Promise((go) => setTimeout(go, PUSH_GAP_MS));
    }
}

export type SavedGame = SaveBrief & { game: string };

/** "Đang chơi dở": every unfinished game of this player, newest first, from the device and the account together. */
export async function savedGames(identity: ActiveIdentity, fetchImpl: FetchLike = fetch): Promise<SavedGame[]> {
    if (identity.ephemeral) return [];
    const local = await inTx(['meta'], 'readonly', (tx) => allSaves(tx, identity.playerId)).catch((): LocalSave[] => []);
    const there: { game: string; level: number | null; score: number | null; open: boolean; rev: number; at: string }[] =
        identity.kind !== 'account'
            ? []
            : await fetchImpl(PATH, { credentials: 'same-origin', cache: 'no-store', ...limit(READ_WAIT_MS * 2) })
                  .then((r) => (r.ok ? r.json() : { saves: [] }))
                  .then((d: { saves: typeof there }) => d.saves)
                  .catch(() => []);
    const out = new Map<string, SavedGame | null>();
    for (const s of there) out.set(s.game, s.open ? { game: s.game, level: s.level, score: s.score, at: s.at } : null);
    for (const s of local) {
        const remote = there.find((r) => r.game === s.game);
        // The device's copy counts while the account has nothing newer that it has seen.
        if (remote && remote.rev !== s.base && !s.dirty) continue;
        out.set(s.game, s.state && !s.state.done ? { game: s.game, level: s.state.level ?? null, score: s.state.score ?? null, at: s.at } : null);
    }
    return [...out.values()].filter((s) => s !== null).sort((a, b) => b.at.localeCompare(a.at));
}
