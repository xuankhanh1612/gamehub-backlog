/**
 * What moves with the player on sign-in and leaves on sign-out besides identity.ts's own rows: the study
 * notebook (doc 97) and saved games (doc 107). One download, only then, so no page carries it.
 */
import { dropBook, moveBook } from '@/src/lib/learn/book';
import { dropSaves, moveSaves } from '@/src/lib/save/book';
import { pushAll } from '@/src/lib/save/cloud';

/** Inside the sign-in transaction, when the player's id changes. */
export async function move(tx: IDBTransaction, from: string, to: string): Promise<void> {
    await moveBook(tx, from, to);
    await moveSaves(tx, from, to);
}
/** Inside the sign-out transaction. */
export async function drop(tx: IDBTransaction, playerId: string): Promise<void> {
    await dropBook(tx, playerId);
    await dropSaves(tx, playerId);
}
/** After sign-in: saved games go to the account now, not only when each game is opened. The notes are in the outbox. */
export const send = (playerId: string): Promise<void> => pushAll(playerId).catch(() => undefined);
