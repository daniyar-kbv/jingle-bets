create schema jingle;
revoke all on schema jingle from public, anon, authenticated;

create table jingle.tournaments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('test', 'live')),
  phase text not null default 'lobby' check (phase in ('lobby', 'running', 'awards', 'finished')),
  current_game_id uuid,
  current_duel_id uuid,
  control_version integer not null default 0 check (control_version >= 0),
  last_result jsonb,
  undo_open boolean not null default false,
  resume_after_correction jsonb,
  finish_state jsonb,
  tv_rules_until timestamptz,
  stage_at timestamptz not null default now(),
  host_invite_hash text,
  tv_invite_hash text not null,
  receipts jsonb not null default '{}'::jsonb,
  check (current_duel_id is null or current_game_id is not null)
);

create table jingle.players (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tournament_id uuid not null references jingle.tournaments,
  auth_user_id uuid not null references auth.users,
  nickname text not null check (nickname ~ '[^[:space:]]'),
  avatar_key text not null check (avatar_key in (
    'penguin', 'fox', 'lion', 'cat', 'deer', 'owl', 'raccoon', 'hare', 'bear', 'panda',
    'wolf', 'squirrel', 'walrus', 'flamingo', 'bulldog', 'mouse', 'tiger', 'giraffe', 'crocodile', 'monkey'
  )),
  role text not null default 'player' check (role in ('player', 'organizer')),
  status text not null check (status in ('pending', 'active', 'withdrawn')),
  balance integer not null default 0 check (balance >= 0),
  profile_version integer not null default 0 check (profile_version >= 0),
  unique (tournament_id, id),
  unique (tournament_id, auth_user_id),
  unique (tournament_id, avatar_key)
);

create unique index players_unique_name on jingle.players (tournament_id, lower(btrim(nickname)));
create unique index players_single_organizer on jingle.players (tournament_id) where role = 'organizer';

create table jingle.games (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tournament_id uuid not null references jingle.tournaments,
  ordinal smallint not null check (ordinal between 1 and 9),
  code text not null check (code = (array[
    'rum_pong', 'internal_timer', 'card_roulette', 'minesweeper', 'air_hockey',
    'blackjack', 'bounce_pong', 'memory', 'holdem'
  ])[ordinal]),
  status text not null default 'pending' check (status in ('pending', 'intro', 'playing', 'review', 'completed', 'skipped')),
  roster uuid[] not null default '{}',
  state jsonb,
  undo_stack jsonb not null default '[]'::jsonb,
  draft jsonb,
  result jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  unique (tournament_id, id),
  unique (tournament_id, id, code),
  unique (tournament_id, ordinal),
  unique (tournament_id, code)
);

create table jingle.duels (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tournament_id uuid not null references jingle.tournaments,
  game_id uuid not null,
  code text not null check (code in ('internal_timer', 'air_hockey', 'memory')),
  queue_position integer not null check (queue_position > 0),
  assigned_ids uuid[] not null check (cardinality(assigned_ids) in (2, 3)),
  available_ids uuid[] not null default '{}' check (available_ids <@ assigned_ids),
  status text not null default 'queued' check (status in ('queued', 'betting_open', 'locked', 'playing', 'review', 'settled')),
  window_no integer not null default 0 check (window_no >= 0),
  attempt_no integer not null default 0 check (attempt_no >= 0),
  started_at timestamptz,
  before_betting jsonb not null default '{}'::jsonb,
  state jsonb,
  undo_stack jsonb not null default '[]'::jsonb,
  draft jsonb,
  result jsonb,
  unique (tournament_id, id),
  unique (tournament_id, game_id, id),
  unique (game_id, queue_position),
  foreign key (tournament_id, game_id, code) references jingle.games (tournament_id, id, code)
);

create unique index duels_single_active on jingle.duels (tournament_id)
  where status in ('betting_open', 'locked', 'playing', 'review');

