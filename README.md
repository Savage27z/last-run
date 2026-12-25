# LAST STOP

First-person roulette in the dining car of a night train that never stops. Fiction: the shot is cut to black and the aftermath is brief and never shows a wound.

    pnpm install
    pnpm dev        # play at http://localhost:5173, rules page at /bench.html
    pnpm test       # rules, RNG, AI and motion tests
    pnpm build      # typecheck and production build in dist/

## Controls

| Input | Action |
| --- | --- |
| Mouse | Look around |
| Click or Space | Pick up, spin, raise, pass |
| Hold click or Space | Pull the trigger |
| Right click or F | Lean in |
| Esc or P | Pause |
| Touch: drag | Look around |
| Touch: tap | Pick up, spin, raise, pass |
| Touch: hold still | Pull the trigger |
| Touch: Lean in / Pause | Bottom corners of the screen |

## Layout

- `src/game`: rules, seeded RNG, AI plans and dialogue. Pure TypeScript, compiled without DOM types.
- `src/engine`: renderer and film look, clock, audio, assets, settings.
- `src/world`: carriage, landscape, lamp, tableware, revolver, sway.
- `src/cast`: characters, arm IK, faces, skin.
- `src/play`: the ride itself, camera, input, how the revolver moves.
- `src/ui`: menus, subtitles, ticket.
- `tools`: scripts that rebuild and slim `public/assets`.

The host of an online game would keep the full `GameState` and send players `publicView(state)`, which leaves out the cylinder and the RNG.

## Rebuilding the assets

In an empty art folder, run `tools/fetch_polyhaven.py`, and put the Rocketbox avatars listed in `CREDITS.md` under `rb/<avatar>/` and the animations under `rb/anim/`. Then run `tools/prepare_textures.py`, `tools/convert_avatars.py` and `tools/build_revolver.py` (the last two inside Blender 5.2), and finally `tools/pack_assets.sh <art folder>`.
