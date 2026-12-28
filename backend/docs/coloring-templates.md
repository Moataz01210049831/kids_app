# Coloring templates (عالم الألوان)

Templates are drawn by the operator, validated by the server and served to the app as a safe region model.
Adding one needs **no app build and no API redeploy**. Users can never upload templates.

## 1. File format

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000"
     data-id="teddy-bear" data-category="animals" data-difficulty="easy"
     data-title-ar="الدبدوب اللطيف" data-title-en="Cuddly teddy bear">
  <g id="regions" fill="#ffffff" stroke="#2b2238" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">
    <path id="r-sky" data-suggested="#e3f2fd" d="M0,0 L800,0 L800,1000 L0,1000 Z"/>
    ...                                   <!-- later shapes are drawn on top -->
  </g>
  <g id="highlights" fill="#ffffff" stroke="none"> ... </g>   <!-- optional: fixed white shines -->
  <g id="details" fill="none" stroke="#2b2238" stroke-width="3.5"> ... </g>  <!-- optional: lines only -->
</svg>
```

- **Root:** `<svg>` with `viewBox` (portrait 800×1000 recommended) and only these three groups, in any order.
  `data-*` on the root are defaults for the upload form.
- **Regions** (required, 1–150): each one is a colorable shape with a unique `id="r-…"` (a–z, 0–9, `-`), closed
  (`Z`), and an optional `data-suggested="#rrggbb"` (used for the preview and the "suggested colors" option).
- **Shapes:** `path`, `circle`, `ellipse`, `rect` (also `rx`/`ry`) and `polygon`. They are all converted to
  paths. Path commands: `M L H V C S Q T A Z`, absolute or relative.
- **Colors:** `#rgb` or `#rrggbb` (or `none`) only.

### Refused (400 `svg_<reason>`)

| Code | Cause |
|---|---|
| `svg_element_not_allowed` | `script`, `style`, `image`, `use`, `foreignObject`, `a`, `animate`, `text`, `defs`, gradients, filters... |
| `svg_attribute_not_allowed` | `on*` handlers, `href`, `xlink:*`, `style`, `class`, `transform`, `clip-path`, `url(...)`, `javascript:`, other namespaces |
| `svg_doctype_not_allowed`, `svg_entity_not_allowed`, `svg_cdata_not_allowed`, `svg_comment_not_allowed`, `svg_processing_instruction_not_allowed`, `svg_text_not_allowed` | XML features a template never needs |
| `svg_invalid_structure`, `svg_no_regions`, `svg_invalid_region_id`, `svg_duplicate_region_id` | wrong groups, nested groups, missing/duplicate ids |
| `svg_open_region`, `svg_invalid_path`, `svg_invalid_shape`, `svg_out_of_bounds`, `svg_invalid_viewbox`, `svg_invalid_color` | geometry problems |
| `svg_file_too_large` (or 413), `svg_too_many_regions`, `svg_too_complex`, `svg_too_deep` | limits: 300 KB, 150 regions, 20,000 path commands |

**From Inkscape/Illustrator:** remove comments, metadata, `<defs>`, styles and text; convert objects to
paths; *flatten transforms* (Inkscape: select all → Path → Object to Path, then apply transforms); put
the colorable shapes in `<g id="regions">` with `r-` ids.

### Warnings (accepted)

- `small_regions`: regions narrower than 30 units (hard to tap; the app has zoom and tolerant tapping).
- `difficulty_mismatch`: region count outside easy 8–20, medium 20–50, advanced 50–120.

## 2. Drawing templates in code (repository)

Sources live in `coloring/authoring/templates/*.mjs` (helpers in `coloring/authoring/lib.mjs`, rules in
`coloring/authoring/README.md`):

```bash
npm run coloring:build      # (repo root) sources → coloring/templates/<category>/<id>.svg
npm run coloring:preview    # (repo root) PNG previews + approval sheet in coloring/authoring/out/
cd backend
npm run coloring:validate -- ../coloring/templates/animals/teddy-bear.svg --preview ../coloring/authoring/out
```

`coloring:validate` runs exactly the server's validator (no database, no network).

## 3. Adding a template (production)

The operator key stays in your environment only (never in a file, never in the repository). **Rotate it
with `npm run operator:key` before first use** in production.

```bash
cd backend
export OPERATOR_API_URL=https://moatazhelwa.com/creativity-api/v1
export OPERATOR_KEY=...          # paste in the terminal only
npm run coloring:upload -- ../coloring/templates/animals/teddy-bear.svg --sort 10      # hidden
# look at the preview: GET /operator/coloring/templates/teddy-bear/versions/1/preview (Postman)
npm run coloring:upload -- ../coloring/templates/animals/teddy-bear.svg --validate-only
```

Then activate (Postman "Activate", or upload with `--activate`). The app shows it on the next library load.

With Postman: import `docs/postman/coloring.postman_collection.json`, set `baseUrl` and `operatorKey`
(as a **secret** in an environment, not in the collection), then Validate → Create → Version preview → Activate.

## 4. Updating, rolling back, hiding

- **New drawing of the same template:** `npm run coloring:upload -- file.svg --slug teddy-bear --new-version`
  (or Postman "Add version"). It becomes current; add `--not-current` to stage it.
- **Rollback:** Postman "Set current version" with `{"version": 1}`.
- **Hide:** "Deactivate". Hidden templates leave the library; drafts on devices keep opening them.
- **No delete**: versions are permanent, so a child's draft never breaks.
- **Details** (titles, category, difficulty, order): Postman "Update details". The slug never changes.

## 5. What the app receives

`GET /coloring/templates/:slug/versions/:v/model`:

```json
{"schema":1,"slug":"teddy-bear","version":1,"viewBox":[0,0,800,1000],
 "regions":[{"id":"r-sky","d":"M0,0 L800,0 L800,1000 L0,1000 Z","suggested":"#e3f2fd"}],
 "highlights":["M…Z"],"details":["M…"],
 "style":{"stroke":"#2b2238","regionWidth":5,"detailWidth":3.5,"highlight":"#ffffff"}}
```

Paths use only absolute `M L C Q A Z` with numbers rounded to 0.1. The app validates the model again before
drawing it and renders it with attribute bindings only (never as HTML). The uploaded file (`source.svg`) is
kept on the server for review and is never served.
