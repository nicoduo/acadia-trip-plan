#!/usr/bin/env node
'use strict';
// Genera dictionary.json.gz a partir del Wikcionario en español.
//
// Fuente: el StarDict «Diccionario de español» (Wikcionario es, CC BY-SA 4.0, procesado por
// reader.dict y maquetado por jcordon5/diccionario-es-pocketbook, rama `crosspoint`):
//
//   git clone --depth 1 -b crosspoint https://github.com/jcordon5/diccionario-es-pocketbook src
//   gunzip src/Diccionario-espanol.dict.gz src/Diccionario-espanol.idx.gz
//   node tools/build-dictionary.js src/Diccionario-espanol dictionary.json.gz
//
// Salida: JSON comprimido { palabra: [[categoría, [definiciones...]], ...] }. Se descartan las
// formas flexionadas (que solo dicen «forma de X»), nombres propios, siglas, afijos y símbolos.
const fs = require('fs');
const zlib = require('zlib');
const [STEM, OUT] = process.argv.slice(2);
if (!STEM || !OUT) { console.error('Uso: build-dictionary.js <ruta/Diccionario-espanol> <salida.json.gz>'); process.exit(1); }
const idx = fs.readFileSync(STEM + '.idx');
const dict = fs.readFileSync(STEM + '.dict');

const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const BAD_POS = /propio|abreviatura|sigla|símbolo|prefijo|sufijo|letra|dígrafo|afijo|infijo/i;
const out = {};
let p = 0, lemmas = 0, kept = 0, defsTotal = 0;
const posCount = new Map();
while (p < idx.length) {
  const e = idx.indexOf(0, p);
  const w = idx.toString('utf8', p, e);
  const off = idx.readUInt32BE(e + 1), size = idx.readUInt32BE(e + 5);
  p = e + 9;
  const html = dict.toString('utf8', off, off + size);
  if (html.includes('<i>forma de</i>')) continue;
  lemmas++;
  if (!/^[a-záéíóúüñ][a-záéíóúüñA-ZÁÉÍÓÚÑ' -]*$/.test(w) || w.length > 40) continue;
  const groups = [];
  let pos = null;
  for (const m of html.matchAll(/<div([^>]*)>(.*?)<\/div>/gs)) {
    const attrs = m[1], body = m[2];
    if (body.includes('Etimología:') || attrs.includes('margin-left')) continue;
    const def = body.match(/^<b>\d+\.<\/b>(.*)$/s);
    if (def) {
      if (!pos || BAD_POS.test(pos)) continue;
      let t = strip(def[1]).replace(/(\p{L})\d+\b/gu, '$1');
      if (!t || /^forma /i.test(t)) continue;
      if (t.length > 280) { const cut = t.slice(0, 280).lastIndexOf('. '); t = cut > 80 ? t.slice(0, cut + 1) : t.slice(0, 277) + '…'; }
      const g = groups[groups.length - 1];
      if (g && g[0] === pos) { if (g[1].length < 6) g[1].push(t); } else groups.push([pos, [t]]);
      continue;
    }
    if (attrs.includes('margin-top:6px') && body.startsWith('<i>')) { pos = strip(body); continue; }
  }
  if (!groups.length) continue;
  if (html.includes('<hr/>')) { /* varias entradas homógrafas: ya vienen concatenadas en orden */ }
  out[w] = groups;
  kept++;
  for (const g of groups) { defsTotal += g[1].length; posCount.set(g[0], (posCount.get(g[0]) || 0) + 1); }
}
const json = JSON.stringify(out);
fs.writeFileSync(OUT, zlib.gzipSync(Buffer.from(json), { level: 9 }));
console.log({ lemmas, kept, defsTotal, jsonMB: (json.length / 1048576).toFixed(1), gzMB: (fs.statSync(OUT).size / 1048576).toFixed(1) });
console.log([...posCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12));
