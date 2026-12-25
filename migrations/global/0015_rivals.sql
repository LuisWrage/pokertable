-- How it stands between two friends (decision luis 25.12.2026), additive. The numbers belong to the row of the one who
-- sees them: they begin with the friendship and go with it. `duel_last` is the id of the last booking, so one that is
-- sent twice counts once.
ALTER TABLE friends ADD COLUMN duel_hands INTEGER NOT NULL DEFAULT 0;
ALTER TABLE friends ADD COLUMN duel_won INTEGER NOT NULL DEFAULT 0;
ALTER TABLE friends ADD COLUMN duel_lost INTEGER NOT NULL DEFAULT 0;
-- The biggest pot one of the two won while the other was in it, in big blinds. `duel_pot_mine`: this account won it.
ALTER TABLE friends ADD COLUMN duel_pot_bb INTEGER NOT NULL DEFAULT 0;
ALTER TABLE friends ADD COLUMN duel_pot_mine INTEGER NOT NULL DEFAULT 0 CHECK(duel_pot_mine IN (0,1));
ALTER TABLE friends ADD COLUMN duel_last TEXT;
