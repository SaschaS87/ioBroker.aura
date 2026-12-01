/**
 * Fahrten „von außen" bündeln: Die Somfy-Box meldet weder Auslöser noch Szenenname (Messung 01.12.2026),
 * eine Alexa-Szene kommt deshalb als viele Einzelfahrten an. Starten genug Rollläden praktisch gleichzeitig
 * in dieselbe Richtung, wird daraus EIN Eintrag. Nur Anzeige, die gespeicherten Daten bleiben unverändert.
 */
import type { Lauf, LaufZiel } from './fahrtenModel';

/** Abstand vom ersten Start der Gruppe; die Box wird alle 5 s abgefragt, gemessen wurden höchstens 5,1 s */
export const FENSTER_MS = 7_000;
export const MIN_ROLLLAEDEN = 3;

type Richtung = 'auf' | 'zu' | null;

/** null = keine Richtung (stand schon, nur Lamelle, unbekannter Stand) */
function richtung(z: LaufZiel): Richtung {
    if (z.ziel === null) return null;
    if (z.ist === null) return z.ziel === 100 ? 'zu' : z.ziel === 0 ? 'auf' : null;
    return z.ziel > z.ist ? 'zu' : z.ziel < z.ist ? 'auf' : null;
}

/** Erwartet und liefert: neueste zuerst. */
export function buendeln(laeufe: Lauf[]): Lauf[] {
    const kandidaten = laeufe
        .filter((l) => l.art === 'aussen' && l.ziele.length === 1)
        .sort((x, y) => x.zeit.getTime() - y.zeit.getTime());
    const weg = new Set<Lauf>();
    const gruppen: Lauf[] = [];

    for (const erster of kandidaten) {
        if (weg.has(erster)) continue;
        const zielRichtung = richtung(erster.ziele[0]);
        // Nur eine echte Bewegung eröffnet eine Gruppe; was „schon stand", schließt sich ihr an
        if (!zielRichtung) continue;
        const t0 = erster.zeit.getTime();
        const imFenster = kandidaten.filter((l) => {
            if (weg.has(l)) return false;
            const dt = l.zeit.getTime() - t0;
            return dt <= FENSTER_MS && dt >= (richtung(l.ziele[0]) ? 0 : -FENSTER_MS);
        });
        const keys = new Set<string>();
        const teile: Lauf[] = [];
        let bewegt = 0;
        for (const l of imFenster) {
            const z = l.ziele[0];
            const rz = richtung(z);
            if ((rz !== null && rz !== zielRichtung) || keys.has(z.key)) continue;
            keys.add(z.key);
            teile.push(l);
            if (rz) bewegt++;
        }
        if (bewegt < MIN_ROLLLAEDEN) continue;
        for (const l of teile) weg.add(l);
        const n = { gefahren: 0, stand: 0, fehler: 0, abgebrochen: 0, trocken: 0 };
        for (const l of teile) for (const k of Object.keys(n) as (keyof typeof n)[]) n[k] += l.n[k];
        const start = teile[0];
        gruppen.push({
            ...start,
            art: 'szeneAussen',
            titel: 'Szene (Alexa oder Somfy)',
            quelle: 'Vermutlich Alexa oder Somfy',
            quelleKurz: '',
            ziele: teile.map((l) => l.ziele[0]),
            n,
            abgebrochen: teile.some((l) => l.abgebrochen),
            hinweis: null,
            lage: teile.some((l) => l.lage === 'fehler')
                ? 'fehler'
                : teile.some((l) => l.lage === 'warn')
                  ? 'warn'
                  : 'ok',
            teile: teile.map((l) => l.id),
        });
    }
    return [...laeufe.filter((l) => !weg.has(l)), ...gruppen].sort((x, y) => y.zeit.getTime() - x.zeit.getTime());
}

/** „14 geschlossen", „13 geschlossen, 1 angehalten, 1 stand schon" */
export function gruppeText(l: Lauf): string {
    const bewegt = l.ziele.filter((z) => z.status === 'gefahren');
    const an = bewegt.filter((z) => z.angehalten).length;
    const voll = bewegt.filter((z) => !z.angehalten);
    const wort = voll.every((z) => z.ziel === 100)
        ? 'geschlossen'
        : voll.every((z) => z.ziel === 0)
          ? 'geöffnet'
          : 'gefahren';
    const p: string[] = [];
    if (l.n.fehler) p.push(`${l.n.fehler} Fehler`);
    if (l.n.abgebrochen) p.push(`${l.n.abgebrochen} abgebrochen`);
    if (an) p.push(`${an} angehalten`);
    if (voll.length) p.push(`${voll.length} ${wort}`);
    const stand = l.ziele.filter((z) => z.status === 'stand').length;
    if (stand) p.push(`${stand} ${stand === 1 ? 'stand' : 'standen'} schon`);
    return p.join(', ');
}
