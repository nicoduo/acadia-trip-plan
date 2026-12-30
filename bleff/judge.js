// Juez automático: pule la ortografía y la puntuación de cada definición enviada y decide si,
// en realidad, es correcta. Usa la API de Claude. Sin ANTHROPIC_API_KEY está apagado: las
// definiciones quedan como se escribieron y nadie suma por acertar.
'use strict';

const MODEL = 'claude-opus-5-6';
let client = null;

function enabled() { return !!process.env.ANTHROPIC_API_KEY; }

function getClient() {
  if (!client) {
    const Anthropic = require('@anthropic-ai/sdk');
    client = new Anthropic({ timeout: 20000, maxRetries: 1 });
  }
  return client;
}

const SCHEMA = {
  type: 'object',
  properties: {
    correct: { type: 'boolean', description: 'true si la definición del jugador expresa el mismo significado que la del diccionario' },
    reason: { type: 'string', description: 'una frase corta, en español' },
    corrected: { type: 'string', description: 'la definición del jugador con ortografía, tildes, mayúsculas y puntuación corregidas, sin cambiar palabras ni estilo' },
  },
  required: ['correct', 'reason', 'corrected'],
  additionalProperties: false,
};

const SYSTEM = `Sos el juez de "Bleff", un juego de mesa en español rioplatense. En cada ronda se lee una palabra rara y real; los jugadores inventan definiciones falsas para engañar al resto. A veces alguien, sin saberlo o por intuición, escribe una definición que es correcta.

Tenés dos tareas.

1. Corregir la definición del jugador para que se lea como las demás y no se delate por cómo está escrita: arreglá ortografía, tildes, mayúscula inicial, puntuación y errores de tipeo; sacá espacios o puntos de más y cerrá con punto. No cambies palabras, orden ni estilo: dejá el voseo, los regionalismos, el humor y las imprecisiones tal cual, porque son parte del juego. Si ya está bien, devolvela idéntica. Si no es texto corregible (vacío, solo símbolos), devolvela tal cual.

2. Decidir si la definición del jugador expresa el mismo significado que la definición del diccionario. Es correcta si coincide en lo esencial (qué cosa es, para qué sirve o qué hace), aunque use otras palabras, sea más corta, menos precisa o tenga faltas de ortografía. No es correcta si describe otra cosa, si solo acierta la categoría general (por ejemplo "una planta" cuando es un tipo específico de árbol frutal) o si es tan vaga que valdría para casi cualquier palabra. Ante la duda, no es correcta.`;

// Devuelve { ok: true/false/null, text: definición corregida }, o null si no se pudo evaluar.
async function review(word, definition, candidate) {
  if (!enabled()) return null;
  const { jsonSchemaOutputFormat } = require('@anthropic-ai/sdk/helpers/json-schema');
  const user = `Palabra: ${word}\nDefinición del diccionario: ${definition}\nDefinición del jugador: ${candidate}`;
  const res = await getClient().beta.messages.parse({
    model: MODEL,
    max_tokens: 1024,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: jsonSchemaOutputFormat(SCHEMA) },
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
  });
  if (res.stop_reason !== 'end_turn' || !res.parsed_output) return null;
  const out = res.parsed_output;
  const text = typeof out.corrected === 'string' && out.corrected.trim() ? out.corrected.trim() : candidate;
  return { ok: out.correct === true, text };
}

module.exports = { enabled, review, MODEL };
