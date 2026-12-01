import { describe, expect, it } from 'vitest';
import { newBoard } from '../../src/xiangqi/setup.js';
import { allLegalMoves, applyMove, attacked, checkMove, gameStatus, inCheck, legalTargets } from '../../src/xiangqi/rules.js';
import { DrawTracker, type DrawResult } from '../../src/xiangqi/draws.js';
import { moveText } from '../../src/xiangqi/notation.js';
import { fromName, startPosType, toName, type Board, type PieceType } from '../../src/xiangqi/types.js';
import { B, n } from './xiangqi-helpers.js';

const targets = (b: Board, from: string) => legalTargets(b, n(from)).map(toName).sort();

describe('开局布子与打乱（AC3、FR-022、A-03）', () => {
  it('将帅原位明摆，其余 30 子在开局位置上盖住，按方打乱', () => {
    const b = newBoard();
    expect(b[n('e0')]).toMatchObject({ side: 'red', type: 'king', hidden: false });
    expect(b[n('e9')]).toMatchObject({ side: 'black', type: 'king', hidden: false });
    let hidden = 0;
    for (const side of ['red', 'black'] as const) {
      const counts: Record<string, number> = {};
      b.forEach((p, i) => {
        if (!p || p.side !== side || p.type === 'king') return;
        expect(p.hidden).toBe(true);
        expect(p.posType).toBe(startPosType(side, i));
        counts[p.type] = (counts[p.type] ?? 0) + 1;
        hidden++;
      });
      expect(counts).toEqual({ chariot: 2, horse: 2, elephant: 2, advisor: 2, cannon: 2, pawn: 5 });
    }
    expect(hidden).toBe(30);
    expect(b.filter(Boolean)).toHaveLength(32);
  });
  it('连开 200 局，暗子排列不全相同', () => {
    const seen = new Set<string>();
    for (let k = 0; k < 200; k++) seen.add(newBoard().map((p) => (p ? p.side[0] + p.type : '-')).join(','));
    expect(seen.size).toBeGreaterThan(150);
  });
});

describe('暗子按位置走法（AC4、FR-024）', () => {
  it('马位暗子只能按马走，蹩腿时不能走', () => {
    const b = newBoard();
    expect(targets(b, 'b0')).toEqual(['a2', 'c2']);
    const r = checkMove(b, 'red', n('b0'), n('b1'));
    expect(r).toMatchObject({ ok: false, reason: 'HIDDEN_PATTERN', message: '这枚暗子在马位上，只能按马的走法走' });
    const blocked = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'b0', side: 'red', type: 'chariot', hidden: true }, { sq: 'b1', side: 'red', type: 'pawn' }]);
    expect(targets(blocked, 'b0')).toEqual(['d1']);
  });
  it('象位暗子走田字且塞象眼时不能走；士位暗子只在九宫内斜一步', () => {
    const b = newBoard();
    expect(targets(b, 'c0')).toEqual(['a2', 'e2']);
    expect(targets(b, 'd0')).toEqual(['e1']);
    const eye = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'c0', side: 'red', type: 'pawn', hidden: true }, { sq: 'd1', side: 'black', type: 'pawn' }]);
    expect(targets(eye, 'c0')).toEqual(['a2']);
  });
  it('炮位暗子直走，隔一子吃；车位暗子直走不越子；兵位暗子只能向前一步', () => {
    const b = newBoard();
    expect(targets(b, 'b2')).toEqual(['a2', 'b1', 'b3', 'b4', 'b5', 'b6', 'b9', 'c2', 'd2', 'e2', 'f2', 'g2']);
    expect(targets(b, 'a0')).toEqual(['a1', 'a2']);
    expect(targets(b, 'c3')).toEqual(['c4']);
    expect(targets(b, 'c6')).toEqual(['c5']);
    expect(checkMove(b, 'red', n('c3'), n('b3'))).toMatchObject({ ok: false, reason: 'HIDDEN_PATTERN', message: '这枚暗子在兵位上，只能按兵的走法走' });
  });
  it('走完翻开为真实种类，其他暗子仍盖着；暗子第一步可以吃子，被吃的暗子随之翻开', () => {
    const b = newBoard();
    const r = applyMove(b, n('b2'), n('b9'));
    expect(r.board[n('b9')]).toMatchObject({ side: 'red', hidden: false });
    expect(r.revealed).toBe(b[n('b2')]!.type);
    expect(r.captured).toMatchObject({ side: 'black', type: b[n('b9')]!.type, hidden: false });
    expect(r.board.filter((p) => p && p.hidden)).toHaveLength(28);
  });
});

