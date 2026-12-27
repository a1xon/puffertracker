# Puffertracker

Counts who eats how many potato pancakes (Puffer) at a party.

- `/control` is for the phone or tablet at the stove. Tap a plate to count a puffer.
- `/` is for the TV. It shows a 3D table with one plate per guest and a stack of everything they ate,
  who gets the next puffer, and how the evening went.
  A new puffer lands at once. The plates change places only after ten seconds without a new one.

Every puffer comes with one large spoon of Apfelmus. Together they count as 237 kcal and 130 g:
220 kcal and 90 g for the puffer, 17 kcal and 40 g for the Apfelmus (unsweetened).

Any number of phones and screens can be open at once. They share one Supabase database and update live.
There is no login: anyone with the address can count, and anyone can reset.

The TV needs a browser from 2023 or newer. Without a graphics card it shows flat rows instead of the 3D table.

## Before the party

1. Free Supabase projects pause after about a week without use, and then nothing loads.
   Open the [Supabase dashboard](https://supabase.com/dashboard) a day early and resume the project if needed.
2. Open `/control`. If it still shows counts from last time, start a new round. This deletes the old counts and keeps the guests.

## Development

Needs Node 24.

```bash
npm install
cp .env.example .env   # keeps test data in your browser, away from the real contest
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Tests the rules, the seating and the saving of changes |
| `npm run typecheck` | Checks types |
| `npm run piles` | Works out again how the puffers fall and pile up, after a change to the physics |
| `npm run build` | Builds the static site into `dist` |

Netlify builds and serves the site using `netlify.toml`.

### Where things are

- `app/utils/contest.ts`: the rules, such as ranking and who is next
- `app/stores/event.ts`: the state, and how changes are saved and undone
- `app/stage/`: the 3D table. The food is built from code, so there are no model files
- `app/backend/`: storage, either Supabase or the browser
- `app/locales/de.json`: all texts, in German
- `supabase/schema.sql`: the database, for setting up a new project
