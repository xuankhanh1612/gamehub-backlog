'use client';

/** What each Chip page shows in 3D, from the same data as its 2D view. Reads only, stores nothing. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useGarageCopy } from '@/src/app/[lang]/chip/garage/copy';
import { conditionText } from '@/src/app/[lang]/chip/garage/condition';
import { useStationCopy } from '@/src/app/[lang]/chip/station/copy';
import { useFamilyCopy } from '@/src/components/chip-family/copy';
import { useLanguage } from '@/src/context/languageContext';
import { FAMILY, portraitUrl } from '@/src/components/chip-family/data';
import { useJourney } from '@/src/components/journey/hub/use-journey';
import { useOptionalPlayer } from '@/src/context/playerContext';
import { ITEMS, SNOW_PLOW_GAME } from '@/src/lib/chip-items/catalog';
import { factsFrom } from '@/src/lib/chip-items/facts';
import { cleanLoadout, DEFAULT_LOADOUT, loadoutKey, ownedIds } from '@/src/lib/chip-items/unlock';
import { mendedIds, PIECES } from '@/src/lib/chip/station';
import { vnDay } from '@/src/lib/player/ids';
import { getMeta, readGameStat } from '@/src/lib/player/record';
import { StickerStage } from './sticker-stage';
import type { Item3D, Layout } from './scene';

type Props = { layout: Layout; onFail: () => void };

type Extras = { paint?: readonly [number, number, number]; build?: number; start?: string | null; toolbar?: ReactNode };

function Canvas3D({ layout, label, items, onFail, paint, build = 0, start, toolbar }: Props & Extras & { label: string; items: Item3D[] }) {
    const [current, setCurrent] = useState<string | null>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const scene = useRef<ReturnType<typeof import('./scene').createChipScene> | null>(null);
    const latest = useRef({ items, current, onFail, paint });
    latest.current = { items, current, onFail, paint };
    // The scene is rebuilt only when what it draws changes.
    const drawn = items.map((i) => `${i.id}:${i.locked ? 0 : 1}`).join(',');

    useEffect(() => {
        let live = true;
        import('./scene')
            .then(({ createChipScene }) => {
                if (!live || !canvas.current) return;
                scene.current = createChipScene(canvas.current, layout, latest.current.items, setCurrent);
                if (latest.current.paint) scene.current.paint(latest.current.paint);
                scene.current.select(latest.current.current);
            })
            // No WebGL, or the code did not load: back to 2D.
            .catch(() => live && latest.current.onFail());
        return () => {
            live = false;
            scene.current?.dispose();
            scene.current = null;
        };
    }, [layout, drawn]);

    useEffect(() => scene.current?.select(current), [current]);
    useEffect(() => {
        if (start) setCurrent(start);
    }, [start]);
    useEffect(() => {
        if (paint) scene.current?.paint(paint);
    }, [paint]);
    useEffect(() => {
        if (!build) return;
        setCurrent(null);
        scene.current?.assemble();
    }, [build]);

    const info = items.find((i) => i.id === current);
    return (
        <section aria-label={label} className="overflow-hidden rounded-2xl border border-border_detail bg-[#070a1f]">
            <canvas ref={canvas} aria-label={label} role="img" className="block aspect-square w-full cursor-grab touch-pan-y sm:aspect-[16/10]" />
            <p aria-live="polite" className="min-h-14 px-3 py-2 text-sm text-slate-300">
                {info ? (
                    <>
                        <span className="font-bold text-amber-300">{info.name}</span> {info.note}
                    </>
                ) : null}
            </p>
            {toolbar}
            <ul className="flex gap-2 overflow-x-auto px-3 pb-3">
                {items.map((i) => (
                    <li key={i.id} className="flex-none">
                        <button
                            type="button"
                            aria-pressed={current === i.id}
                            onClick={() => setCurrent(i.id)}
                            className={`min-h-11 rounded-full border px-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-white ${
                                current === i.id ? 'border-amber-300 text-amber-300' : 'border-white/20 text-slate-200'
                            } ${i.locked ? 'opacity-60' : ''}`}
                        >
                            {i.name}
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** The player's items, worked out the same way as the Garage and the Station do. */
function useChipState() {
    const player = useOptionalPlayer();
    const playerId = player?.identity?.playerId ?? null;
    const { data: journey } = useJourney({ kind: 'me' });
    const [plowRounds, setPlowRounds] = useState(0);
    const [saved, setSaved] = useState<unknown>(null);
    const [today] = useState(() => vnDay());
    useEffect(() => {
        if (!playerId) return;
        let live = true;
        readGameStat(playerId, SNOW_PLOW_GAME)
            .then((s) => live && setPlowRounds(s?.rounds ?? 0))
            .catch(() => undefined);
        getMeta<unknown>(loadoutKey(playerId))
            .then((raw) => live && setSaved(raw))
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [playerId]);
    const facts = factsFrom(player?.progress ?? null, journey, { [SNOW_PLOW_GAME]: plowRounds }, today);
    const owned = ownedIds(facts);
    return { facts, owned, loadout: cleanLoadout(saved ?? DEFAULT_LOADOUT, owned) };
}

function FamilyStage(props: Props) {
    const c = useFamilyCopy();
    const items = FAMILY.map((m) => ({ id: m.id, name: c.members[m.id].name, note: `${c.members[m.id].trait} ${c.members[m.id].role}`, image: portraitUrl(m.id), at: m.at }));
    return <Canvas3D {...props} label={c.title} items={items} />;
}

/** Body, accent and trim of each paint in 3D; the ids are the paints of the item catalog. */
const PAINT_3D: Record<string, readonly [number, number, number]> = {
    'paint-classic': [0xf4f6ff, 0xf97316, 0x2563eb],
    'paint-sunset': [0xffa23a, 0xffd34d, 0xb83b12],
    'paint-night': [0x25327a, 0xfbbf24, 0x111a45],
    'paint-snow': [0xf5fbff, 0x67d4f5, 0x2a8fbd],
};

const BUILD_LABEL: Record<ReturnType<typeof useLanguage>['locale'], string> = {
    vi: 'Đóng tàu từ đầu',
    en: 'Build the ship again',
    zh: '从头造飞船',
    ja: '最初から組み立てる',
    ko: '처음부터 조립하기',
    fr: 'Reconstruire le vaisseau',
    hi: 'जहाज़ फिर से बनाएँ',
    ar: 'ابنِ السفينة من جديد',
    it: 'Ricostruisci la nave',
    es: 'Construir la nave desde cero',
    pt: 'Montar a nave do zero',
    ru: 'Собрать корабль заново',
};

const CHIP = 'min-h-11 flex-none rounded-full border px-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';

function GarageStage(props: Props) {
    const c = useGarageCopy();
    const { locale } = useLanguage();
    const { facts, owned, loadout } = useChipState();
    const [build, setBuild] = useState(0);
    const [picked, setPicked] = useState<string | null>(null);
    const paintId = picked ?? loadout.paint ?? 'paint-classic';
    const vehicle = loadout.vehicle ?? '9kship';
    const note = (i: (typeof ITEMS)[number]) => (owned.has(i.id) ? c.items[i.id]?.desc : `${c.how}: ${conditionText(c, i, facts)}`);
    const items = ITEMS.filter((i) => i.kind === 'shipPart' || i.id === '9kcar' || (i.id === vehicle && i.kind === 'vehicle' && i.id !== '9kship')).map((i) => ({
        id: i.id,
        name: c.items[i.id]?.name ?? i.id,
        note: note(i),
        locked: !owned.has(i.id),
    }));
    const paints = ITEMS.filter((i) => i.id in PAINT_3D);
    const paint = paints.find((i) => i.id === paintId);
    const toolbar = (
        <div className="px-3 pb-2">
            <div className="flex gap-2 overflow-x-auto pb-1">
                <button type="button" onClick={() => setBuild((n) => n + 1)} data-testid="ship-build" className={`${CHIP} border-amber-300 text-amber-300`}>
                    {BUILD_LABEL[locale]}
                </button>
                {paints.map((i) => (
                    <button
                        key={i.id}
                        type="button"
                        aria-pressed={paintId === i.id}
                        onClick={() => setPicked(i.id)}
                        data-testid={i.id}
                        className={`${CHIP} ${paintId === i.id ? 'border-orange-200 bg-orange-500 font-semibold text-slate-950' : 'border-white/20 text-slate-200'}`}
                    >
                        {c.items[i.id]?.name ?? i.id}
                    </button>
                ))}
            </div>
            {/* A paint not earned yet can be looked at; say how to get it. */}
            {paint && !owned.has(paint.id) ? <p className="text-xs text-slate-400">{note(paint)}</p> : null}
        </div>
    );
    return <Canvas3D {...props} label={c.title} items={items} paint={PAINT_3D[paintId] ?? PAINT_3D['paint-classic']} build={build} start={vehicle === '9kship' ? null : vehicle} toolbar={toolbar} />;
}

function StationStage(props: Props) {
    const c = useStationCopy();
    const { facts } = useChipState();
    const mended = new Set(mendedIds(facts));
    const items = PIECES.map((p) => ({ id: p.id, name: c.pieces[p.id].name, note: mended.has(p.id) ? c.mended : c.broken, locked: !mended.has(p.id) }));
    return <Canvas3D {...props} label={c.title} items={items} />;
}

export function Stage(props: Props) {
    if (props.layout === 'sticker') return <StickerStage onFail={props.onFail} />;
    if (props.layout === 'family') return <FamilyStage {...props} />;
    return props.layout === 'garage' ? <GarageStage {...props} /> : <StationStage {...props} />;
}
