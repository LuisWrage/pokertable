-- Answers to the hand of the day (decision luis 25.12.2026), additive. One per visitor and day: 'a:<account>' or
-- 'g:<random id of the browser>'. `day` counts from 1 January 1970 on the German calendar (shared/utils/germanTime.ts).
CREATE TABLE daily_answers (
  day INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  answer TEXT NOT NULL CHECK(answer IN ('fold', 'call', 'check', 'bet')),
  correct INTEGER NOT NULL CHECK(correct IN (0, 1)),
  at_ms INTEGER NOT NULL,
  PRIMARY KEY(day, visitor)
) STRICT, WITHOUT ROWID;
CREATE INDEX daily_answers_visitor ON daily_answers(visitor);
