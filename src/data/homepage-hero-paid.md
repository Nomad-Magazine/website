# Homepage hero paid logo slots

Yearly homepage logo-cloud placements for the Nomad Directory collage on `/`.

## Add a paid slot

Edit `homepage-hero-paid.json` and append to `slots`:

```json
{
  "listingId": "6ae7bd2f2eab55f68fe41aa8",
  "start": "2027-04-01",
  "end": "2028-03-31"
}
```

- `listingId` — directory listing id (SmartSuite / managed id), same as `#listing-<id>`
- `start` / `end` — inclusive `YYYY-MM-DD` (UTC date)
- Active slots are always included in every visit’s hero mix (placed first)
- After `end`, the listing drops out automatically (checked on each request and in the browser) — no manual deploy required to expire
- The listing must be published and have a logo to appear

Leave `"slots": []` when none are sold.
