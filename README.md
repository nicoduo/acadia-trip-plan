# Juegos Nico

One zero-dependency Node server:

| Path | What |
|---|---|
| `/` | **Juegos Nico** — a phone-friendly home linking every game (`home/index.html`) |
| `/game` | **La Palabra Asesina** (see below) |
| `/impostor` | **El Impostor** (see below) |
| `/contame` | **Contame Una** (see below) |
| `/acadia` | The original Acadia trip plan, 8–11 October 2026 (`index.html`) |

Bleff, the other game linked from the home, lives on its own Railway service built from the
`bleff/` directory of branch `claude/tender-lamport-osd3m1`. To add a game to the home, add a card
in `home/index.html`.

# Acadia trip plan — 8–11 October 2026

A single-page, self-contained trip plan for Acadia National Park with a three-year-old,
built around a Thursday-afternoon arrival at Portland (PWM) and a Sunday-afternoon departure.

**The premise:** the flights leave exactly two usable days — Friday and Saturday — so the
plan treats those as the whole trip rather than pretending it's a long weekend.

## What's in it

- **Interactive map** of all 23 stops, colour-coded by day. Friday's east-side cluster and
  Saturday's west-side cluster sit on opposite corners of the island, which is the plan's
  central constraint made visible.
- **A Neither / Add hikes / Add bike ride toggle** that adds optional stops to both the map
  and the list, and states what each option costs you. Add-ons keep their day's colour and
  carry a dashed ring, so you can see where they'd slot in.
- **Tide and daylight tables** for the actual dates. Tide pooling at Ship Harbor only works
  within ~90 minutes of low tide, and exactly one usable window survives the flight schedule.
- **Cadillac Summit reservation drop times** — the $6 timed-entry slots release at 10:00 ET
  two days ahead, and one of those mornings falls while you're at the departure gate.
- **A Seal Cove vs Ellsworth comparison** showing the total driving comes out about even,
  so the choice rests on what the lodging itself gives you rather than proximity.

## La Palabra Asesina (party game) — `/game`

The same server also hosts **La Palabra Asesina**, a phone-first version of the dinner-table game
(two bowls: everyone's name and a word each person wrote; you draw one of each and must get your
target to say your word). The whole interface is in Spanish (rioplatense "vos" forms).

- **Host:** open `/game`, tap *Crear partida nueva*, share the code or join link. Optionally add
  extra words to the bowl, then *Empezar* (minimum 3 players). The host can also play.
- **Players:** open `/game` on a phone, enter the code, a name and a word for the bowl. Once the
  game starts, the page shows their target and word behind a tap-to-reveal cover. Nobody draws
  the word they wrote themselves (when the bowl allows it).
- **Kills:** the hunter taps *"¡X la dijo!"*; the target gets a confirm/dispute prompt on their
  phone. The host sees pending claims and can rule anyone out directly.
- **"¡Palabra asesina!":** a player who thinks they know their hunter can accuse them. Right: the
  hunter is out. Wrong: the accuser is out. Whoever was hunting the eliminated player inherits
  their target and word.
- **After:** *Jugar de nuevo* re-deals targets and words to the same players; *Volver a la sala*
  lets more people join. The host also gets per-player rejoin links.

The code is `game/game.js` (JSON API under `/api/game`, no dependencies) and `game/index.html`
(the client; polls every 3 s, no websockets). State is kept in memory and mirrored to
`$DATA_DIR/games.json` (default `./data/`, gitignored) so a restart doesn't lose a game in
progress. Games expire after 7 days of inactivity. On Railway, mount a volume at `DATA_DIR` if
you want games to survive redeploys; without one they survive restarts but not new deploys.

## El Impostor (party game) — `/impostor`

Everyone gets the same word on their phone, except the impostor, who only sees that they are the
impostor. Players say a related word out loud, twice around in the order they sit (the phones don't
track turns), then vote, on their phones or out
loud.

- **Points:** impostor caught, 1 point to everyone else. Impostor gets away, 2 points to them. With
  2 or 3 impostors each player votes for that many people and points count per impostor. A tie for
  the last place catches nobody in the tie.
