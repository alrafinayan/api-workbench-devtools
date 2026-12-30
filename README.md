# API Workbench DevTools

A developer workbench for inspecting API JSON responses — validate, format,
explore as a tree, query with JSONPath, search, diff two payloads, generate
TypeScript interfaces, and keep named snippets. Everything runs locally in
your browser: no network calls, no tracking, your payloads never leave the page.

**Live demo:** https://alrafinayan.github.io/api-workbench-devtools/

## Features

- **Validate with friendly errors** — paste JSON and get a valid/invalid badge;
  errors show line, column and the text around the problem.
- **Format / minify / sort keys** — pretty-print with 2-space indent, minify to
  one line, or sort object keys at every depth. Copy or download as `.json`,
  or open a `.json` file from disk.
- **Built-in sample payloads** — user list, order, error response and weather,
  so you can explore every tool immediately.
- **Tree view** — expand/collapse any node (or all at once), with type-coloured
  values, item/key counts, and click-a-key-to-copy-its-path.
- **JSONPath-style query** — `$.a.b`, `$.a[0]`, `$.a[-1]`, `$.a[*].id`,
  `$.a.*.id`, `$..id` (recursive descent), `$['trace-id']` (quoted keys),
  `$.a[0,2]` (union). Results list full paths and values; copy them in one click.
- **Key/value search** — case-insensitive search across keys and primitive
  values, showing the full path of every match.
- **Diff two documents** — paste a second payload and see added, removed and
  changed paths with old → new values, plus a summary count. A "changed copy"
  button generates a demo diff instantly.
- **TypeScript generation** — nested objects become named interfaces, arrays of
  objects merge their keys (keys missing from some items become optional `?`),
  mixed types become unions, non-object roots become type aliases. Copy or
  download as `.ts`.
- **Statistics** — max depth, key/node counts, per-type counts, longest array,
  total array items, minified size, and the largest arrays by path.
- **Snippets & history** — save named snippets in `localStorage`, load/delete
  them, export all snippets to a JSON file and import them back. Recent valid
  documents are kept in a short history automatically.

## How to run

No build step and no dependencies. Either open the live demo above, or:

```bash
git clone https://github.com/alrafinayan/api-workbench-devtools.git
cd api-workbench-devtools
# then just open index.html in your browser — it works offline
```

Serving it locally also works, e.g. `python3 -m http.server 8000` and visit
`http://localhost:8000`.

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure: input panel + tabbed tools |
| `styles.css` | Responsive styling, monospace code panes, tree colours |
| `logic.js` | Pure, dependency-free logic (UMD: browser + Node) |
| `app.js` | Browser UI wiring, samples, snippets/history storage |
| `tests/logic.test.js` | `node:test` suite for the pure logic |

`logic.js` exposes `parseJson`, `formatJson`, `minifyJson`, `sortKeysDeep`,
`queryPath`, `searchPaths`, `diffJson`, `generateTypeScript` and `jsonStats`,
so the core can be reused or tested outside the browser.

## Tests

```bash
node --test
```

The suite covers parsing (including error position), key sorting, JSONPath
(dotted, indexed, wildcard, quoted, recursive, malformed), search, diffing,
TypeScript generation (nested, optional, unions) and statistics.

## License

MIT — see [LICENSE](LICENSE). Built by Al Rafi Nayan.
