-- Add an independent script label without changing Normal/Teensyville.
ALTER TABLE public.scripts ADD COLUMN IF NOT EXISTS is_chaotic boolean NOT NULL DEFAULT false;
UPDATE public.scripts SET is_chaotic = true WHERE lower(trim(name)) IN (
  'these are the glorious days', 'totally normal clocktower',
  'nobody fucking moves', 'me and my two best friends'
);
