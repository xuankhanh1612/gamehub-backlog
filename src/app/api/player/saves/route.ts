import { NextResponse } from 'next/server';
import '@/src/lib/zod-jitless';
import { z } from 'zod';
import { refuseBanned } from '@/src/lib/auth/active-user';
import { findGame } from '@/src/lib/catalog/studio';
import { GAME_ID_RE } from '@/src/lib/learn/notes';
import { playerError, resolveWriter } from '@/src/lib/player/server';
import { listGameSaves, readGameSave, writeGameSave } from '@/src/lib/save/server';
import { checkSave, SAVE_MAX_BYTES } from '@/src/lib/save/standard';

/**
 * Saved progress of an account (docs/nghiep-vu/107-luu-tien-trinh-game.md). A guest's stays on the device.
 *
 *   GET ?game=<slug>  → { save: { state, rev, at } | null, now }
 *   GET               → { saves: [{ game, level, score, open, rev, at }], now }: no contents
 *   PUT { playerId, game, state | null, base, keep? } → { rev, at }; 409 { save } when another device saved since `base`
 *
 * Only for playing on: nothing here touches scores, records, XP or challenges.
 */
const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } };
const body = z.object({
    playerId: z.string().uuid(),
    game: z.string().regex(GAME_ID_RE),
    state: z.unknown(),
    base: z.number().int().min(1).max(2_147_483_646).nullable(),
    keep: z.boolean().optional(),
});

async function account(request: Request, claimed: string | null) {
    const writer = await resolveWriter(request, claimed);
    if (writer instanceof NextResponse) return writer;
    return writer.kind === 'account' ? writer : playerError(401, 'save.sign_in', 'Guests keep their progress on the device');
}

export async function GET(request: Request) {
    const writer = await account(request, null);
    if (writer instanceof NextResponse) return writer;
    const game = new URL(request.url).searchParams.get('game');
    if (game !== null && !GAME_ID_RE.test(game)) return playerError(400, 'save.invalid', 'Invalid game');
    try {
        const found = game === null ? { saves: await listGameSaves(writer.playerId) } : { save: await readGameSave(writer.playerId, game) };
        return NextResponse.json({ ...found, now: new Date().toISOString() }, NO_STORE);
    } catch (error) {
        console.error('[player/saves] read failed', error);
        return NextResponse.json({ error: 'unavailable' }, { status: 503, ...NO_STORE });
    }
}

export async function PUT(request: Request) {
    const banned = await refuseBanned();
    if (banned) return banned;
    const text = await request.text();
    // The save, its envelope and nothing more; bytes are counted exactly by checkSave below.
    if (text.length > SAVE_MAX_BYTES + 1_024) return playerError(413, 'save.size', 'The save is too large');
    let json: unknown = null;
    try {
        json = JSON.parse(text);
    } catch {
        /* refused below */
    }
    const parsed = body.safeParse(json);
    if (!parsed.success) return playerError(400, 'save.invalid', 'Invalid save');
    const { playerId, game, state, base, keep } = parsed.data;
    const checked = state === null ? null : checkSave(state);
    if (checked?.error) return playerError(checked.error === 'size' ? 413 : 400, `save.${checked.error}`, 'The save does not meet the standard');

    const writer = await account(request, playerId);
    if (writer instanceof NextResponse) return writer;
    if (!(await findGame(game))) return playerError(404, 'save.unknown_game', 'Unknown game');
    try {
        const r = await writeGameSave(writer.playerId, game, checked?.save ?? null, base, keep === true);
        if (r.ok) return NextResponse.json({ rev: r.rev, at: r.at }, NO_STORE);
        if ('conflict' in r) return NextResponse.json({ error: 'Another device saved this game', code: 'save.conflict', save: r.conflict }, { status: 409, ...NO_STORE });
        return playerError(429, 'save.too_fast', 'Too many saves; retry shortly');
    } catch (error) {
        console.error('[player/saves] write failed', error);
        return NextResponse.json({ error: 'unavailable' }, { status: 503, ...NO_STORE });
    }
}
