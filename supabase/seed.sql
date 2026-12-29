-- Local development seed data (applied by `supabase db reset`).
--
-- The notes land in the queue as 'queued' with no recipient, exactly like a
-- note written through the UI.
--
-- The insert trigger (enforce_note_insert) forces author_id to auth.uid() and
-- raises 42501 when there is no JWT claim, so the claim has to be set before
-- inserting. It is cleared again afterwards. All four seeded notes therefore
-- share the same synthetic author: 00000000-0000-4000-8000-000000000001.
-- The author id has no foreign key to auth.users, so no account is needed.
-- The trigger also stamps created_at to now(), so the timestamps below are
-- informational only.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);

insert into public.notes (body, tag, created_at)
values
  ('You are doing better than you think. Keep going, stranger.',
   'Encouragement', now() - interval '3 hours'),
  ('Thank you for existing. The world is a little brighter because you are in it.',
   'Gratitude', now() - interval '2 hours'),
  ('I am proud of you for getting through today. That counts for something.',
   'Proud of you', now() - interval '1 hour'),
  ('Whatever you are carrying right now, you do not have to carry it perfectly.',
   'Calm', now() - interval '30 minutes');

select set_config('request.jwt.claim.sub', '', false);
