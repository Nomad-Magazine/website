# Step 5 Verify Email - After Contact Names Added

The verify step now collects three fields:

1. **Your email** - Required, used for login
2. **First name** - Required, 1-100 characters
3. **Last name** - Required, 1-100 characters

## Layout

The first and last name fields are side-by-side on desktop, stacked on mobile.

```
┌─────────────────────────────────────────────┐
│ Verify your email                           │
│                                             │
│ Your email                                  │
│ ┌─────────────────────────────────────────┐│
│ │ you@company.com                         ││
│ └─────────────────────────────────────────┘│
│ This becomes your login to manage...       │
│                                             │
│ ┌──────────────────┐ ┌──────────────────┐ │
│ │ First name       │ │ Last name        │ │
│ │ ┌──────────────┐ │ │ ┌──────────────┐ │ │
│ │ │ Alex         │ │ │ │ Smith        │ │ │
│ │ └──────────────┘ │ │ └──────────────┘ │ │
│ └──────────────────┘ └──────────────────┘ │
│                                             │
│ [Back]                 [Send verification  │
│                              link]          │
└─────────────────────────────────────────────┘
```

## Validation

If fields are empty:
- Email: "Enter a valid email address."
- First name: "Enter your first name."
- Last name: "Enter your last name."

If names are too long (>100 chars):
- "Use 1–100 characters for your first name."
- "Use 1–100 characters for your last name."

## Code

See `src/pages/nomad-directory-add.astro` lines 216-228 for the HTML structure.

## Privacy

Contact names are:
- Stored in `directory_managed_listings.contact_first_name` and `.contact_last_name`
- Shown to admins as "Contact: FirstName LastName" in review queue
- **Never** shown publicly on directory pages
- **Never** included in public APIs
