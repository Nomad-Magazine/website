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
- `label` — **recommended** short display name on the chip when the listing title is wider than the original collage footprint (uppercase runs wider than the same character count). Prefer setting `label` rather than relying on auto-shorten
- Active slots are placed into **visible** sticker slots that fit the display title (desktop hides sticker-3). On the flex collage (≤1199px, including mobile 390) all ten stickers are visible. Paid chips are **not** packed into a fixed “first N” array prefix
- Paid chips render with `rel="sponsored"` and stay **pinned** while active: desktop rotation only swaps organic seats, and initial/mobile renders always include every active paid chip that fits a visible seat
- Paid titles are placed into a seat that fits the **full** display title when possible. Only then may they be shortened at **word boundaries** to a meaningful leading name (never mid-word, never a generic singleton like “Nomad”). If nothing valid fits, the paid entry is **skipped** for that render and a warning is logged **once** per listing recommending a short `label`
- After `end`, the listing drops out automatically (checked on each request and in the browser) — no manual deploy required to expire
- The listing must be published and have a logo to appear
- Dark logo tiles follow the **listing/brand title** (and listing id), never the paid `label` — e.g. Falmouth University stays dark even when labeled `Falmouth`

Leave `"slots": []` when none are sold.

## Display-title width limit

Organic chips are capped per slot by estimated rendered width of the original chip title (plus a small margin), not raw character count — so wide uppercase names cannot overflow the border. Paid chips should stay within the same footprint via `label` when needed. The widest original chip is “Remote First Jobs”.