- **Options (host, in the lobby):** 1, 2 or 3 impostors (at least 3, 5 or 7 players); show the
  category, to the impostor too; vote on the phones (secret) or out loud, where the host marks who
  was thrown out; play with your own words. With own words everyone enters 3 before
  each round (unused ones come prefilled; with the category on, each word is for a category drawn at random) and one is drawn, never one the impostor wrote unless
  there is no other.
- **If someone vanishes:** the host can go on without them or remove them, and if the host's page is
  away for 45 seconds anyone can take over. Latecomers join in the next round.

`impostor/impostor.js` is the rules and the JSON API (`/api/impostor`), `impostor/words.js` the
built-in words by category, `impostor/index.html` the client (polls every 1.5 s). State is mirrored
to `$DATA_DIR/impostor.json`; rooms expire after 7 days. `npm test` runs the rules' tests.

## Contame Una (party game) — `/contame`

Question cards for a family, inspired by the *Che, Contame* Familia decks. The turn goes around; the
card decides what happens:

- **Verdad o verso:** you secretly pick the truth or a made-up story and tell it; the others vote.
  1 point for each one who gets it right, and 1 to you per person fooled.
- **¿Cuánto me conocés?:** the others say out loud what you would answer; you tell the truth and mark
  who got it. 1 point to each of them, and 1 to you if anyone did.
- **Toda la mesa** (3 or more players): point at someone all at once, 1 point for agreeing with the
  table; or just talk.
- **Retos:** do it with the person the card names, 1 point each.
- **Sin vueltas** and **Álbum de fotos:** just talk, no points. The first only shows up once the game
  is halfway (or after 6 cards without a limit).

The card is face down, under foil, until each person turns it over on their phone. Any card can be
passed at no cost. Everyone says whether they are a parent, a child or another
relative, so "you" and "me" on the cards fit whoever asks and answers. Someone without a phone can
play on another player's phone.

**The deck.** The published cards are a paid product and this repository is public, so their text is
not here: without a private deck the game uses the short sample in `contame/muestra.js`. The server
takes a full deck from `CONTAME_CARTAS` (the JSON, gzipped, in base64) or from
`$DATA_DIR/contame-cartas.json`. Each card has `id`, `x` (text), `s` (deck name), `g` (`verso`,
`conoces`, `mesa`, `retos`, `frente`, `fotos`) and `t` (`verso`, `adivinen`, `senalen`, `mesa`, `reto`,
`contar`); optionally `rel` (`sube`: a parent answers a child, `baja`: the reverse, `gen`: either),
`adulto` (not for children), `duo` (only one person guesses), `orden` (read in order) and `cierre`
(only as the last card).

`contame/contame.js` is the rules and the JSON API (`/api/contame`), `contame/index.html` the client.
State is mirrored to `$DATA_DIR/contame.json`; rooms expire after 7 days.

## Running it

```bash
npm start          # http://localhost:3000
```

No dependencies. `server.js` is a ~50-line Node http server that reads `index.html` once at
boot, pre-gzips it, and serves it with an ETag. `index.html` is fully self-contained —
Leaflet is inlined, so the only network request at view time is for map background tiles.

## Deploying

Configured for Railway via `railway.json` (Nixpacks, `node server.js`, health check at
`/healthz`). It will run unmodified anywhere that sets `PORT` — Render, Fly, Heroku, Cloud Run.

## A note on the data

Tide predictions are NOAA station 8413320 (Bar Harbor). Sunrise and sunset are computed for
44.39°N, 68.20°W in Eastern Daylight Time. Drive times are off-peak estimates — the Sunday
departure deliberately carries extra margin, because Route 1 through Ellsworth backs up on
holiday weekends and the return ticket is non-refundable.

Personal booking details have been removed from this public copy.

## Sources

- [Cadillac Summit Road vehicle reservations — NPS](https://www.nps.gov/acad/planyourvisit/vehicle_reservations.htm)
- [Island Explorer shuttle](https://www.exploreacadia.com/)
- [NOAA tide predictions, Bar Harbor](https://tidesandcurrents.noaa.gov/stationhome.html?id=8413320)
- [Bar Island fast facts — NPS](https://www.nps.gov/articles/000/bar-island-fast-facts.htm)
- [Carriage roads — NPS](https://www.nps.gov/acad/planyourvisit/carriage-roads.htm)
