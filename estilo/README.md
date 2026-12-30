# Figurita difícil

The shared look of the games: holographic foil seals, lobed sticker buttons, round panels, one palette per game.
Live reference: https://claude.ai/artifact/CvvhCgQafhwJPK175LHfzf

`figurita.css` and `figurita.js` here are the source. Copies live in:

- `bleff/public/` (Bleff deploys with `bleff` as its root). After a change: `cp estilo/figurita.* bleff/public/`
- inline in the Zona de Salto page (its own repository) and in the Pásame el Mate artifact

## Palettes

Set `data-palette` on `<html>`, or on a single card.

| Palette | Used by |
| --- | --- |
| `sobremesa` | La Palabra Asesina |
| `kiosco` | Bleff |
| `pileta` | Zona de Salto |
| `truco` | El Impostor |
| `patio` | Contame Una |
| `billete` (default) | Pásame el Mate, Juegos Nico home |

Colors come in pairs: `--on` on `--field`, `--ink` on `--paper` and `--tint`, `--on-pop` on `--pop`.
`--soft` is quiet text on `--field`; inside a panel use `--soft-ink`.

## Pieces

- `<fig-seal a="eye" b="dagger">`: the seal, with one picture for each tilt.
- `<fig-foil key="secret" calm>`: a foil panel behind a secret; `calm` fades the foil so text can be read. `key` keeps the tilt when the page redraws.
- `shape` and `icon` on a `<fig-foil>` change its outline (`globo`, `nube`, `redonda`, `estallido`, `estampilla`, `marco`) and put a picture on it while it is covered. `<fig-icon shape icon>` is the same pair, small and flat, for lists.
- `class="cut"` on a button: the lobed sticker. Set `--cut: var(--cut-pop)` or `var(--cut-ink)`; `--k` scales the lobes. It turns to foil while pressed.

## Rules

1. Foil only on what is secret or true. Everything else is flat ink.
2. `--pop` only on what you press or have chosen.
3. No square corners, no folded or white sticker edges.
4. Titles in Sansita Swashed 900, everything else in Archivo. No emoji in the interface; the avatars players pick are theirs.
