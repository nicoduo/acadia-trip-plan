'use strict';

// Diccionario local para buscar la definición de una palabra que el host escribe.
// Datos: dictionary.json.gz, generado por tools/build-dictionary.js a partir del
// Wikcionario en español (CC BY-SA 4.0). Formato: { palabra: [[categoría, [definiciones]]] }.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FILE = path.join(__dirname, 'dictionary.json.gz');

let entries = {};
let byPlain = new Map(); // sin tildes ni mayúsculas -> [palabras]

function plain(w) {
  return w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function load() {
  if (!fs.existsSync(FILE)) { console.warn('Sin diccionario: falta', FILE); return; }
  entries = JSON.parse(zlib.gunzipSync(fs.readFileSync(FILE)).toString('utf8'));
  byPlain = new Map();
  for (const w of Object.keys(entries)) {
    const k = plain(w);
    if (!byPlain.has(k)) byPlain.set(k, []);
    byPlain.get(k).push(w);
  }
  console.log(`Diccionario: ${Object.keys(entries).length} palabras`);
}

// Candidatos a lema a partir de lo que escribió la persona: tal cual, singular, masculino…
function candidates(raw) {
  const w = String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const out = [w];
  const push = (x) => { if (x && x.length >= 2 && !out.includes(x)) out.push(x); };
  if (/ces$/.test(w)) push(w.slice(0, -3) + 'z');       // peces -> pez
  if (/es$/.test(w)) push(w.slice(0, -2));              // flores -> flor
  if (/s$/.test(w)) push(w.slice(0, -1));               // perros -> perro
  if (/as$/.test(w)) push(w.slice(0, -2) + 'o');        // zafias -> zafio
  if (/a$/.test(w)) push(w.slice(0, -1) + 'o');         // zafia -> zafio
  if (/ísimos?$|ísimas?$/.test(w)) push(w.replace(/ísim[oa]s?$/, 'o'));
  return out;
}

// Devuelve { word, entries: [{type, defs}], exact } o null.
function lookup(raw) {
  const tries = candidates(raw);
  for (let i = 0; i < tries.length; i++) {
    const c = tries[i];
    let hit = entries[c] ? c : null;
    if (!hit) {
      const alts = byPlain.get(plain(c));
      if (alts && alts.length) hit = alts[0];
    }
    if (hit) {
      return {
        word: hit,
        exact: i === 0 && hit === c,
        entries: entries[hit].map(([type, defs]) => ({ type, short: shortType(type), defs })),
      };
    }
  }
  return null;
}

const SHORT = [
  [/^sustantivo f\.\/m\./, 'm. y f.'], [/^sustantivo m\./, 'm.'], [/^sustantivo f\./, 'f.'], [/^sustantivo amb\./, 'amb.'],
  [/^sustantivo/, 'sust.'], [/^adjetivo/, 'adj.'], [/^verbo/, 'verbo'], [/^adverbio/, 'adv.'], [/^locución/, 'loc.'],
  [/^interjección/, 'interj.'], [/^pronombre/, 'pron.'], [/^preposición/, 'prep.'], [/^conjunción/, 'conj.'],
  [/^refrán/, 'refrán'], [/^onomatopeya/, 'onomat.'],
];
function shortType(t) {
  for (const [re, s] of SHORT) if (re.test(t)) return s;
  return t.slice(0, 12);
}

function size() { return Object.keys(entries).length; }

module.exports = { load, lookup, size };
