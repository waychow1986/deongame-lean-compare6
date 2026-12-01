-- 德扑每手结算记录（编码计划 §3.1、R1）：主键 (hand_id, user_id) 保证同一手的盈亏对每名真人只计入一次。
CREATE TABLE poker_hand_settlements (
  hand_id       UUID        NOT NULL,
  user_id       BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id       TEXT        NOT NULL,
  hand_no       INTEGER     NOT NULL,
  delta         BIGINT      NOT NULL,
  chips_before  BIGINT      NOT NULL,
  chips_after   BIGINT      NOT NULL,
  settled_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (hand_id, user_id)
);
