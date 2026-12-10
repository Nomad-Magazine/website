-- Add contact first name and last name to directory submissions
-- These are private fields shown only to admins during review

begin;

alter table public.directory_managed_listings
  add column contact_first_name text,
  add column contact_last_name text;

comment on column public.directory_managed_listings.contact_first_name is 'Private: submitter first name, never shown publicly';
comment on column public.directory_managed_listings.contact_last_name is 'Private: submitter last name, never shown publicly';

commit;
