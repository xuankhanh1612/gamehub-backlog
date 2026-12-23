/** Which copy to play on when this device and the account hold a game's progress (docs/nghiep-vu/107 §4). Pure. */
import type { LocalSave } from './book';
import { clearlyFurther, isEmpty, type GameSave } from './standard';

export interface RemoteSave {
    /** null: the player started over, or finished the round and nothing else is kept. */
    state: GameSave | null;
    rev: number;
    /** ISO, the server's clock. */
    at: string;
}

/** The same JSON whatever the order of its keys: jsonb does not keep it. */
export function sameState(a: unknown, b: unknown): boolean {
    const sorted = (x: unknown): unknown =>
        Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x;
    return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
}

export type Choice = 'local' | 'remote' | 'same' | 'ask';

/**
 * `offsetMs`: the server's clock minus this device's, so a phone with a wrong clock does not win by it.
 * One copy that grew out of the other simply goes on. Two that grew apart: the newest is taken, unless the
 * older one is clearly further, then the player is asked.
 */
export function decide(local: LocalSave | null, remote: RemoteSave | null, offsetMs = 0): Choice {
    if (!local) return remote ? 'remote' : 'same';
    if (!remote) return 'local';
    if (local.base === remote.rev) return local.dirty ? 'local' : 'same';
    if (!local.dirty) return 'remote';
    if (sameState(local.state, remote.state)) return 'same';
    // Playing on beats an empty copy: nothing is lost by it.
    if (isEmpty(local.state)) return 'remote';
    if (isEmpty(remote.state)) return 'local';
    const localNewer = Date.parse(local.at) + offsetMs >= Date.parse(remote.at);
    const [newer, older] = localNewer ? [local.state, remote.state] : [remote.state, local.state];
    return clearlyFurther(older, newer) ? 'ask' : localNewer ? 'local' : 'remote';
}
