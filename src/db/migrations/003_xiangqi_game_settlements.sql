-- 联机象棋每局结算记录（编码计划 K1、K2）：主键 (game_id, user_id) 保证同一局对每名对局者只计入一次。
CREATE TABLE xiangqi_game_settlements (
  game_id       UUID        NOT NULL,
  user_id       BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id       TEXT        NOT NULL,
  game_no       INTEGER     NOT NULL,
  delta         INTEGER     NOT NULL,
  score_before  INTEGER     NOT NULL,
  score_after   INTEGER     NOT NULL CHECK (score_after >= 0),
  settled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, user_id)
);
-- 排行榜：取前 100 名与“积分比我高的人数”
CREATE INDEX users_xiangqi_score ON users (xiangqi_score DESC);
