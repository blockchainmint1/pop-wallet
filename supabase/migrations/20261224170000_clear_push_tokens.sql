-- The wallet is web-only and no longer sends push notifications. The device
-- tokens stored by earlier app versions were never tied to an account, so
-- deleting an account could not remove them. They are deleted here, once.
-- The table itself is kept.
DELETE FROM public.push_devices;
