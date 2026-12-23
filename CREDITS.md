# Credits

Everything here is original: the world, place names, unit names, icons, terrain and sounds. The look is inspired by desert sci-fi and strategy games in general; no names, logos, fonts, art, icons, sounds or text from any existing game or book are used.

## Fonts (SIL Open Font License 1.1)

Self-hosted in `assets/fonts/`, license texts in `assets/fonts/licenses/`.

- Cinzel by Natanael Gama, The Cinzel Project Authors
- Rajdhani by Indian Type Foundry
- Inter by Rasmus Andersson, The Inter Project Authors

## Generated at runtime

- Terrain: Perlin noise heightfield with hillshading, rendered in a Web Worker (`js/engine/terrain.js`).
- Map regions: Voronoi cells with warped borders (`js/engine/geometry.js`).
- Sound: synthesized with the Web Audio API (`js/ui/audio.js`). No audio files.
- Icons: hand-written SVG symbols in `index.html`.
