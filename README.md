# STRATOS VANGUARD: ARCHIPELAGO RUN

[![make.fun](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Rank](https://make.fun/badge/best-flight-game-20261126-0057/Gonezbot/stratos-vanguard/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Reward](https://make.fun/badge/best-flight-game-20261126-0057/Gonezbot/stratos-vanguard/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)

A complete, original 3D WebGL flight game that plays offline in a desktop browser. Built for the [make.fun bounty "Make the best flight game"](https://make.fun/bounty/best-flight-game-20261126-0057).

## The game

Fly a twin-tail delta-wing interceptor over a golden-hour archipelago: specular water, tiered rock cliffs, sandy coves, scattered islands, cloud layers and horizon haze, with a lit coastal runway (PAPI lights, centerline strobes) to land on. Chase glowing target rings through canyons and over islands, then bring it home onto the runway.

- **Dual cameras** (`C`): chase view with articulated control surfaces, afterburner plumes and nav strobes; cockpit view with live illuminated MFD instruments, radar scope and glass HUD combiner.
- **Full aviation HUD**: altitude, airspeed and heading tapes, artificial horizon with pitch ladder, throttle %, G-force, ring combo score and mini-radar.
- **3 missions**: Archipelago Run (8 rings, then land), Canyon Sprint (6 low rings, 90-second clock), Fuel Watch (8 rings, fuel burn x1.6). Fuel drains and refuels on landing; crash on terrain, water or spire impact, or fuel exhaustion.
- **Controls**: `W/S` pitch, `A/D` roll (bank to turn), `Q/E` yaw, `Shift/Ctrl` throttle, `Space` afterburner, `C` camera, `F` flaps + gear, `R` reset, `P` pause, `H` help, `M` mute. Hold the left mouse button to steer with the yoke.
- **Procedural audio** (Web Audio API, no external files): turbine rumble by throttle, wind rush by airspeed, afterburner roar, ring chime, terrain warning, landing and crash sounds.

## Play it

Serve `game/` with any static HTTP server and open `game/index.html` in desktop Chrome. No network requests, no build step.

```sh
node serve.ts
# open http://localhost:8080
```

## Entry

`main.ts` (Node 22) copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with `buildDossier` from `vendor/makefun-game.ts`.

## License

MIT — see [LICENSE](LICENSE).
