import { describe, expect, it } from 'vitest';
import {
  Card,
  DEFAULT_RULE_CONFIG,
  HandCategory,
  compareHands,
  createDeck,
  evaluateHand,
  resolveShowdownWinners,
} from '../src/index.js';

const c = (suit: Card['suit'], rank: Card['rank']): Card => ({ suit, rank });

describe('Card & Hand Evaluator', () => {
  it('creates a valid 52-card unique deck', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(52);
    const keys = new Set(deck.map((card) => `${card.suit}${card.rank}`));
    expect(keys.size).toBe(52);
  });

  it('orders all 6 hand categories strictly from Leopard down to High Card', () => {
    const leopard = [c('S', 2), c('H', 2), c('C', 2)];
    const straightFlush = [c('H', 14), c('H', 13), c('H', 12)];
    const flush = [c('D', 14), c('D', 10), c('D', 4)];
    const straight = [c('S', 7), c('H', 6), c('C', 5)];
    const pair = [c('S', 14), c('H', 14), c('D', 3)];
    const highCard = [c('S', 14), c('H', 12), c('D', 9)];

    expect(evaluateHand(leopard).category).toBe(HandCategory.LEOPARD);
    expect(evaluateHand(straightFlush).category).toBe(HandCategory.STRAIGHT_FLUSH);
    expect(evaluateHand(flush).category).toBe(HandCategory.FLUSH);
    expect(evaluateHand(straight).category).toBe(HandCategory.STRAIGHT);
    expect(evaluateHand(pair).category).toBe(HandCategory.PAIR);
    expect(evaluateHand(highCard).category).toBe(HandCategory.HIGH_CARD);

    expect(compareHands(leopard, straightFlush)).toBeGreaterThan(0);
    expect(compareHands(straightFlush, flush)).toBeGreaterThan(0);
    expect(compareHands(flush, straight)).toBeGreaterThan(0);
    expect(compareHands(straight, pair)).toBeGreaterThan(0);
    expect(compareHands(pair, highCard)).toBeGreaterThan(0);
  });

  it('supports A23 as lowest or second highest based on config', () => {
    const a23 = [c('S', 14), c('H', 2), c('D', 3)];
    const s234 = [c('S', 4), c('H', 3), c('C', 2)];
    const jqk = [c('S', 13), c('H', 12), c('C', 11)];
    const qka = [c('S', 14), c('H', 13), c('C', 12)];

    expect(
      compareHands(a23, s234, { ...DEFAULT_RULE_CONFIG, a23Mode: 'lowest' }),
    ).toBeLessThan(0);

    expect(
      compareHands(a23, jqk, { ...DEFAULT_RULE_CONFIG, a23Mode: 'second_highest' }),
    ).toBeGreaterThan(0);
    expect(
      compareHands(qka, a23, { ...DEFAULT_RULE_CONFIG, a23Mode: 'second_highest' }),
    ).toBeGreaterThan(0);
  });

  it('handles 235 vs Leopard rules (all_leopards, aaa_only, off)', () => {
    const hand235 = [c('S', 2), c('H', 3), c('D', 5)];
    const flush235 = [c('S', 2), c('S', 3), c('S', 5)];
    const leopard222 = [c('S', 2), c('H', 2), c('C', 2)];
    const leopardAAA = [c('S', 14), c('H', 14), c('C', 14)];
    const pair22K = [c('S', 2), c('D', 2), c('C', 13)];

    // Flush 235 is NOT special 235 (it's a flush, loses to leopard)
    expect(evaluateHand(flush235).isSpecial235).toBe(false);
    expect(compareHands(flush235, leopard222)).toBeLessThan(0);

    // Non-flush 235 beats all leopards under default config
    expect(compareHands(hand235, leopard222)).toBeGreaterThan(0);
    expect(compareHands(hand235, leopardAAA)).toBeGreaterThan(0);
    expect(compareHands(hand235, pair22K)).toBeLessThan(0);

    // aaa_only: beats AAA, loses to 222
    const aaaOnly = { ...DEFAULT_RULE_CONFIG, rule235Mode: 'aaa_only' as const };
    expect(compareHands(hand235, leopardAAA, aaaOnly)).toBeGreaterThan(0);
    expect(compareHands(hand235, leopard222, aaaOnly)).toBeLessThan(0);

    // off: loses to all leopards
    const offCfg = { ...DEFAULT_RULE_CONFIG, rule235Mode: 'off' as const };
    expect(compareHands(hand235, leopard222, offCfg)).toBeLessThan(0);
  });

  it('resolves multi-player showdown independently of seat order for [Leopard, Flush, 235]', () => {
    const leopard = [c('S', 9), c('H', 9), c('C', 9)];
    const flush = [c('H', 14), c('H', 10), c('H', 4)];
    const hand235 = [c('S', 2), c('H', 3), c('D', 5)];

    const entries = [
      { id: 'leopard', cards: leopard },
      { id: 'flush', cards: flush },
      { id: 'h235', cards: hand235 },
    ];

    // Test all 6 seat permutations: 235 must ALWAYS win when Leopard is the top standard hand
    const perms = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    for (const p of perms) {
      const ordered = [entries[p[0]], entries[p[1]], entries[p[2]]];
      expect(resolveShowdownWinners(ordered, DEFAULT_RULE_CONFIG)).toEqual(['h235']);
    }

    // Without Leopard ([Flush, Pair, 235]), Flush must win
    const noLeopard = [
      { id: 'h235', cards: hand235 },
      { id: 'pair', cards: [c('S', 10), c('D', 10), c('C', 4)] },
      { id: 'flush', cards: flush },
    ];
    expect(resolveShowdownWinners(noLeopard, DEFAULT_RULE_CONFIG)).toEqual(['flush']);
  });
});
