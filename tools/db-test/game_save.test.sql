-- Lưu tiến trình game (docs/nghiep-vu/107): one row per player and game, size and shape are held by CHECK,
-- a write names the revision it saw, the row goes with the account, the browser roles cannot reach it, and a
-- save never becomes a record. The app's own statements run in tests/player/game-save-db.test.ts.
do $$
declare
  acc uuid := gen_random_uuid();
  me uuid := '98000000-0000-4000-8000-000000000001';
  guest uuid := '98000000-0000-4000-8000-000000000002';
  n int;
begin
  insert into "User"(id, email) values (acc, 'u98@example.test');
  insert into "Player"(id, status, "userId", "linkedAt") values (me, 'LINKED', acc, now());
  insert into "Player"(id, "secretHash") values (guest, repeat('a', 64));

  insert into "GameSave"("playerId", "gameSlug", "version", "data") values (me, 'g9k-2048', 1, '{"version":1,"score":999999999,"round":{"moves":"lr"}}');
  begin
    insert into "GameSave"("playerId", "gameSlug", "version") values (me, 'g9k-2048', 1);
    raise exception 'S1 a second row for one game';
  exception when unique_violation then null; end;

  update "GameSave" set "data" = '{"version":1}', "rev" = "rev" + 1 where "playerId" = me and "gameSlug" = 'g9k-2048' and "rev" = 1;
  get diagnostics n = row_count; if n <> 1 then raise exception 'S2 first write'; end if;
  update "GameSave" set "data" = '{"version":1}', "rev" = "rev" + 1 where "playerId" = me and "gameSlug" = 'g9k-2048' and "rev" = 1;
  get diagnostics n = row_count; if n <> 0 then raise exception 'S2 a stale device wrote'; end if;

  begin
    update "GameSave" set "data" = jsonb_build_object('version', 1, 'data', repeat('x', 66000)) where "playerId" = me;
    raise exception 'S3 too large';
  exception when check_violation then null; end;
  begin
    update "GameSave" set "data" = '[1]' where "playerId" = me;
    raise exception 'S3 not an object';
  exception when check_violation then null; end;
  begin
    update "GameSave" set "version" = 0 where "playerId" = me;
    raise exception 'S3 version';
  exception when check_violation then null; end;
  begin
    update "GameSave" set "previous" = '{}' where "playerId" = me;
    raise exception 'S3 a backup without its time';
  exception when check_violation then null; end;
  begin
    insert into "GameSave"("playerId", "gameSlug", "version") values (me, '../x', 1);
    raise exception 'S3 slug';
  exception when check_violation then null; end;

  -- A saved score is not a score.
  select count(*) into n from "PlayerGameStat" where "playerId" = me; if n <> 0 then raise exception 'S4 a record out of a save'; end if;
  select count(*) into n from "PlayEvent" where "playerId" = me; if n <> 0 then raise exception 'S4 an event out of a save'; end if;

  -- Signing in on another device keeps the account's row where it is.
  perform app_private.link_player(guest, acc);
  select count(*) into n from "GameSave" where "playerId" = me; if n <> 1 then raise exception 'S5 after a merge: %', n; end if;

  if not (select relrowsecurity from pg_class where oid = '"GameSave"'::regclass) then raise exception 'S6 RLS is off'; end if;
  if has_table_privilege('anon', '"GameSave"', 'SELECT') or has_table_privilege('authenticated', '"GameSave"', 'SELECT,INSERT,UPDATE,DELETE') then raise exception 'S6 the browser roles can reach it'; end if;

  delete from "User" where id = acc;
  select count(*) into n from "GameSave" where "playerId" = me; if n <> 0 then raise exception 'S7 left behind after the account'; end if;
end $$;
