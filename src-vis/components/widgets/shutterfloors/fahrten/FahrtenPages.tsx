/**
 * „Letzte Fahrten" – Zeile im Status-Abschnitt, Unterseite nach Tagen und Lauf als eigene Unterseite.
 * Alles aus den Facelift-Bausteinen (aura-fl-section, -card, -row, -foot), Farben nur über
 * Theme-Variablen (Abschnitt „Letzte Fahrten (lf-*)" in ShutterFloorsFacelift.css).
 */
import type { ReactNode } from 'react';
import {
    AlertTriangle,
    CalendarClock,
    Check,
    ChevronRight,
    History,
    Minus,
    OctagonX,
    Smartphone,
    Layers,
    Hand,
} from 'lucide-react';
import { DeviceGlyph } from '../planner/parts';
import type { ShutterFloorDef } from '../types';
import {
    ergebnisKurz,
    ergebnisText,
    hhmm,
    nachTag,
    tagText,
    wannText,
    zielLage,
    zielText,
    type Lauf,
    type LaufZiel,
} from './fahrtenModel';

// ── Kleinteile ─────────────────────────────────────────────────────────

function LaufIcon({ l }: { l: Lauf }) {
    const ico = (cls: string, child: ReactNode) => <span className={`sf-ico aura-fl-row-icon ${cls}`}>{child}</span>;
    if (l.lage === 'fehler') return ico('lf-ico is-fehler', <AlertTriangle size={16} />);
    if (l.art === 'abbruch' || l.lage === 'warn') return ico('lf-ico is-warn', <OctagonX size={16} />);
    if (l.art === 'plan') return ico('is-orange', <CalendarClock size={16} />);
    if (l.art === 'befehl') return ico('is-purple', <Layers size={16} />);
    if (l.art === 'einzel') return ico('lf-ico is-log', <Smartphone size={16} />);
    if (l.art === 'szeneAussen') return ico('lf-ico is-hand', <Layers size={16} />);
    if (l.art === 'aussen') return ico('lf-ico is-hand', <Hand size={16} />);
    return ico('lf-ico is-hand', <History size={16} />);
}

function Mark({ s }: { s: ReturnType<typeof zielLage> }) {
    if (s === 'gefahren' || s === 'trocken') return <Check size={18} className="lf-mark is-ok" aria-label="gefahren" />;
    if (s === 'stand') return <Minus size={18} className="lf-mark is-idle" aria-label="stand schon" />;
    if (s === 'fehler') return <AlertTriangle size={18} className="lf-mark is-fehler" aria-label="Fehler" />;
    return <OctagonX size={18} className="lf-mark is-warn" aria-label="abgebrochen" />;
}

function Section({
    title,
    right,
    children,
    foot,
}: {
    title: string;
    right?: ReactNode;
    children: ReactNode;
    foot?: ReactNode;
}) {
    return (
        <section className="aura-fl-section">
            <div className="aura-fl-section-head lf-head">
                <h2 className="aura-fl-section-title">{title}</h2>
                {right}
            </div>
            <div className="aura-fl-card">{children}</div>
            {foot && <p className="aura-fl-foot">{foot}</p>}
        </section>
    );
}

/** Von außen steht das Ergebnis vorn: Die Herkunft ist lang und würde es am Handy abschneiden. */
function listenText(l: Lauf): string {
    const p = [l.quelleKurz, ergebnisKurz(l)];
    if (l.art === 'aussen') p.reverse();
    return [hhmm(l.zeit), ...p].filter(Boolean).join(' · ');
}

function LaufRow({ l, sub, onClick, chev = true }: { l: Lauf; sub: string; onClick?: () => void; chev?: boolean }) {
    return (
        <button type="button" className="sf-row sf-row--nav aura-fl-row aura-fl-row--nav" onClick={onClick}>
            <LaufIcon l={l} />
            <span className="sf-main aura-fl-row-main">
                <span className="sf-name aura-fl-row-title">{l.titel}</span>
                <span className={`sf-val aura-fl-row-sub${l.lage === 'fehler' ? ' lf-sub-fehler' : ''}`}>{sub}</span>
            </span>
            {chev && <ChevronRight size={18} className="sf-chev aura-fl-chev" />}
        </button>
    );
}

function ZielRow({ z }: { z: LaufZiel }) {
    const s = zielLage(z);
    return (
        <div className="sf-row aura-fl-row">
            <span className={`sf-ico is-${z.kind} aura-fl-row-icon`}>
                <DeviceGlyph kind={z.kind} closed={z.ziel} size={16} />
            </span>
            <span className="sf-main aura-fl-row-main">
                <span className="sf-name aura-fl-row-title">{z.label}</span>
                <span className={`sf-val aura-fl-row-sub${s === 'fehler' ? ' lf-sub-fehler' : ''}`}>{zielText(z)}</span>
            </span>
            <Mark s={s} />
        </div>
    );
}

