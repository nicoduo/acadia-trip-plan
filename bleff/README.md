# Bleff

Juego de definiciones inventadas para jugar en familia, cada uno desde su celular.

## Cómo se juega

1. Alguien crea una sala y comparte el link (o el código de 4 letras).
2. En cada ronda un jugador es el **host**: elige una palabra rara pero real
   (el juego le ofrece tres con su definición de diccionario, o puede escribir la suya)
   y la lee en voz alta.
3. Los demás escriben en su celular una definición inventada que suene de diccionario.
4. El host lee todas las definiciones mezcladas con la verdadera, en el orden que le muestra
   su pantalla, y abre la votación.
5. Cada uno vota la que cree real. No se puede votar la propia.
6. Cuando todos votaron, nadie ve nada hasta que el host toca «Mostrar los resultados».
7. Puntos: 1 por cada voto que recibe tu definición y 1 si acertás la verdadera.
   El host no suma en su ronda.

Cada jugador es host una vez por vuelta; el administrador de la sala elige 1, 2 o 3 vueltas.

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
celular con Server-Sent Events. `words.js` tiene 148 palabras con su definición.

Variables de entorno: `PORT` (default 3000) y `DATA_DIR` (default `./data`).

## Desplegar

**En vivo: https://bleff-production.up.railway.app**

Corre como el servicio `bleff` del proyecto `acadia-trip-plan` en Railway, con root directory
`/bleff`, health check en `/healthz`, un volumen `bleff-data` montado en `/data` y
`DATA_DIR=/data`, así las salas sobreviven reinicios y redeploys. El servicio está conectado a
GitHub y se redespliega solo con cada push a la rama `claude/tender-lamport-osd3m1`; si el
juego pasa a `main`, hay que cambiar la rama del servicio en el panel de Railway.
