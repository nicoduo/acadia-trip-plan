'use strict';

// A small deck of our own, used by the tests and whenever no private deck is configured.
// See README.md for the fields and for how to plug in a full deck.

module.exports = [
  { id: 'v1', g: 'verso', t: 'verso', s: 'Muestra', x: '¿Qué fue lo más raro que comiste en tu vida?' },
  { id: 'v2', g: 'verso', t: 'verso', s: 'Muestra', x: '¿Cuándo te confundieron con otra persona?' },
  { id: 'v3', g: 'verso', t: 'verso', s: 'Muestra', x: '¿Qué te olvidaste en un colectivo o un taxi?' },
  { id: 'v4', g: 'verso', t: 'verso', s: 'Muestra', adulto: true, x: '¿Qué hiciste el día que terminaste la escuela?' },
  { id: 'c1', g: 'conoces', t: 'adivinen', s: 'Muestra', x: '¿Qué pido siempre en una heladería?' },
  { id: 'c2', g: 'conoces', t: 'adivinen', s: 'Muestra', x: '¿Qué ruido no soporto?' },
  { id: 'c3', g: 'conoces', t: 'adivinen', s: 'Muestra', duo: true, x: '¿Qué te pediría prestado para siempre?' },
  { id: 'm1', g: 'mesa', t: 'senalen', s: 'Muestra', x: 'Señalen a quien se comería la última empanada sin preguntar.' },
  { id: 'm2', g: 'mesa', t: 'mesa', s: 'Muestra', x: '¿Qué frase se repite siempre en esta casa?' },
  { id: 'm3', g: 'mesa', t: 'mesa', s: 'Muestra', cierre: true, x: 'Para cerrar: cada uno elija su momento preferido de hoy.' },
  { id: 'r1', g: 'retos', t: 'reto', s: 'Muestra', x: 'Inventen un saludo secreto y háganlo delante de todos.' },
  { id: 'r2', g: 'retos', t: 'reto', s: 'Muestra', x: 'Contá tu día como si fuera el relato de un partido.' },
  { id: 'd1', g: 'frente', t: 'contar', s: 'Muestra', orden: 1, rel: 'gen', x: '¿Qué te gusta de los ratos que pasamos juntos?' },
  { id: 'd2', g: 'frente', t: 'contar', s: 'Muestra', orden: 2, rel: 'sube', x: '¿Qué pensaste la primera vez que me viste?' },
  { id: 'd3', g: 'frente', t: 'contar', s: 'Muestra', orden: 3, rel: 'baja', x: '¿Qué te gustaría que hagamos más seguido?' },
  { id: 'o1', g: 'fotos', t: 'contar', s: 'Muestra', x: 'Buscá una foto movida y contá qué estaba pasando.' },
];
