'use client';

/**
 * Saved progress on the play screen (docs/nghiep-vu/107-luu-tien-trinh-game.md): passes the game's
 * G9K.load / save / clearSave to the desk (src/lib/save/desk.ts, downloaded when a game first asks) and
 * holds the one question a player may be asked, when two devices differ. While a round is on nothing shows.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useOptionalPlayer } from '@/src/context/playerContext';
import { gameOrigin, type SdkMessage } from '@/src/lib/player/playSession';
import type { FreshReason, SaveDesk } from '@/src/lib/save/desk';
import type { SaveBrief } from '@/src/lib/save/standard';
import type { ActiveIdentity } from '@/src/lib/player/types';

/** The player is usually known within a second; past this the game opens without Game9K's copy. */
const IDENTITY_WAIT_MS = 8_000;

export interface SaveQuestion {
    here: SaveBrief;
    there: SaveBrief;
    onChoose: (which: 'here' | 'there') => void;
}
export interface GameSaveUi {
    question: SaveQuestion | null;
    fresh: FreshReason | null;
    onSaveMessage: (msg: Extract<SdkMessage, { type: 'load' | 'save' | 'clear' }>) => void;
}

// The server renders no effects; a layout effect there only warns.
const useBeforeRemoval = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useGameSave(gameSlug: string, gameUrl: string, frameRef: RefObject<HTMLIFrameElement | null>, opaqueFrame: boolean): GameSaveUi {
    const identity = useOptionalPlayer()?.identity ?? null;
    const known = useRef<{ now: ActiveIdentity | null; waiting: ((id: ActiveIdentity | null) => void)[] }>({ now: null, waiting: [] });
    useEffect(() => {
        known.current.now = identity;
        if (identity) known.current.waiting.splice(0).forEach((go) => go(identity));
    }, [identity]);

    const [question, setQuestion] = useState<SaveQuestion | null>(null);
    const [fresh, setFresh] = useState<FreshReason | null>(null);
    const desk = useRef<Promise<SaveDesk> | null>(null);

    const reply = useCallback(
        (message: Record<string, unknown>) => {
            // A frame without an origin of its own ("null") can only be addressed with "*"; it is our frame's own window.
            const to = opaqueFrame ? '*' : gameOrigin(gameUrl, window.location.href);
            if (to) frameRef.current?.contentWindow?.postMessage(message, to);
        },
        [frameRef, gameUrl, opaqueFrame]
    );

    const onSaveMessage = useCallback<GameSaveUi['onSaveMessage']>(
        (msg) => {
            if (msg.type === 'load') {
                reply({ type: 'g9k:restore', wait: true });
                setQuestion(null);
                desk.current ??= import('@/src/lib/save/desk').then((m) =>
                    m.createDesk({
                        game: gameSlug,
                        challenge: /^[A-Za-z0-9]{8,12}$/.test(new URLSearchParams(window.location.search).get('c') ?? ''),
                        reply,
                        ask: (here, there) =>
                            new Promise((choose) =>
                                setQuestion({
                                    here,
                                    there,
                                    onChoose: (which) => {
                                        setQuestion(null);
                                        choose(which);
                                        frameRef.current?.focus();
                                    },
                                })
                            ),
                        identity: () =>
                            known.current.now
                                ? Promise.resolve(known.current.now)
                                : new Promise<ActiveIdentity | null>((go) => {
                                      known.current.waiting.push(go);
                                      setTimeout(() => go(null), IDENTITY_WAIT_MS);
                                  }),
                        onFresh: setFresh,
                    })
                );
                desk.current.then(
                    (d) => d.load(msg.own),
                    () => {
                        desk.current = null;
                        reply({ type: 'g9k:restore', off: true });
                    }
                );
                return;
            }
            void desk.current?.then(async (d) => {
                if (msg.type === 'clear') return d.clear();
                const kept = d.save(msg.state, msg.moved);
                // A game of another origin sends its last one after the tab is already hidden.
                if (document.visibilityState === 'hidden') d.leave();
                return kept;
            });
        },
        [frameRef, gameSlug, reply]
    );

    // Leaving: Game9K's own games are on this origin, so a save still waiting for its second is read straight from the frame.
    useBeforeRemoval(() => {
        const leave = () => {
            let last: unknown = null;
            try {
                last = (frameRef.current?.contentWindow as (Window & { G9K?: { unsaved?: () => unknown } }) | null)?.G9K?.unsaved?.() ?? null;
            } catch {
                /* another origin: it has sent its own */
            }
            void desk.current?.then((d) => {
                if (last) void d.save(last);
                d.leave();
            });
        };
        const onHide = () => {
            if (document.visibilityState === 'hidden') leave();
        };
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', leave);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', leave);
            leave();
            desk.current = null;
            setQuestion(null);
            setFresh(null);
        };
    }, [frameRef, gameSlug]);

    return { question, fresh, onSaveMessage };
}
