# Fonts

The two web fonts of the app, self-hosted so that no page loads anything from
another origin. Both are licensed under the SIL Open Font License 1.1
(<https://openfontlicense.org>, <https://scripts.sil.org/OFL>). Each file
carries its copyright notice and the licence URL in its own metadata:

- Copyright 2020 The Space Grotesk Project Authors (<https://github.com/floriankarsten/space-grotesk>)
- Copyright 2020 The JetBrains Mono Project Authors (<https://github.com/JetBrains/JetBrainsMono>)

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
