# Homepage hero paid logo slots

Yearly homepage logo-cloud placements for the Nomad Directory collage on `/`.

## Add a paid slot

Edit `homepage-hero-paid.json` and append to `slots`:

```json
{
  "listingId": "6ae7bd2f2eab55f68fe41aa8",
  "start": "2027-04-01",
  "end": "2028-03-31",
  "label": "Optional Short Name"
}
```

- `listingId` — directory listing id (SmartSuite / managed id), same as `#listing-<id>`
- `start` / `end` — inclusive `YYYY-MM-DD` (UTC date)
- `label` — optional short display name on the chip. Use when the listing title is longer than the collage can hold without changing the original layout
- Active slots are placed into **visible** sticker slots that fit the display title (desktop hides sticker-3; small mobile hides sticker-9/10). They are **not** packed into a fixed “first N” array prefix
- If a paid display title fits no visible slot, it still takes the **widest** visible slot (originally “Remote First Jobs”, max **19** characters including a +2 margin). Prefer a shorter `label` instead of relying on that fallback
- After `end`, the listing drops out automatically (checked on each request and in the browser) — no manual deploy required to expire
- The listing must be published and have a logo to appear

Leave `"slots": []` when none are sold.

## Display-title length limit

Organic chips are capped per slot to the original title length + 2 characters so the collage stays pixel-identical to the designed layout. Paid chips should stay within the same footprint via `label` when needed. Hard ceiling for the widest slot: **19 characters**.
