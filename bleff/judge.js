// Juez automático: decide si la definición que inventó un jugador es, en realidad, correcta.
// Usa la API de Claude. Si no hay ANTHROPIC_API_KEY, el juez está apagado y nadie suma por esto.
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
  },
  required: ['correct', 'reason'],
  additionalProperties: false,
};

const SYSTEM = `Sos el juez de "Bleff", un juego de mesa en español rioplatense. En cada ronda se lee una palabra rara y real; los jugadores inventan definiciones falsas para engañar al resto. A veces alguien, sin saberlo o por intuición, escribe una definición que es correcta.

Tu tarea: decidir si la definición del jugador expresa el mismo significado que la definición del diccionario. Es correcta si coincide en lo esencial (qué cosa es, para qué sirve o qué hace), aunque use otras palabras, sea más corta, menos precisa o tenga faltas de ortografía. No es correcta si describe otra cosa, si solo acierta la categoría general (por ejemplo "una planta" cuando es un tipo específico de árbol frutal) o si es tan vaga que valdría para casi cualquier palabra. Ante la duda, no es correcta.`;

// Devuelve true/false, o null si no se pudo juzgar.
async function judge(word, definition, candidate) {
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
  return res.parsed_output.correct === true;
}

module.exports = { enabled, judge, MODEL };