function KV({ k, v }: { k: string; v: string }) {
    return (
        <div className="sf-row aura-fl-row">
            <span className="sf-main aura-fl-row-main">
                <span className="sf-name aura-fl-row-title">{k}</span>
            </span>
            <span className="lf-val">{v}</span>
        </div>
    );
}

/** Rollläden eines Laufs nach Etage, Etagen in der Reihenfolge der Konfiguration */
function nachEtage(l: Lauf, floors: ShutterFloorDef[]): { floor: string; ziele: LaufZiel[] }[] {
    const order = floors.map((f) => f.name);
    const map = new Map<string, LaufZiel[]>();
    for (const z of l.ziele) map.set(z.floor, [...(map.get(z.floor) ?? []), z]);
    return [...map.entries()]
        .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
        .map(([floor, ziele]) => ({ floor: floor || 'Ohne Etage', ziele }));
}

const FOOT_LAUF =
    '„Gefahren" heißt: Die Box hat den Befehl angenommen, bei Fahrten von außen wurde die Bewegung erkannt. Links steht, wo der Rollladen vorher war.';

function LaufDetail({ l, floors }: { l: Lauf; floors: ShutterFloorDef[] }) {
    return (
        <>
            <Section title="Überblick">
                <KV k="Zeit" v={`${tagText(l.zeit)} ${hhmm(l.zeit)}`} />
                <KV k="Auslöser" v={l.quelle || '–'} />
                <KV k="Ergebnis" v={ergebnisText(l) || '–'} />
            </Section>
            {nachEtage(l, floors).map((g, i, arr) => (
                <Section key={g.floor} title={g.floor} foot={i === arr.length - 1 ? FOOT_LAUF : undefined}>
                    {g.ziele.map((z) => (
                        <ZielRow key={z.key} z={z} />
                    ))}
                </Section>
            ))}
        </>
    );
}

function Leer({ geladen }: { geladen: boolean }) {
    return (
        <Section title="Letzte Fahrten">
            <div className="sf-row aura-fl-row">
                <span className="sf-main aura-fl-row-main">
                    <span className="sf-val aura-fl-row-sub">
                        {geladen ? 'Noch keine Fahrten aufgezeichnet' : 'Lädt …'}
                    </span>
                </span>
            </div>
        </Section>
    );
}
// ── Zeile im Status-Abschnitt ──────────────────────────────────────────

export function FahrtenStatusRow({ laeufe, onOpen }: { laeufe: Lauf[]; onOpen: () => void }) {
    const l = laeufe[0];
    const fehler = laeufe.filter((x) => x.lage === 'fehler').length;
    const sub = !l
        ? 'Noch keine'
        : fehler
          ? `${fehler} mit Fehler · zuletzt ${wannText(l.zeit)}`
          : `${wannText(l.zeit)} · ${l.titel}`;
    return (
        <button type="button" className="sf-row sf-row--nav aura-fl-row aura-fl-row--nav" onClick={onOpen}>
            <span className={`sf-ico aura-fl-row-icon lf-ico ${fehler ? 'is-fehler' : 'is-log'}`}>
                <History size={16} />
            </span>
            <span className="sf-main aura-fl-row-main">
                <span className="sf-name aura-fl-row-title">Letzte Fahrten</span>
                <span className="sf-val aura-fl-row-sub">{sub}</span>
            </span>
            <ChevronRight size={18} className="sf-chev aura-fl-chev" />
        </button>
    );
}

// ── Unterseite nach Tagen, Lauf als eigene Seite ───────────────────────

export function FahrtenPage({
    laeufe,
    geladen,
    onRun,
}: {
    laeufe: Lauf[];
    geladen: boolean;
    onRun: (l: Lauf) => void;
}) {
    if (!laeufe.length) return <Leer geladen={geladen} />;
    const tage = nachTag(laeufe);
    return (
        <>
            {tage.map((t, i) => (
                <Section
                    key={t.tag}
                    title={t.tag}
                    foot={
                        i === tage.length - 1
                            ? `${laeufe.length} Fahrten der letzten 7 Tage, ältere fallen täglich heraus.`
                            : undefined
                    }
                >
                    {t.laeufe.map((l) => (
                        <LaufRow key={l.id} l={l} sub={listenText(l)} onClick={() => onRun(l)} />
                    ))}
                </Section>
            ))}
        </>
    );
}

export function LaufPage({ l, floors }: { l: Lauf | undefined; floors: ShutterFloorDef[] }) {
    if (!l) return <Leer geladen />;
    return <LaufDetail l={l} floors={floors} />;
}
