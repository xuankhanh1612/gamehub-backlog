'use client';

/**
 * "Lưu tiến trình" for studios (docs/nghiep-vu/107-luu-tien-trinh-game.md §3): the two SDK calls, the rules, a
 * checker that runs in this page, and a real try: the game opened above saves into this page's memory and
 * gets it back when it is opened again.
 */
import { useState } from 'react';
import type { FrameEvent } from '@/src/lib/playground/inspector';
import { checkSave, SAVE_MAX_BYTES } from '@/src/lib/save/standard';
import { useStudyNotesCopy } from './copy';
import { card, input, primary, secondary } from '../shared';

const LOAD = `// before the first screen
G9K.load().then(function (save) {
  if (save && save.version === 1) openLevel(save.level, save.data, save.round);
  else openMenu();
});`;
const SAVE = `G9K.save({
  version: 1,               // yours: raise it when data or round changes shape
  level: 4,                 // shown to the player
  score: 1200,
  progress: 37,             // only grows; tells which of two devices is further
  data: { stars: [3, 2, 1] },   // stays from round to round
  round: { moves: 'lurd' }      // the unfinished round, or null
});

// "Start over", after the player has confirmed
G9K.clearSave();`;
const MAX_KB = String(SAVE_MAX_BYTES / 1024);
const kb = (bytes: number) => (bytes / 1024).toFixed(1);

export function SavedProgress({ events, onReopen }: { events: FrameEvent[] | null; onReopen: () => void }) {
    const c = useStudyNotesCopy().save;
    const [text, setText] = useState('');
    const [report, setReport] = useState<ReturnType<typeof checkSave> | null>(null);
    const code = 'overflow-x-auto rounded-lg border border-border_detail bg-color_main p-3 text-xs leading-relaxed text-color_text';
    const loaded = events?.some((e) => e.type === 'load');
    const saves = events?.filter((e) => e.type === 'save' && !e.problem).length ?? 0;
    const fault = events?.findLast((e) => e.type === 'save' && e.problem)?.problem;
    return (
        <section id="saved-progress" aria-labelledby="pg-saves" className={`${card} mt-6 min-w-0 scroll-mt-28`}>
            <h2 id="pg-saves" className="text-lg font-semibold text-color_text">{c.title}</h2>
            <p className="mt-1 max-w-3xl text-sm text-color_text_sec">{c.lead}</p>
            <div className="mt-4 grid gap-5 lg:grid-cols-2">
                <ol className="min-w-0 space-y-4">
                    <li>
                        <p className="mb-2 text-sm text-color_text">1. {c.load}</p>
                        <pre dir="ltr" className={code}><code>{LOAD}</code></pre>
                    </li>
                    <li>
                        <p className="mb-2 text-sm text-color_text">2. {c.call}</p>
                        <pre dir="ltr" className={code}><code>{SAVE}</code></pre>
                    </li>
                </ol>
                <div className="min-w-0">
                    <p className="text-sm text-color_text">{c.rules.replace('{max}', MAX_KB)}</p>
                    <p className="mt-2 text-sm text-color_text">{c.fair}</p>
                    <h3 className="mt-4 text-sm font-semibold text-color_text">{c.live}</h3>
                    {events ? (
                        <div data-testid="saves-live">
                            <ul aria-live="polite" className="mt-1 space-y-1 text-sm text-color_text">
                                <li>{loaded ? '✓' : '…'} {c.didLoad}{loaded ? '' : `: ${c.notYet}`}</li>
                                <li>{saves ? '✓' : '…'} {c.didSave.replace('{n}', String(saves))}</li>
                                {fault ? <li>✗ {c.err[fault].replace('{max}', MAX_KB)}</li> : null}
                            </ul>
                            <button type="button" className={`${secondary} mt-2`} onClick={onReopen}>{c.reopen}</button>
                        </div>
                    ) : (
                        <p className="mt-1 text-sm text-color_text_sec">{c.liveNone}</p>
                    )}
                    <label className="mt-4 block text-sm font-medium text-color_text">
                        {c.paste}
                        <textarea
                            dir="ltr"
                            rows={5}
                            spellCheck={false}
                            className={`${input} mt-2 font-mono`}
                            value={text}
                            onChange={(e) => {
                                setText(e.target.value);
                                setReport(null);
                            }}
                        />
                    </label>
                    <button type="button" className={`${primary} mt-2`} disabled={!text.trim()} onClick={() => setReport(checkSave(text))}>
                        {c.check}
                    </button>
                    <p role="status" data-testid="save-report" className="mt-3 text-sm text-color_text">
                        {!report ? null : report.error ? (
                            <>
                                ✗ {report.field ? <code dir="ltr">{report.field} </code> : null}
                                {c.err[report.error].replace('{max}', MAX_KB)}
                            </>
                        ) : (
                            `✓ ${c.ok.replace('{n}', kb(report.bytes))}`
                        )}
                    </p>
                </div>
            </div>
        </section>
    );
}
