# Coloring template authoring

Sources for the original coloring templates of عالم الألوان. Each file in `templates/` is a small
program that draws one picture with the helpers in `lib.mjs` and returns a `Template`.

```
npm run coloring:build      # templates/*.mjs -> coloring/templates/<category>/<id>.svg
npm run coloring:preview    # coloring/authoring/out/<id>.png + approval-sheet.png (Edge headless)
```

`out/` is git-ignored. The built SVGs in `coloring/templates/` are what gets validated and uploaded to
the server (see `backend/docs/coloring-templates.md` once the backend part of C1 exists).

## Rules every template follows

- `viewBox="0 0 800 1000"`; the root carries `data-id`, `data-version`, `data-category`,
  `data-difficulty`, `data-title-ar` and `data-title-en`.
- Only `<path>` elements with absolute `M L C Q A Z` commands, in three groups:
  - `#regions`: the colourable areas, painted in order (later regions cover earlier ones). Every
    region has a unique `id="r-…"` and a `data-suggested` colour.
  - `#highlights`: fixed white shine, not colourable.
  - `#details`: open strokes drawn on top (whiskers, folds, waves).
- No text, images, styles, scripts, links, transforms or `url(...)`.
- Difficulty by region count: easy 8–20, medium 20–50, advanced 50–120. Keep regions at least
  ~30 units wide where possible; smaller ones are listed by the preview script.
- Shared edges between neighbouring regions use `part()` / `segments()` so they meet exactly.