alter table jingle.tournaments
  add foreign key (id, current_game_id) references jingle.games (tournament_id, id),
  add foreign key (id, current_game_id, current_duel_id) references jingle.duels (tournament_id, game_id, id);

create table jingle.bets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tournament_id uuid not null references jingle.tournaments,
  duel_id uuid not null,
  window_no integer not null check (window_no > 0),
  bettor_id uuid not null,
  pick_id uuid not null,
  stake integer not null check (stake in (10, 20, 30, 40)),
  status text not null check (status in ('open', 'cancelled', 'locked', 'refunded', 'won', 'lost')),
  version integer not null check (version > 0),
  return_amount integer,
  check (case status
    when 'open' then return_amount is null
    when 'locked' then return_amount is null
    when 'lost' then return_amount is not distinct from 0
    when 'won' then return_amount is not null and return_amount > stake
    else return_amount is not distinct from stake
  end),
  unique (tournament_id, id),
  unique (duel_id, window_no, bettor_id),
  foreign key (tournament_id, duel_id) references jingle.duels (tournament_id, id),
  foreign key (tournament_id, bettor_id) references jingle.players (tournament_id, id),
  foreign key (tournament_id, pick_id) references jingle.players (tournament_id, id)
);

create table jingle.submissions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tournament_id uuid not null references jingle.tournaments,
  game_id uuid not null,
  player_id uuid not null,
  kind text not null check (kind in ('timer', 'count')),
  duel_id uuid,
  attempt_no integer,
  value integer check (value >= 0),
  version integer not null default 0 check (version >= 0),
  checked boolean not null default false,
  early boolean not null default false,
  corrected boolean not null default false,
  check (case when kind = 'timer' then
    duel_id is not null and attempt_no is not null and attempt_no > 0
      and value is not null and not checked and not early and not corrected
    else duel_id is null and attempt_no is null end),
  foreign key (tournament_id, game_id) references jingle.games (tournament_id, id),
  foreign key (tournament_id, game_id, duel_id) references jingle.duels (tournament_id, game_id, id),
  foreign key (tournament_id, player_id) references jingle.players (tournament_id, id)
);

create unique index submissions_timer on jingle.submissions (duel_id, attempt_no, player_id)
  where kind = 'timer';
create unique index submissions_count on jingle.submissions (game_id, player_id) where kind = 'count';

create table jingle.transactions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  tournament_id uuid not null references jingle.tournaments,
  seq integer generated always as identity unique,
  player_id uuid not null,
  game_id uuid,
  duel_id uuid,
  bet_id uuid,
  operation_id uuid not null,
  result_id uuid,
  reason text not null check (reason in (
    'entry', 'stake', 'stake_edit', 'refund', 'return', 'team_award',
    'duel_award', 'casino_credit', 'casino_close', 'reversal'
  )),
  delta integer not null check (delta <> 0),
  balance_after integer not null check (balance_after >= 0),
  reverses_id uuid,
  unique (tournament_id, id),
  unique (reverses_id),
  foreign key (tournament_id, player_id) references jingle.players (tournament_id, id),
  foreign key (tournament_id, game_id) references jingle.games (tournament_id, id),
  foreign key (tournament_id, duel_id) references jingle.duels (tournament_id, id),
  foreign key (tournament_id, bet_id) references jingle.bets (tournament_id, id),
  foreign key (tournament_id, reverses_id) references jingle.transactions (tournament_id, id)
);

create index transactions_history on jingle.transactions (tournament_id, player_id, seq);
create index transactions_result on jingle.transactions (tournament_id, result_id);
create unique index transactions_single_entry on jingle.transactions (tournament_id, player_id) where reason = 'entry';

revoke all on all tables in schema jingle from public, anon, authenticated;
revoke all on all sequences in schema jingle from public, anon, authenticated;
alter default privileges in schema jingle revoke execute on functions from public;
