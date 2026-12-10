## src/components rules (StreamPlus)

- The logo is drawn only by `BrandLogo` / `BrandMark` (`src/components/streamplus/brand.tsx`, geometry from the visual identity PDF); under 140 px wide use the mark, the pay off only from 320 px; tab and app icons in `public/` are generated from the same geometry. Why: one drawing, brand usage rules.
- The living logo state is `brandState` (`src/lib/brand.ts`), fed by `LiveBrandWatcher` in the shell, which also swaps the tab icon among the static `public/favicon-*.svg`; the state is always also written as text. Why: status is never colour alone, and tab icons cannot read the tokens.
