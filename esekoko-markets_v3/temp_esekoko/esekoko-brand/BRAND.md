# Esekoko brand guide

`reference.png` is the approved design. Where this text and the picture differ, follow this text.

## Idea
*Ese koko?* asks "is it really so?". Esekoko is a market, not a betting shop: calm, dense, precise.

## Name
Write **Esekoko** in sentences; the logo is lowercase **esekoko**, with no question mark.
Pronounced e-se-ko-ko.

## Logo
The mark is a circle split into left and right by a question mark: two sides, Yes and No, and the
question between them. The logo has no line chart and no separate "?" after the name.
- `lockup-light.svg` / `lockup-dark.svg`: normal use. `mono-*`: single-colour printing.
- `mark-*`: tight spaces. `icon*.svg`, `favicon.svg`: app and browser icons.
- Clear space: a quarter of the mark's width. Minimum: lockup 96 px wide, mark 16 px.
- Never redraw, rotate, stretch, recolour or add effects.

## Colour
| Name | Hex | Use |
|---|---|---|
| Ink | #08140F | Text, dark background |
| Green | #00875F | Brand, primary action |
| Mint | #2EE6A6 | Brand and primary action on dark |
| Yes | #1763D6 | Yes only |
| No | #C22F6B | No only |

Use `tokens.css`. Green never means Yes. Yes and No always show the word, not colour alone.

## Type
Schibsted Grotesk only (`@fontsource/schibsted-grotesk`; 500, 700, 800).
Titles and percentages 800 with -0.02em tracking. Use `tabular-nums` only in table columns:
applied everywhere, it opens gaps around commas and decimal points.

## Layout
- Desktop: top bar (logo, Markets, Portfolio, wide search, language, account), category tabs,
  featured event (outcomes left, chart right), card grid, 340 px "Trending now" rail.
- Event page: content left, sticky bet ticket right.
- Phone: card list; the bet ticket is a bottom sheet with a large amount, amount chips
  (500, 1,000, 5,000, 10,000), contracts, payout and one confirm button.
- Cards: white, 1 px border, 12 px radius, no shadow. Only the sheet has a shadow.
- Charts: step lines, 2 px, a dot on the latest price, faint gridlines.

## Voice
Short, curious, plain. State the chance as a percentage. Say what can be lost as clearly as what
can be won. Never "win big" or "sure bet". No confetti, jackpots, countdown pressure or streaks.

## Languages
- Kinyarwanda (default), English, French. Switcher in the header; remember the choice.
- Yes/No follow the language: Yego/Oya, Yes/No, Oui/Non.
- Money: `RWF 1,000` in English and Kinyarwanda, `1 000 RWF` in French.
- Dates: Africa/Kigali. Use `locales/months.rw.json` for Kinyarwanda rather than relying on the browser.
- Keep placeholders such as `{amount}` and `{date}` intact.
- Kinyarwanda and French strings are **drafts**: a fluent speaker must review them before launch.
