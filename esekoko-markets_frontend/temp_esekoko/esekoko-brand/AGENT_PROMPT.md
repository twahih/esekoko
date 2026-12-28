Apply the Esekoko brand in `esekoko-brand/` to this app. Read `BRAND.md` and look at `reference.png` first.
This adds to the current phase plan; it does not replace it. Finish and commit the phase in
progress first, and record this work in docs/PLAN.md.

1. Rename everything users see from Isoko to Esekoko (pages, titles, emails or SMS, payment
   messages, API docs, legal drafts). Read the name from one config file based on `brand.json`.
   Do not rename the database, environment variables or Python packages.
2. Add the logos, icons, favicon, web manifest (maskable icon included) and `tokens.css`. Build the
   home page, event page and bet sheet to match `reference.png`. Its figures are illustrative:
   use real data from the API, never hard-coded prices.
3. Three languages: rw (default), en, fr. Move every visible string, including server error
   messages (return error codes and translate in the client), into the locale files. Add missing
   keys to all three, and add a test that fails when the files' keys differ.
4. Database content too: market and event titles, rules and clarifications need one field per
   language, with a migration that keeps existing data. The admin form has a tab per language and
   will not publish a market until all three are filled. Seed titles are in
   `locales/market-titles.json`. Draft the rules translations and mark them for review.
5. One version of the rules is authoritative for settlement: English. Say so on the market page.
6. Make the Kinyarwanda and French review easy: export all strings to one CSV with a
   "reviewed" column, and provide an import command.
7. Check every main screen in all three languages at 360 px and desktop, light and dark, and
   show me screenshots. French and Kinyarwanda are longer than English; nothing may be cut off.