describe('明子按真实种类（AC5、FR-026）', () => {
  it('车位上翻开为马的棋子按马走，按车走被拒', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' }, { sq: 'a4', side: 'red', type: 'horse' }]);
    expect(targets(b, 'a4')).toEqual(['b2', 'b6', 'c3', 'c5']);
    expect(checkMove(b, 'red', n('a4'), n('a8'))).toMatchObject({ ok: false, reason: 'PIECE_PATTERN' });
  });
  it('蹩马腿、炮隔子吃、兵没过河只能向前的提示', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'b4', side: 'red', type: 'horse' }, { sq: 'b5', side: 'red', type: 'pawn' },
      { sq: 'h2', side: 'red', type: 'cannon' }, { sq: 'h7', side: 'black', type: 'chariot' },
      { sq: 'g3', side: 'red', type: 'pawn' }]);
    expect(checkMove(b, 'red', n('b4'), n('c6'))).toMatchObject({ ok: false, message: '马不能这样走（蹩马腿）' });
    expect(checkMove(b, 'red', n('h2'), n('h7'))).toMatchObject({ ok: false, message: '炮吃子必须隔一个棋子' });
    expect(checkMove(b, 'red', n('g3'), n('f3'))).toMatchObject({ ok: false, message: '兵没过河只能向前走' });
    expect(checkMove(b, 'red', n('b5'), n('b6'))).toMatchObject({ ok: true });
  });
  it('过河兵可以横走，不能后退；不能吃自己的棋子', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'c5', side: 'red', type: 'pawn' }, { sq: 'd5', side: 'red', type: 'chariot' }]);
    expect(targets(b, 'c5')).toEqual(['b5', 'c6']);
    expect(checkMove(b, 'red', n('c5'), n('d5'))).toMatchObject({ ok: false, reason: 'OWN_PIECE' });
  });
});

describe('士象不受九宫与河界限制（AC6、FR-027）', () => {
  const base = [{ sq: 'e0', side: 'red' as const, type: 'king' as PieceType }, { sq: 'f9', side: 'black' as const, type: 'king' as PieceType }];
  it('翻开的士斜走一步出九宫；象过河；对方阵地的士象继续走', () => {
    const b = B([...base, { sq: 'd2', side: 'red', type: 'advisor' }, { sq: 'c4', side: 'red', type: 'elephant' },
      { sq: 'g7', side: 'red', type: 'advisor' }, { sq: 'a7', side: 'red', type: 'elephant' }]);
    expect(checkMove(b, 'red', n('d2'), n('c3'))).toMatchObject({ ok: true });
    expect(checkMove(b, 'red', n('c4'), n('e6'))).toMatchObject({ ok: true });
    expect(checkMove(b, 'red', n('c4'), n('a6'))).toMatchObject({ ok: true });
    expect(targets(b, 'g7')).toEqual(['f6', 'f8', 'h6', 'h8']);
    expect(targets(b, 'a7')).toEqual(['c5', 'c9']);
  });
  it('象仍受塞象眼限制；将帅仍只在九宫', () => {
    const b = B([...base, { sq: 'c4', side: 'red', type: 'elephant' }, { sq: 'd5', side: 'black', type: 'pawn' }]);
    expect(checkMove(b, 'red', n('c4'), n('e6'))).toMatchObject({ ok: false, message: '象不能这样走（塞象眼）' });
    const k = B([{ sq: 'd2', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' }]);
    expect(targets(k, 'd2')).toEqual(['d1', 'e2']);
  });
});

describe('将军、照面、自杀走子与终局（FR-028、FR-030）', () => {
  it('走后自己被将的走子被拒；将帅不能照面', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'e9', side: 'black', type: 'king' },
      { sq: 'e3', side: 'red', type: 'chariot' }, { sq: 'e7', side: 'black', type: 'chariot' }]);
    expect(checkMove(b, 'red', n('e3'), n('d3'))).toMatchObject({ ok: false, reason: 'SELF_CHECK', message: '这样走后自己的将帅会被将，不能走' });
    const f = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'd9', side: 'black', type: 'king' }]);
    expect(checkMove(f, 'red', n('e0'), n('d0'))).toMatchObject({ ok: false, reason: 'SELF_CHECK' });
  });
  it('暗子按位置走法计算攻击范围（不泄露真实种类）', () => {
    // 黑方炮位 h7 上的暗子（真实是车）按炮计算：没有炮架时不攻击 h4，隔 h3 一子攻击 h2、h1
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'h7', side: 'black', type: 'chariot', hidden: true }, { sq: 'h3', side: 'red', type: 'pawn' }]);
    expect(attacked(b, n('h4'), 'black')).toBe(false);
    expect(attacked(b, n('h2'), 'black')).toBe(true);
    expect(attacked(b, n('h1'), 'black')).toBe(true);
  });
  it('将死与困毙', () => {
    // 红车 a9 + 红车 b8 将死黑将 e9
    const mate = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'a9', side: 'red', type: 'chariot' }, { sq: 'b8', side: 'red', type: 'chariot' }]);
    expect(inCheck(mate, 'black')).toBe(true);
    expect(gameStatus(mate, 'black')).toBe('checkmate');
    // 困毙：黑将 d9 不被将，但无路可走
    const stale = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'd9', side: 'black', type: 'king' },
      { sq: 'e5', side: 'red', type: 'chariot' }, { sq: 'c8', side: 'red', type: 'chariot' }]);
    expect(inCheck(stale, 'black')).toBe(false);
    expect(gameStatus(stale, 'black')).toBe('stalemate');
    expect(gameStatus(newBoard(), 'red')).toBeNull();
  });
  it('开局时红方有合法走法且全部来自本方棋子', () => {
    const b = newBoard();
    const ms = allLegalMoves(b, 'red');
    expect(ms.length).toBeGreaterThan(20);
    for (const m of ms) expect(b[m.from]!.side).toBe('red');
  });
});

