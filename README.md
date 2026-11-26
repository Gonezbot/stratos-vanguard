# STRATOS VANGUARD: ARCHIPELAGO RUN

[![make.fun](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Rank](https://make.fun/badge/best-flight-game-20261126-0057/Gonezbot/stratos-vanguard/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Reward](https://make.fun/badge/best-flight-game-20261126-0057/Gonezbot/stratos-vanguard/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)

A complete, original 3D WebGL flight game that plays offline in a desktop browser. Built for the [make.fun bounty "Make the best flight game"](https://make.fun/bounty/best-flight-game-20261126-0057).

## The game

Fly a twin-tail delta-wing interceptor over a golden-hour archipelago: specular water, tiered rock cliffs, sandy coves, scattered islands, cloud layers and horizon haze, with a lit coastal runway (PAPI lights, centerline strobes) to land on. Chase glowing target rings through canyons and over islands, then bring it home onto the runway.

- **Dual cameras** (`C`): chase view with articulated control surfaces, afterburner plumes and nav strobes; cockpit view with live illuminated MFD instruments, radar scope and glass HUD combiner.
- **Full aviation HUD**: altitude (feet) and airspeed (knots) tapes with vertical speed, heading tape, artificial horizon with pitch ladder, flight-path marker, throttle %, G-force, boost meter, ring combo score, guide arrow to the next ring and mini-radar.
- **3 missions**: Archipelago Run (14 rings, then land), Canyon Sprint (6 low rings, 90-second clock), Fuel Watch (8 rings, fuel burn x1.6). Fuel drains and refuels on landing; crash on terrain, water or spire impact, or fuel exhaustion — a crash respawns you at the last ring with a score penalty. Landings are graded S/A/B/C from sink rate, centreline offset and touchdown zone.
- **Three time-of-day presets** (`T`): golden hour, dusk and midday, each with its own sky, sun, fog, sea and cloud lighting. The runway PAPI reads your real glide-path angle (two white / two red on glide path).
- **Controls**: `W/S` pitch (stick: `W` nose down), `A/D` roll (bank to turn), `Q/E` yaw, `Shift`/`Z` or mouse wheel throttle, `Space` afterburner, `C` camera, `F` flaps, `G` gear, `T` time of day, `I` invert pitch, `R` reset, `P` pause, `H` help, `M` mute. Hold the left mouse button to steer with the yoke.
- **Procedural audio** (Web Audio API, no external files): turbine rumble by throttle, wind rush by airspeed, afterburner roar, ring chime, terrain and stall warnings, gear/flap clunk, landing and crash sounds.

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
