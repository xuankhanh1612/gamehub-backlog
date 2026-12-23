/** The account's saved progress in "GameSave" (docs/nghiep-vu/107-luu-tien-trinh-game.md §5). Written only here; no score, record or challenge reads it. */
import { prisma } from '@/src/lib/prisma';
import type { RemoteSave } from './decide';
import { clearlyFurther, type GameSave } from './standard';

interface Row {
    data: GameSave | null;
    rev: number;
    updatedAt: Date;
}
const remote = (r: Row): RemoteSave => ({ state: r.data, rev: r.rev, at: r.updatedAt.toISOString() });

export async function readGameSave(playerId: string, game: string): Promise<RemoteSave | null> {
    const rows = await prisma.$queryRaw<Row[]>`
        SELECT "data", "rev", "updatedAt" FROM "GameSave" WHERE "playerId" = ${playerId}::uuid AND "gameSlug" = ${game}`;
    return rows[0] ? remote(rows[0]) : null;
}

/** For "Đang chơi dở": what each save says about itself, never its contents. */
export async function listGameSaves(playerId: string) {
    const rows = await prisma.$queryRaw<{ game: string; level: number | null; score: number | null; open: boolean; rev: number; at: Date }[]>`
        SELECT "gameSlug" AS game, ("data"->>'level')::float8 AS level, ("data"->>'score')::float8 AS score,
               "data" IS NOT NULL AND coalesce("data"->>'done', 'false') <> 'true' AS open, "rev", "updatedAt" AS at
          FROM "GameSave" WHERE "playerId" = ${playerId}::uuid ORDER BY "updatedAt" DESC LIMIT 200`;
    return rows.map((r) => ({ ...r, at: r.at.toISOString() }));
}

export type WriteResult = { ok: true; rev: number; at: string } | { ok: false; conflict: RemoteSave } | { ok: false; busy: true };

/**
 * Writes when `base` is the revision the device last saw (null: it has seen none); otherwise answers with
 * what is there. Each write is one statement that names that revision, so of two devices at the same moment
 * one is told about the other. `keep`: the player or the newest-wins rule has just replaced another
 * device's copy; that copy goes to "previous", as does one the new save falls clearly behind.
 */
export async function writeGameSave(playerId: string, game: string, state: GameSave | null, base: number | null, keep: boolean): Promise<WriteResult> {
    const json = state ? JSON.stringify(state) : null;
    if (base === null) {
        const made = await prisma.$queryRaw<Row[]>`
            INSERT INTO "GameSave" ("playerId", "gameSlug", "version", "data")
            VALUES (${playerId}::uuid, ${game}, ${state?.version ?? 1}::int, ${json}::jsonb)
            ON CONFLICT ("playerId", "gameSlug") DO NOTHING RETURNING "data", "rev", "updatedAt"`;
        if (made[0]) return { ok: true, rev: made[0].rev, at: made[0].updatedAt.toISOString() };
    }
    const there = await readGameSave(playerId, game);
    // The row went with an account that was removed and made again: start a new one.
    if (!there) return base === null ? { ok: false, busy: true } : writeGameSave(playerId, game, state, null, false);
    if (there.rev !== base) return { ok: false, conflict: there };
    const aside = there.state !== null && (keep || clearlyFurther(there.state, state));
    const rows = await prisma.$queryRaw<Row[]>`
        UPDATE "GameSave"
           SET "version" = coalesce(${state?.version ?? null}::int, "version"), "data" = ${json}::jsonb, "rev" = "rev" + 1, "updatedAt" = now(),
               "previous" = CASE WHEN ${aside}::boolean THEN "data" ELSE "previous" END,
               "previousAt" = CASE WHEN ${aside}::boolean THEN "updatedAt" ELSE "previousAt" END
         WHERE "playerId" = ${playerId}::uuid AND "gameSlug" = ${game} AND "rev" = ${base}::int
           AND (${keep}::boolean OR "updatedAt" < now() - interval '500 milliseconds')
        RETURNING "data", "rev", "updatedAt"`;
    if (rows[0]) return { ok: true, rev: rows[0].rev, at: rows[0].updatedAt.toISOString() };
    const after = await readGameSave(playerId, game);
    return after && after.rev !== base ? { ok: false, conflict: after } : { ok: false, busy: true };
}
