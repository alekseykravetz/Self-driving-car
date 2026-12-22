# Fonts

The two web fonts of the app, self-hosted so that no page loads anything from
another origin. Both are licensed under the SIL Open Font License 1.1. The
licence lets anyone use, bundle and redistribute the fonts as long as every
copy comes with the copyright notice and the licence text, so both travel with
the files:

| Family         | Copyright and licence text | Upstream                                          |
| -------------- | -------------------------- | ------------------------------------------------- |
| Space Grotesk  | `OFL-space-grotesk.txt`    | <https://github.com/floriankarsten/space-grotesk> |
| JetBrains Mono | `OFL-jetbrains-mono.txt`   | <https://github.com/JetBrains/JetBrainsMono>      |

Keep each `OFL-*.txt` next to its font files: `scripts/publish-site.sh` copies
the whole `assets/` folder, so the published site carries them too. A font
added here needs its own licence file beside it.

| File                             | Family         | Weights            | Subset    |
| -------------------------------- | -------------- | ------------------ | --------- |
| `space-grotesk-latin.woff2`      | Space Grotesk  | 300–700 (variable) | latin     |
| `space-grotesk-latin-ext.woff2`  | Space Grotesk  | 300–700 (variable) | latin-ext |
| `jetbrains-mono-latin.woff2`     | JetBrains Mono | 100–800 (variable) | latin     |
| `jetbrains-mono-latin-ext.woff2` | JetBrains Mono | 100–800 (variable) | latin-ext |

They are the files Google Fonts serves for
`family=Space+Grotesk:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;700`
(Space Grotesk v22, JetBrains Mono v24), downloaded on 2026-12-21 and renamed. The `@font-face`
rules and their `unicode-range` values are at the top of `styles/tokens.css`.

To update a font or add a subset: request that stylesheet from
`fonts.googleapis.com/css2` with a current browser user agent, download the
`woff2` of the subset, and copy its `unicode-range` into the rule.
`npm run check:repo` fails when a rule points at a missing file or a file here
is not used by any rule.
