// AC16、A-11：结算持续重试，退避 200、400、800 … 毫秒，最长 5 秒（计划 R2）。
import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../src/clock.js';
import { backoffMs, settleWithRetry } from '../../src/poker/settlement.js';
import { setLogger, createLogger } from '../../src/log.js';

const flush = () => new Promise((r) => setImmediate(r));

describe('settleWithRetry', () => {
  it('连续失败 3 次后成功：尝试 4 次，间隔依次为 200、400、800 毫秒；失败期间未完成', async () => {
    const lines: string[] = [];
    setLogger(createLogger((l) => lines.push(l)));
    const clock = new FakeClock();
    const t0 = clock.now();
    const at: number[] = [];
    let n = 0;
    let done = false;
    const p = settleWithRetry(
      async () => {
        at.push(clock.now() - t0);
        if (++n <= 3) throw new Error('db down');
        return 'ok';
      },
      clock,
      { roomId: '1234', handNo: 7 },
    ).then((v) => {
      done = true;
      return v;
    });
    await flush();
    for (const step of [200, 400, 800]) {
      expect(done).toBe(false);
      clock.advance(step - 1);
      await flush();
      expect(at.length).toBeLessThan(5);
      clock.advance(1);
      await flush();
    }
    expect(await p).toBe('ok');
    expect(at).toEqual([0, 200, 600, 1400]);
    const evs = lines.map((l) => JSON.parse(l)).filter((x) => String(x.event).startsWith('settlement_'));
    expect(evs.map((e) => [e.level, e.event])).toEqual([
      ['error', 'settlement_failed'],
      ['warn', 'settlement_retry'],
      ['warn', 'settlement_retry'],
      ['info', 'settlement_recovered'],
    ]);
    expect(evs[0]).toMatchObject({ roomId: '1234', handNo: 7, attempt: 1 });
  });

  it('不设次数上限；间隔封顶 5 秒', async () => {
    setLogger(createLogger(() => undefined));
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(backoffMs)).toEqual([200, 400, 800, 1600, 3200, 5000, 5000, 5000]);
    const clock = new FakeClock();
    let n = 0;
    const p = settleWithRetry(
      async () => {
        if (++n <= 30) throw new Error('db down');
        return n;
      },
      clock,
      { roomId: 'x', handNo: 1 },
    );
    for (let i = 0; i < 40; i++) {
      await flush();
      clock.advance(5000);
    }
    expect(await p).toBe(31);
  });

  it('onAttempt 在每次尝试前回调尝试次数', async () => {
    setLogger(createLogger(() => undefined));
    const clock = new FakeClock();
    const seen: number[] = [];
    let n = 0;
    const p = settleWithRetry(
      async () => {
        if (++n < 3) throw new Error('x');
        return 1;
      },
      clock,
      { roomId: 'x', handNo: 1, onAttempt: (k) => seen.push(k) },
    );
    for (let i = 0; i < 5; i++) {
      await flush();
      clock.advance(1000);
    }
    await p;
    expect(seen).toEqual([1, 2, 3]);
  });
});