describe('其他和棋与胜负（FR-032、A-04 口径）', () => {
  const kings = (): Board => B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
    { sq: 'a0', side: 'red', type: 'chariot' }, { sq: 'i9', side: 'black', type: 'chariot' }]);
  it('同一局面第 3 次出现且双方都未一直将军：判和', () => {
    let b = kings();
    const t = new DrawTracker();
    t.start(b, 'red');
    const seq = [['a0', 'a1'], ['i9', 'i8'], ['a1', 'a0'], ['i8', 'i9'], ['a0', 'a1'], ['i9', 'i8'], ['a1', 'a0'], ['i8', 'i9']];
    let res: DrawResult | null = null;
    seq.forEach(([f, to], k) => {
      const side = k % 2 === 0 ? 'red' : 'black';
      const r = applyMove(b, n(f), n(to));
      b = r.board;
      res = t.record(b, side === 'red' ? 'black' : 'red', side, false, false) ?? res;
    });
    expect(res).toEqual({ winner: null, reason: 'repetition' });
  });
  it('长将：只有一方每步都在将军，将军方负', () => {
    let b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'a8', side: 'red', type: 'chariot' }, { sq: 'i1', side: 'black', type: 'pawn' }, { sq: 'e5', side: 'red', type: 'pawn' }]);
    const t = new DrawTracker();
    t.start(b, 'red');
    // 红车在 f 列与 8 行间来回将军，黑将在 f9/f8 之间躲
    const seq = [['a8', 'f8'], ['f9', 'e9'], ['f8', 'e8'], ['e9', 'f9'], ['e8', 'f8'], ['f9', 'e9'], ['f8', 'e8'], ['e9', 'f9'], ['e8', 'f8']];
    let res: DrawResult | null = null;
    for (let k = 0; k < seq.length && !res; k++) {
      const side = k % 2 === 0 ? 'red' : 'black';
      const r = applyMove(b, n(seq[k][0]), n(seq[k][1]));
      b = r.board;
      const gaveCheck = inCheck(b, side === 'red' ? 'black' : 'red');
      res = t.record(b, side === 'red' ? 'black' : 'red', side, gaveCheck, r.captured !== null || r.revealed !== null);
    }
    expect(res).toEqual({ winner: 'black', reason: 'perpetual_check' });
  });
  it('连续 120 步没有吃子也没有翻开：判和；只剩将帅：判和', () => {
    const t = new DrawTracker();
    const b = kings();
    t.start(b, 'red');
    let res: DrawResult | null = null;
    const free = [...Array(90).keys()].filter((i) => i !== n('e0') && i !== n('f9'));
    for (let k = 0; k < 120 && !res; k++) {
      // 每一步都是不同的局面，避免触发重复局面判定
      const bb: Board = new Array(90).fill(null);
      bb[n('e0')] = b[n('e0')];
      bb[n('f9')] = b[n('f9')];
      bb[free[k % 60]] = { side: 'red', type: 'chariot', hidden: false, posType: 'chariot' };
      bb[free[60 + Math.floor(k / 60)]] = { side: 'black', type: 'chariot', hidden: false, posType: 'chariot' };
      res = t.record(bb, k % 2 ? 'red' : 'black', k % 2 ? 'black' : 'red', false, false);
    }
    expect(res).toEqual({ winner: null, reason: 'move_limit' });
    const bare = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'd9', side: 'black', type: 'king' }]);
    const t2 = new DrawTracker();
    t2.start(bare, 'red');
    expect(t2.record(bare, 'black', 'red', false, true)).toEqual({ winner: null, reason: 'bare_kings' });
  });
});

describe('着法记录（计划 §5.1）', () => {
  it('暗子走子写位置种类与翻开种类；吃子写被吃种类', () => {
    const b = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' },
      { sq: 'h0', side: 'red', type: 'chariot', hidden: true }, { sq: 'b2', side: 'red', type: 'cannon', hidden: true }]);
    expect(moveText(b, n('h0'), n('g2'), 'chariot', null)).toBe('红：马二进三（暗子·马位，翻开为【车】）');
    expect(moveText(b, n('b2'), n('e2'), 'cannon', null)).toBe('红：炮八平五（暗子·炮位，翻开为【炮】）');
    const c = B([{ sq: 'e0', side: 'red', type: 'king' }, { sq: 'f9', side: 'black', type: 'king' }, { sq: 'h7', side: 'black', type: 'chariot' }]);
    expect(moveText(c, n('h7'), n('h2'), null, 'horse')).toBe('黑：车8进5，吃【马】');
  });
  it('名称转换', () => {
    expect(fromName('e0')).toBe(4);
    expect(toName(89)).toBe('i9');
    expect(fromName('j1')).toBeNull();
  });
});
