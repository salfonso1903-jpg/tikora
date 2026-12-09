-- Persist the position of story text so it renders in the same place after publishing.
alter table public.stories
  add column if not exists text_position_x double precision not null default 50,
  add column if not exists text_position_y double precision not null default 50;

alter table public.stories
  drop constraint if exists stories_text_position_x_range,
  drop constraint if exists stories_text_position_y_range;

alter table public.stories
  add constraint stories_text_position_x_range
    check (text_position_x >= 0 and text_position_x <= 100),
  add constraint stories_text_position_y_range
    check (text_position_y >= 0 and text_position_y <= 100);
