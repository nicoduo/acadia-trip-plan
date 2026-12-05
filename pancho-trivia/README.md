# Se casa Pancho — ¿Quién conoce mejor a Pancho?

Trivia multijugador para jugar entre amigos, cada uno desde su celular. Un servidor Node sin
dependencias, una sola página, estado persistido en disco y actualizaciones en tiempo real.

## Cómo se juega

1. **Sala.** Cada amigo abre el link, elige nombre, avatar y un PIN de 4 números. El perfil queda
   guardado en el celu; con el PIN se recupera desde cualquier otro.
2. **Preguntas.** El anfitrión abre la ronda. Cada jugador propone hasta 2 preguntas sobre Pancho.
   El anfitrión además carga preguntas base y elige qué jugador es Pancho.
3. **Juego.** Pregunta por pregunta (primero las base, después las de los jugadores mezcladas):
   - todos responden en texto libre desde su celu, sin ver las respuestas de los demás;
   - cuando respondieron todos los activos, se cierra sola; Pancho ve los post-its agrupados
     (respuestas iguales se juntan) y marca una o varias como correctas;
   - quien escribió una respuesta marcada suma 10 puntos; todos ven el veredicto y la tabla;
   - Pancho o el anfitrión pasan a la siguiente.
4. **Final.** Podio, tabla completa y el historial de todas las preguntas.

## Roles

| Rol | Cómo se obtiene | Qué puede hacer |
|---|---|---|
| Jugador | Entra con nombre + PIN | Proponer 2 preguntas, responder, ver puntos |
| Pancho | El anfitrión lo marca en su panel | Cerrar respuestas, elegir la(s) correcta(s), avanzar |
| Anfitrión | Abre `/?host=LLAVE` (o pone la llave en Perfil) | Todo: fases, preguntas base, editar/borrar/ordenar, marcar ausentes, saltar, reiniciar, borrar todo |

El anfitrión también puede ser jugador: la llave se suma al perfil, no lo reemplaza. Si Pancho no
está mirando el celu, el anfitrión puede elegir por él desde su propio panel.

## Correr local

```bash
cd pancho-trivia
HOST_KEY=mi-llave npm start      # http://localhost:3000 — panel en /?host=mi-llave
npm test                          # prueba de punta a punta (perfiles, ronda completa, reinicio)
```

Variables:

| Variable | Default | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto HTTP |
| `DATA_DIR` | `./data` | Dónde se guarda `state.json` (en Railway: un volumen en `/data`) |
| `HOST_KEY` | `pancho-host` | Llave del anfitrión. **Cambiarla en producción.** |
| `GROOM_NAME` | `Pancho` | Nombre del novio en toda la interfaz |

## Cómo está hecho

- `server.js` — HTTP + API JSON + Server-Sent Events. El estado vive en memoria y se escribe de
  forma atómica a `state.json` después de cada cambio (y al recibir `SIGTERM`). Cada cliente
  recibe una **vista según su rol**: mientras se responde, nadie ve las respuestas ajenas; en la
  elección se ven anónimas; en el veredicto, con nombres.
- `public/app.js` — cliente vanilla, sin build. Se renderiza entero en cada cambio de versión
  (conservando el input donde estés escribiendo). Tiempo real por SSE con reconexión automática,
  más polling cada 8 s y al volver a la app, así los celulares que se bloquean no quedan colgados.
- `public/app.css` — el sistema de diseño «Expediente». Ver [`DESIGN.md`](DESIGN.md).
- `test.js` — recorre una partida completa contra el servidor real, incluido un reinicio del
  proceso para verificar la persistencia.

## Deploy (Railway)

Servicio desde este repo con *root directory* `pancho-trivia`, un volumen montado en `/data` y las
variables `DATA_DIR=/data` y `HOST_KEY=<secreto>`. `railway.json` define el start command y el
healthcheck en `/healthz`.

### Producción

- URL: https://se-casa-pancho-production.up.railway.app
- Railway: proyecto `pancho-trivia` (id `f3ca4e3f-6450-4177-98bd-15847e08d98c`), servicio `se-casa-pancho`,
  entorno `production`, volumen `se-casa-pancho-data` en `/data`.
- Deploya solo con cada push a la rama `claude/pancho-trivia-multiplayer-aw5xch` (root directory `/pancho-trivia`).
- La llave del anfitrión está en la variable `HOST_KEY` del servicio; no está en el repo.
