# Bleff

Juego de definiciones inventadas para jugar en familia, cada uno desde su celular.

## Cómo se juega

1. Alguien crea una sala y comparte el link (o el código de 4 letras). Cada jugador entra con
   su nombre y un emoji (se le asigna uno al azar y puede elegir otro, también desde la sala);
   en todas las pantallas aparece como una píldora «emoji + nombre».
2. En cada ronda un jugador es el **host**: elige una palabra rara pero real y la lee en voz
   alta. El juego le ofrece tres con su definición, o puede escribir la suya: el servidor la
   busca en un diccionario local de 77.877 palabras y le propone las definiciones.
3. Los demás escriben en su celular una definición inventada que suene de diccionario.
4. El host lee todas las definiciones mezcladas con la verdadera, en el orden que le muestra
   su pantalla, y abre la votación.
5. Cada uno vota la que cree real. No se puede votar la propia.
6. Cuando todos votaron, nadie ve nada hasta que el host toca «Mostrar los resultados».
7. Puntos: 1 por cada voto que recibe tu definición y 1 si acertás la verdadera.
   Antes de leerlas, el juez automático corrige ortografía, tildes y puntuación de todas las definiciones (sin cambiar palabras ni estilo), así ninguna se delata por cómo está escrita.
   Si una definición inventada resulta ser correcta (lo decide el mismo juez), su autor suma 2 más.
   El host no suma en su ronda, salvo que nadie acierte la verdadera: entonces se lleva 3.

Cada jugador es host una vez por vuelta; el administrador de la sala elige 1, 2 o 3 vueltas.

Una franja arriba de la pantalla dice en todo momento qué te toca o a quién estás esperando.
Si la espera pasa de 10 segundos aparece «¡Apurá! 🍅»: a quienes demoran les cae un tomatazo
en la pantalla, que se limpia pasando el dedo o se va solo a los 20 segundos. Cada jugador tiene 3 tomates
por partida; el stock se ve arriba como «🍅 ×3».

## Sesión persistente

Al entrar, el celular guarda un token de sesión en `localStorage`. Si se cierra la ventana,
se bloquea el teléfono o se corta la red, al volver a abrir el link el jugador sigue en su
lugar, con sus puntos y en la fase en la que esté la partida. Las salas se guardan en disco
(`DATA_DIR/rooms.json`) y sobreviven un reinicio del servidor. Una sala sin actividad en 36 h
se borra.

## Correrlo

```bash
cd bleff
npm start          # http://localhost:3000
```

Sin dependencias. `server.js` sirve la página, expone una API JSON y empuja el estado a cada
celular con Server-Sent Events. `words.js` tiene las 148 palabras curadas que se sugieren al
host. `dictionary.json.gz` (3,9 MB) es el diccionario para las palabras propias; `dictionary.js`
lo carga al arrancar (unos 90 MB de memoria) y busca con tolerancia a mayúsculas, tildes,
plurales y femeninos.

## El diccionario

Las definiciones salen del **Wikcionario en español** (licencia CC BY-SA 4.0), ya procesadas
por reader.dict y publicadas en formato StarDict en la rama `crosspoint` de
[jcordon5/diccionario-es-pocketbook](https://github.com/jcordon5/diccionario-es-pocketbook).
`tools/build-dictionary.js` convierte ese StarDict en `dictionary.json.gz`: descarta las formas
flexionadas, nombres propios, siglas y afijos, y guarda hasta 6 acepciones por categoría.
Para regenerarlo con una versión más nueva:

```bash
git clone --depth 1 -b crosspoint https://github.com/jcordon5/diccionario-es-pocketbook /tmp/dic
gunzip /tmp/dic/Diccionario-espanol.dict.gz /tmp/dic/Diccionario-espanol.idx.gz
node tools/build-dictionary.js /tmp/dic/Diccionario-espanol dictionary.json.gz
```

El DRAE no se usa: no es de uso libre.

Variables de entorno: `PORT` (default 3000) y `DATA_DIR` (default `./data`).

## Desplegar

**En vivo: https://bleff-production.up.railway.app**

Corre como el servicio `bleff` del proyecto `acadia-trip-plan` en Railway, con root directory
`/bleff`, health check en `/healthz`, un volumen `bleff-data` montado en `/data` y
`DATA_DIR=/data`, así las salas sobreviven reinicios y redeploys. El servicio está conectado a
GitHub y se redespliega solo con cada push a la rama `claude/tender-lamport-osd3m1`; si el
juego pasa a `main`, hay que cambiar la rama del servicio en el panel de Railway.

## Juez automático (opcional)

Si la variable `ANTHROPIC_API_KEY` está definida, cada definición enviada se manda a la API de Claude
(modelo `claude-opus-5-6`) en una sola llamada que la pule (ortografía y puntuación) y decide si, sin querer,
es correcta. El pase a la lectura espera a que terminen las evaluaciones pendientes (8 s como máximo). Sin la
variable el juego funciona igual: las definiciones quedan como se escribieron y nadie suma esos 2 puntos. Se puede probar en local apuntando `ANTHROPIC_BASE_URL` a una API de prueba.
