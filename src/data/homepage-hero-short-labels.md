# Homepage hero short labels (organic)

Curated chip labels for directory listings whose full title is wider than the widest hero seat.

## Add a label

Edit `homepage-hero-short-labels.json` → `labels`:

```json
{
  "6857167d82358a0f5e038c3f": "Short Name"
}
```

- Key — directory listing id (`#listing-<id>`)
- Value — display text that must fit the widest original chip (“Remote First Jobs”) and be a **real, recognisable** name for that listing
- Do **not** invent abbreviations (no “DNA Slovenia” unless that is the organisation’s real short name)
- Prefer excluding the listing over a misleading stub

Organic auto-shortening still runs for unlisted ids (separator head, then leading words) under the same safety rules. Multi-location brands without a distinctive curated label keep only one seat in the pool.
