# Dataset Directory

The original unmodified Twiggy Genie v1 dataset is preserved in [`../datasets/`](../datasets/):

- `restaurants.json` / `restaurants.csv` — 120 restaurants (`R001`–`R120`) across 6 cities
- `dishes.json` / `dishes.csv` — 3,000 dishes (`D0001`–`D3000`), 25 per restaurant
- `intents.json` — 40 evaluation intents
- `README.md` — original dataset documentation

The repeatable seed script in [`../packages/database/src/seed.ts`](../packages/database/src/seed.ts) reads directly from `../datasets/` (or `DATASET_DIR` if overridden).
