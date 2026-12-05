# Sistema de diseño — «Expediente» (app «Se casa Pancho»)

La trivia se presenta como un **expediente policial de bar**: un escritorio oscuro, carpetas
manila con lengüeta, post-its amarillos con las respuestas y un sello rojo que cae sobre la
correcta. La metáfora no es decorativa: cada pieza del juego tiene un objeto físico que la
representa, y eso es lo que hace que un grupo de amigos con un celu en la mano entienda la
pantalla sin leer instrucciones.

| Concepto del juego | Objeto en pantalla |
|---|---|
| Fase (sala, preguntas, juego, final) | Lengüeta de la carpeta y tira superior |
| Pregunta | Título en serif grande dentro de la carpeta |
| Respuesta de cada jugador | Post-it amarillo con cinta teal |
| Veredicto de Pancho | Sello rojo «✓ ESA» cayendo sobre el post-it |
| Puntos | Tipografía mono, como un número de legajo |
| Fin del juego | Sello grande «CASO CERRADO» y podio |

## Tokens

Todos viven en `:root` de `public/app.css`.

### Color

| Token | Valor | Uso |
|---|---|---|
| `--desk` | `#221C17` | Fondo general (el escritorio) |
| `--desk-2` / `--desk-3` | `#2E2621` / `#3A302A` | Chips y barra inferior sobre el escritorio |
| `--paper` | `#F6EEDC` | Carpeta principal |
| `--paper-2` | `#EEE2C6` | Carpeta manila (secundaria) y lengüetas |
| `--paper-3` | `#E3D3AD` | Avatares, barras de progreso vacías |
| `--paper-line` | `#D8C9A3` | Líneas punteadas, bordes suaves |
| `--ink` | `#1F1A14` | Texto principal, botón primario |
| `--ink-2` / `--ink-3` | `#645A4C` / `#9A8F7E` | Texto secundario / metadatos |
| `--stamp` | `#C9372C` | Sello: acciones decisivas (confirmar, entrar) y veredicto |
| `--note` / `--note-2` | `#FFD95C` / `#F1C43B` | Post-it (degradé vertical) |
| `--note-ink` | `#4A3A00` | Texto sobre post-it |
| `--tape` | `#2F8F88` | Cinta: progreso, links, foco, fases cumplidas |
| `--ok` | `#2F7D4F` | Puntos ganados, «listo» |
| `--warn` | `#B7791F` | Barra «sin conexión» |

Reglas:
- **Un solo rojo y se usa poco.** `--stamp` aparece solo en el botón decisivo de cada pantalla y
  en el sello del veredicto. Nunca en texto corrido ni en más de un botón a la vez.
- **El amarillo es exclusivo de las respuestas.** Nada más en la interfaz es post-it; así el ojo
  sabe que lo amarillo es «algo que alguien dijo».
- **El teal es el color de sistema**: progreso, foco, links, cinta. Nunca compite con el sello.
- Contraste: tinta sobre papel 14:1; tinta de post-it sobre amarillo 9:1; blanco sobre sello 4.9:1.

### Tipografía

| Rol | Fuente | Fallback |
|---|---|---|
| Display (preguntas, títulos, post-its) | Fraunces, eje `opsz` 72–144 | Iowan Old Style, Georgia |
| Cuerpo (formularios, listas) | system-ui | — |
| Mono (sellos, lengüetas, puntos, metadatos) | IBM Plex Mono | ui-monospace |

- Las preguntas se componen en Fraunces a 24 px con `text-wrap: balance`: es lo único grande de
  la pantalla, porque es lo único que todos leen a la vez.
- Todo lo que es «etiqueta de archivo» (lengüetas, sellos, fases, PIN) va en mono, mayúsculas y
  tracking de 0.14–0.2 em. Es el único lugar donde se usan mayúsculas.
- Las fuentes se cargan de Google Fonts con `display=swap`; si no hay red para eso, el fallback
  mantiene la misma jerarquía.

### Espaciado y forma

- Escala de 4: `4 / 8 / 12 / 16 / 24 / 32 / 48 px` (`--s-1` a `--s-7`).
- Radios: papel `4 px`, post-it `2 px`, botones y chips `999 px`. El papel es anguloso; lo que se
  toca es redondo.
- Target mínimo táctil: `48 px` (`--tap`). Los post-its, cuando son botones, miden ≥ 96 px de alto.
- Ancho máximo de la columna: `560 px`. Está pensado para un celular en vertical; en una
  pantalla grande queda centrado como una carpeta sobre la mesa.

### Movimiento

- `stamp-in` (420 ms, ease-out con rebote): el sello entra grande, rota y se asienta. Se usa en el
  veredicto y en «Caso cerrado». Es la única animación con personalidad.
- Progreso y selección: 160–300 ms, sin rebote.
- Post-its con rotación de −1.5°, 1° y −0.5° según posición, para que no parezcan una grilla.
- `prefers-reduced-motion`: todo queda instantáneo.
- Vibración corta (`navigator.vibrate`) en el celu de quien suma puntos, si el dispositivo lo permite.

## Componentes

| Clase | Qué es |
|---|---|
| `.folder[data-tab]` | Carpeta: superficie principal. El atributo `data-tab` es el texto de la lengüeta. `.manila` para la secundaria. |
| `.stamp` | Sello rotado con textura (máscara de ruido SVG). `.big`, `.in` (animado), `.teal`, `.ok`. |
| `.note` | Post-it. Como `<button>` es seleccionable (`.selected`); `.faded` para las descartadas. `.count` arriba a la derecha, `.who` para los nombres. |
| `.btn` | Botón pill. `.primary` (tinta), `.stamp-btn` (rojo, mono, mayúsculas: una por pantalla), `.quiet`, `.danger`, `.sm`, `.link`. |
| `.field` | Etiqueta mono + input con subrayado. `.pin` para el PIN. |
| `.player` / `.chip` | Fila de jugador con avatar y tags (`.tag.pancho`, `.ok`, `.wait`, `.mono`). Chip compacto para progreso. |
| `.progress` | Contador `n/total` + barra teal. |
| `.phase-strip` | Las cuatro fases; la actual en amarillo, las pasadas en teal. |
| `.podium` | Tres escalones, el primero en post-it. |
| `.tabbar` | Barra inferior fija: Juego · Puntos · Perfil (· Anfitrión). Punto rojo cuando el jugador debe responder. |
| `.toast` | Mensaje breve; `.err` en rojo sello. |
| `.offline` | Franja superior ámbar mientras no hay conexión. |

## Voz

- Español rioplatense, voseo, frases cortas. «Tocá la respuesta correcta», no «Seleccione».
- El juego habla de Pancho en tercera persona a los demás, y en segunda a él («Vos sos Pancho»).
- Los estados de espera siempre dicen a quién se espera: «Esperando al resto», «Pancho está
  eligiendo…». Nunca un spinner mudo.
- Las confirmaciones nativas (`confirm`) solo para acciones que afectan a otros: cerrar respuestas,
  saltar, reiniciar, borrar todo.
