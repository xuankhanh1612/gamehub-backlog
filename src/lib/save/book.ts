/** Saved progress on this device: rows of IndexedDB's `meta`, one per player and game. What identity.ts moves on sign-in and removes on sign-out. */
import { req } from '@/src/lib/player/db';
import { clearlyFurther, type GameSave } from './standard';

export interface SavedCopy {
    state: GameSave | null;
    /** ISO time of this device when the game was saved. */
    at: string;
}
export interface LocalSave extends SavedCopy {
    game: string;
    /** The account's copy (its `rev`) this one was made from; null when the account has not seen it. */
    base: number | null;
    /** Not yet on the account. */
    dirty: boolean;
    /** The nearest copy put aside: start over, or the one not chosen when two devices differed. */
    prev?: SavedCopy;
}

const prefix = (playerId: string): string => `save:${playerId}:`;
export const saveKey = (playerId: string, game: string): string => prefix(playerId) + game;
/** ";" is the character after ":": every key that starts with the prefix. */
const range = (playerId: string): [string, string] => [prefix(playerId), `save:${playerId};`];

/** Inside a transaction that holds `meta`. */
export async function readSave(tx: IDBTransaction, playerId: string, game: string): Promise<LocalSave | null> {
    const row = (await req(tx.objectStore('meta').get(saveKey(playerId, game)))) as { value?: LocalSave } | undefined;
    return row?.value ?? null;
}
export async function writeSave(tx: IDBTransaction, playerId: string, save: LocalSave): Promise<void> {
    await req(tx.objectStore('meta').put({ key: saveKey(playerId, save.game), value: save }));
}
export async function allSaves(tx: IDBTransaction, playerId: string): Promise<LocalSave[]> {
    const [from, to] = range(playerId);
    // Keys are compared here: a test's IndexedDB has no global IDBKeyRange.
    const keys = (await req(tx.objectStore('meta').getAllKeys())).filter((k) => typeof k === 'string' && k >= from && k < to) as string[];
    const rows: LocalSave[] = [];
    for (const key of keys) {
        const row = (await req(tx.objectStore('meta').get(key))) as { value?: LocalSave } | undefined;
        if (row?.value) rows.push(row.value);
    }
    return rows;
}

/**
 * Sign-in: the guest's saves become the account's, still to be sent. When this device also holds one the
 * account never received, the one clearly further stays and the other is put aside; what the account has
 * elsewhere is compared when the game opens.
 */
export async function moveSaves(tx: IDBTransaction, from: string, to: string): Promise<void> {
    for (const save of await allSaves(tx, from)) {
        const there = await readSave(tx, to, save.game);
        const aside = (s: LocalSave): SavedCopy => ({ state: s.state, at: s.at });
        if (there?.state && clearlyFurther(there.state, save.state)) await writeSave(tx, to, { ...there, prev: aside(save) });
        else await writeSave(tx, to, { ...save, base: null, dirty: true, ...(there?.state ? { prev: aside(there) } : {}) });
        await req(tx.objectStore('meta').delete(saveKey(from, save.game)));
    }
}

/** Sign-out: the account's saves leave the device, except one the account has not received. */
export async function dropSaves(tx: IDBTransaction, playerId: string): Promise<void> {
    for (const save of await allSaves(tx, playerId)) if (!save.dirty) await req(tx.objectStore('meta').delete(saveKey(playerId, save.game)));
}
