import { describe, expect, it } from 'vitest';
import { chooseMove } from '../../src/xiangqi/ai.js';
import { DrawTracker } from '../../src/xiangqi/draws.js';
import { allLegalMoves, applyMove, gameStatus, inCheck } from '../../src/xiangqi/rules.js';
import { newBoard } from '../../src/xiangqi/setup.js';
import { other, toName, type Board, type PieceType, type Side } from '../../src/xiangqi/types.js';
import { B, n } from './xiangqi-helpers.js';

function seeded(seed: number) {
  let s = seed >>> 0;
  return (max: number) => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s % max;
  };
}

const noCap = { red: [] as PieceType[], black: [] as PieceType[] };

describe('电脑对手（AC8、FR-021、计划 §5.2）', () => {
  it('一步杀时必然走杀着', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'a0', side: 'red', type: 'chariot' }, { sq: 'b8', side: 'red', type: 'chariot' }, { sq: 'i3', side: 'black', type: 'pawn' }]);
    const m = chooseMove(b, 'red', noCap)!;
    expect(toName(m.from) + toName(m.to)).toBe('a0a9');
    // 电脑执黑同样能找到杀着
    const b2 = B([{ sq: 'd0', side: 'red', type: 'king' }, { sq: 'e9', side: 'black', type: 'king' },
      { sq: 'i9', side: 'black', type: 'chariot' }, { sq: 'h1', side: 'black', type: 'chariot' }, { sq: 'a6', side: 'red', type: 'pawn' }]);
    const m2 = chooseMove(b2, 'black', noCap)!;
    expect(toName(m2.from) + toName(m2.to)).toBe('i9i0');
  });

  it('只使用公开信息：暗子真实种类不同不影响选择', () => {
    const a = newBoard(seeded(1));
    const b: Board = a.map((p) => (p ? { ...p } : null));
    // 把黑方暗子的真实种类整体轮换（公开信息不变）
    const hiddenSqs = b.map((p, i) => (p && p.hidden && p.side === 'black' ? i : -1)).filter((i) => i >= 0);
    const types = hiddenSqs.map((i) => b[i]!.type);
    hiddenSqs.forEach((i, k) => (b[i]!.type = types[(k + 1) % types.length]));
    const m1 = chooseMove(a, 'black', noCap, { rand: seeded(7) });
    const m2 = chooseMove(b, 'black', noCap, { rand: seeded(7) });
    expect(m1).toEqual(m2);
  });

  it('单步计算在节点上限内很快返回，且只走合法着', () => {
    const rand = seeded(3);
    let b = newBoard(rand);
    let side: Side = 'red';
    for (let k = 0; k < 30; k++) {
      const t = Date.now();
      const m = chooseMove(b, side, noCap, { rand });
      expect(Date.now() - t).toBeLessThan(1500);
      if (!m) break;
      const legal = allLegalMoves(b, side).map((x) => x.from * 100 + x.to);
      expect(legal).toContain(m.from * 100 + m.to);
      b = applyMove(b, m.from, m.to).board;
      side = other(side);
      if (gameStatus(b, side)) break;
    }
  });

  it('与随机走子的对手对弈 50 局，全部在规则内结束', () => {
    const rand = seeded(42);
    let ended = 0;
    let aiWins = 0;
    for (let g = 0; g < 50; g++) {
      let b = newBoard(rand);
      const tracker = new DrawTracker();
      let side: Side = 'red';
      tracker.start(b, side);
      const captured = { red: [] as PieceType[], black: [] as PieceType[] };
      const aiSide: Side = g % 2 === 0 ? 'black' : 'red';
      for (let ply = 0; ply < 400; ply++) {
        const status = gameStatus(b, side);
        if (status) {
          ended++;
          if (other(side) === aiSide) aiWins++;
          break;
        }
        let m;
        if (side === aiSide) m = chooseMove(b, side, captured, { rand, nodeLimit: 1500 })!;
        else {
          const ms = allLegalMoves(b, side);
          m = ms[rand(ms.length)];
        }
        const r = applyMove(b, m.from, m.to);
        if (r.captured) captured[r.captured.side].push(r.captured.type);
        b = r.board;
        const draw = tracker.record(b, other(side), side, inCheck(b, other(side)), !!(r.captured || r.revealed));
        side = other(side);
        if (draw) {
          ended++;
          if (draw.winner === aiSide) aiWins++;
          break;
        }
      }
    }
    expect(ended).toBe(50);
    expect(aiWins).toBeGreaterThan(40);
  });

  it('没有合法走法时返回 null', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'a9', side: 'red', type: 'chariot' }, { sq: 'b8', side: 'red', type: 'chariot' }]);
    expect(chooseMove(b, 'black', noCap)).toBeNull();
    void n;
  });
});
