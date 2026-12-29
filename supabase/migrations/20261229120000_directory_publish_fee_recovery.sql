-- One-time publish-fee recovery email marker (Bento transactional).
-- Idempotent: at most one recovery email per listing.
-- Stripe unpaid events only nudge publish_fee_last_unpaid_at; cron sends after ~1h.

begin;

alter table public.directory_managed_listings
  add column if not exists publish_fee_recovery_emailed_at timestamptz,
  add column if not exists publish_fee_last_unpaid_at timestamptz;

comment on column public.directory_managed_listings.publish_fee_recovery_emailed_at is
  'When the automatic unpaid publish-fee recovery email was sent via Bento. Null means not yet emailed.';

comment on column public.directory_managed_listings.publish_fee_last_unpaid_at is
  'Latest Stripe unpaid/expired/failed checkout nudge. Cron waits ~1h from max(created_at, this) before emailing.';

create index if not exists directory_managed_listings_publish_fee_recovery_pending
  on public.directory_managed_listings (created_at desc)
  where status = 'draft'
    and awaiting_publish_fee = true
    and publish_fee_recovery_emailed_at is null;

commit;
