// Fahrten von außen bündeln (reine Anzeige, ohne Dev-Server): node tools/tests/rollladen-fahrten-buendeln.mjs
import { build } from 'esbuild';

const r = await build({
    entryPoints: ['src-vis/components/widgets/shutterfloors/fahrten/fahrtenBuendeln.ts'],
    bundle: true, write: false, format: 'esm', platform: 'neutral',
});
const m = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'));
let ok = 0, bad = 0;
const check = (n, c, x = '') => { if (c) ok++; else { bad++; console.log('FEHLER', n, x); } };

const T0 = new Date('2026-12-01T06:25:09.000Z').getTime();
let nr = 0;
const f = (key, dt, ist, ziel, o = {}) => {
    const status = o.status ?? (ist === ziel ? 'stand' : 'gefahren');
    const n = { gefahren: 0, stand: 0, fehler: 0, abgebrochen: 0, trocken: 0 };
    n[status]++;
    return { id: `i${++nr}`, zeit: new Date(T0 + dt), art: o.art ?? 'aussen', titel: key, quelle: 'q', quelleKurz: 'k',
        ziele: [{ key, label: key, floor: '', kind: 'fenster', status, ist, ziel, leise: false, lamelle: null, meldung: '', angehalten: !!o.an }],
        n, abgebrochen: false, hinweis: null, lage: o.lage ?? 'ok' };
};
const b = (...l) => m.buendeln([...l].reverse().sort((x, y) => y.zeit - x.zeit));
const g = (l) => l.filter((x) => x.art === 'szeneAussen');

let l = b(...Array.from({ length: 12 }, (_, i) => f('r' + i, i * 10, 0, 100)), f('raffN', 60, 100, 100), f('raffG', 70, 100, 100));
check('alles runter: 1 Eintrag', l.length === 1 && l[0].ziele.length === 14, l.length);
check('Text', m.gruppeText(l[0]) === '12 geschlossen, 2 standen schon', m.gruppeText(l[0]));
check('teile vollständig, id enthalten', l[0].teile.length === 14 && l[0].teile.includes(l[0].id));
check('n summiert', l[0].n.gefahren === 12 && l[0].n.stand === 2);
l = b(f('a', 0, 100, 0), f('b', 4936, 100, 0), f('c', 5133, 100, 0));
check('zwei Abfragen (5,1 s) = 1 Gruppe, geöffnet', l.length === 1 && m.gruppeText(l[0]) === '3 geöffnet');
check('genau 7 s noch drin', b(f('a', 0, 0, 100), f('b', 1, 0, 100), f('c', 7000, 0, 100)).length === 1);
check('7001 ms nicht mehr', g(b(f('a', 0, 0, 100), f('b', 1, 0, 100), f('c', 7001, 0, 100))).length === 0);
check('Kette 0/5/10 s wird nicht gebündelt', g(b(f('a', 0, 0, 100), f('b', 5000, 0, 100), f('c', 10000, 0, 100))).length === 0);
check('zwei Rollläden bleiben einzeln', b(f('a', 0, 0, 84), f('b', 40, 0, 84)).length === 2);
check('Wandprobe 30.11. (10 s) bleibt einzeln', b(f('wk', 0, 0, 81, { an: 1 }), f('wg', 20, 0, 83, { an: 1 }), f('rn', 9999, 0, 13)).length === 3);
check('2 bewegt + 2 standen: keine Gruppe', b(f('a', 0, 0, 100), f('b', 1, 0, 100), f('c', 2, 100, 100), f('d', 3, 100, 100)).length === 4);
check('nur Stehende: keine Gruppe', b(f('a', 0, 100, 100), f('b', 1, 100, 100), f('c', 2, 100, 100)).length === 3);
l = b(f('a', 0, 0, 100), f('b', 1, 0, 100), f('c', 2, 0, 100), f('d', 3, 100, 0));
check('Gegenrichtung bleibt einzeln', l.length === 2 && g(l)[0].ziele.length === 3);
l = b(...['a', 'b', 'c'].map((k, i) => f(k, i, 0, 100)), ...['d', 'e', 'f'].map((k, i) => f(k, i, 100, 0)));
check('zwei Richtungen = zwei Gruppen', g(l).length === 2);
check('App- und Planfahrten nie gebündelt', b(...['einzel', 'plan', 'befehl'].map((a, i) => f('r' + i, i, 0, 100, { art: a }))).length === 3);
check('Stehender 6 s vorher zieht das Fenster nicht vor', (() => { const x = b(f('s', 0, 100, 100), f('a', 6000, 0, 100), f('b', 6001, 0, 100), f('c', 11000, 0, 100)); return x.length === 1 && x[0].ziele.length === 4; })());
l = b(f('a', 0, 0, 100), f('b', 1, 0, 100), f('c', 2, 0, 40, { an: 1 }), f('d', 3, 0, 100, { status: 'fehler', lage: 'fehler' }));
check('Fehler und Stopp sichtbar', l.length === 1 && l[0].lage === 'fehler' && m.gruppeText(l[0]) === '1 Fehler, 1 angehalten, 2 geschlossen', m.gruppeText(l[0]));
check('Teilposition', m.gruppeText(b(f('a', 0, 0, 84), f('b', 1, 0, 84), f('c', 2, 0, 84))[0]) === '3 gefahren');
check('Start unbekannt', b(f('a', 0, null, 100), f('b', 1, null, 100), f('c', 2, null, 100)).length === 1);
check('alle angehalten', m.gruppeText(b(f('a', 0, 0, 50, { an: 1 }), f('b', 1, 0, 50, { an: 1 }), f('c', 2, 0, 50, { an: 1 }))[0]) === '3 angehalten');
check('derselbe Rollladen zweimal: zweiter bleibt einzeln', b(f('a', 0, 0, 50), f('b', 1, 0, 100), f('c', 2, 0, 100), f('a', 6000, 50, 100)).length === 2);
l = b(f('x', -600000, 0, 100), f('a', 0, 0, 100), f('b', 1, 0, 100), f('c', 2, 0, 100), f('y', 600000, 100, 0));
check('Reihenfolge neueste zuerst', l.map((x) => x.art).join() === 'aussen,szeneAussen,aussen');
check('leer', m.buendeln([]).length === 0);
console.log(`${ok}/${ok + bad}`);
process.exit(bad ? 1 : 0);
