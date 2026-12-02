import {
  Card,
  DEFAULT_RULE_CONFIG,
  HandCategory,
  HandEvaluation,
  Rank,
  RuleConfig,
  Suit,
} from './types.js';

const SUITS: Suit[] = ['S', 'H', 'C', 'D'];
const RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const SUIT_WEIGHT: Record<Suit, number> = {
  S: 4,
  H: 3,
  C: 2,
  D: 1,
};

const RANK_LABELS: Record<number, string> = {
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

export function rankToText(rank: number): string {
  return RANK_LABELS[rank] ?? String(rank);
}

export function createDeck(rng: () => number = Math.random): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

function encodeSuitTiebreak(orderedCards: Card[]): number {
  return (
    SUIT_WEIGHT[orderedCards[0].suit] * 16 +
    SUIT_WEIGHT[orderedCards[1].suit] * 4 +
    SUIT_WEIGHT[orderedCards[2].suit]
  );
}

export function evaluateHand(
  cards: Card[],
  config: Pick<RuleConfig, 'a23Mode' | 'rule235Mode' | 'suitTieBreak'> = DEFAULT_RULE_CONFIG,
): HandEvaluation {
  if (cards.length !== 3) {
    throw new Error(`Expected 3 cards, got ${cards.length}`);
  }

  const sorted = [...cards].sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    return SUIT_WEIGHT[b.suit] - SUIT_WEIGHT[a.suit];
  });

  const r0 = sorted[0].rank;
  const r1 = sorted[1].rank;
  const r2 = sorted[2].rank;

  const isFlush =
    sorted[0].suit === sorted[1].suit && sorted[1].suit === sorted[2].suit;
  const isLeopard = r0 === r1 && r1 === r2;
  const isNormalStraight = r0 - 1 === r1 && r1 - 1 === r2;
  const isA23 = r0 === 14 && r1 === 3 && r2 === 2;
  const isStraight = isNormalStraight || isA23;
  const isSpecial235 = !isFlush && r0 === 5 && r1 === 3 && r2 === 2;

  let category = HandCategory.HIGH_CARD;
  let name = '单张';
  let tiebreakers: number[] = [r0, r1, r2];
  let strength = 0.1;
  let suitOrder = sorted;

  const straightHighValue = (): number => {
    if (!isA23) {
      // QKA = 15 so A23 can sit cleanly at 14 when second_highest, JQK = 13, ..., 234 = 4
      return r0 === 14 ? 15 : r0;
    }
    return config.a23Mode === 'second_highest' ? 14 : 1;
  };

  if (isLeopard) {
    category = HandCategory.LEOPARD;
    name = '豹子';
    tiebreakers = [r0, r1, r2];
    strength = 0.96 + (r0 / 14) * 0.04;
  } else if (isFlush && isStraight) {
    category = HandCategory.STRAIGHT_FLUSH;
    name = '顺金';
    const high = straightHighValue();
    tiebreakers = isA23 ? [high, 3, 2] : [high, r1, r2];
    strength = 0.90 + (Math.min(15, high) / 15) * 0.05;
    if (isA23) {
      suitOrder = [sorted[1], sorted[2], sorted[0]];
    }
  } else if (isFlush) {
    category = HandCategory.FLUSH;
    name = '金花';
    tiebreakers = [r0, r1, r2];
    strength = 0.78 + (r0 / 14) * 0.10;
  } else if (isStraight) {
    category = HandCategory.STRAIGHT;
    name = '顺子';
    const high = straightHighValue();
    tiebreakers = isA23 ? [high, 3, 2] : [high, r1, r2];
    strength = 0.65 + (Math.min(15, high) / 15) * 0.10;
    if (isA23) {
      suitOrder = [sorted[1], sorted[2], sorted[0]];
    }
  } else if (r0 === r1 || r1 === r2) {
    category = HandCategory.PAIR;
    name = '对子';
    const pairRank = r0 === r1 ? r0 : r1;
    const kickerRank = r0 === r1 ? r2 : r0;
    tiebreakers = [pairRank, kickerRank, 0];
    strength = 0.36 + (pairRank / 14) * 0.24 + (kickerRank / 14) * 0.03;
    suitOrder =
      r0 === r1
        ? [sorted[0], sorted[1], sorted[2]]
        : [sorted[1], sorted[2], sorted[0]];
  } else {
    category = HandCategory.HIGH_CARD;
    name = isSpecial235 && config.rule235Mode !== 'off' ? '特殊235' : '单张';
    tiebreakers = [r0, r1, r2];
    strength = 0.06 + (r0 / 14) * 0.20 + (r1 / 14) * 0.06;
  }

  const suitCode = config.suitTieBreak ? encodeSuitTiebreak(suitOrder) : 0;
  const fullTiebreakers = [tiebreakers[0], tiebreakers[1], tiebreakers[2], suitCode];

  const score =
    category * 100_000_000 +
    fullTiebreakers[0] * 1_000_000 +
    fullTiebreakers[1] * 10_000 +
    fullTiebreakers[2] * 100 +
    fullTiebreakers[3];

  return {
    category,
    name,
    tiebreakers: fullTiebreakers,
    score,
    strength,
    isSpecial235,
  };
}

function isQualifyingLeopard(
  evalResult: HandEvaluation,
  rule235Mode: RuleConfig['rule235Mode'],
): boolean {
  if (evalResult.category !== HandCategory.LEOPARD) return false;
  if (rule235Mode === 'all_leopards') return true;
  if (rule235Mode === 'aaa_only') return evalResult.tiebreakers[0] === 14;
  return false;
}

/**
 * Returns > 0 if cardsA wins, < 0 if cardsB wins, 0 if exact tie.
 */
export function compareHands(
  cardsA: Card[],
  cardsB: Card[],
  config: Pick<RuleConfig, 'a23Mode' | 'rule235Mode' | 'suitTieBreak'> = DEFAULT_RULE_CONFIG,
): number {
  const evalA = evaluateHand(cardsA, config);
  const evalB = evaluateHand(cardsB, config);

  if (config.rule235Mode !== 'off') {
    if (evalA.isSpecial235 && isQualifyingLeopard(evalB, config.rule235Mode)) {
      return 1;
    }
    if (evalB.isSpecial235 && isQualifyingLeopard(evalA, config.rule235Mode)) {
      return -1;
    }
  }

  return evalA.score - evalB.score;
}

/**
 * Resolves showdown winners independently of seat order.
 * If standard winner is a qualifying leopard and any contender holds 235,
 * the 235 contender(s) take the pot instead.
 */
export function resolveShowdownWinners(
  contenders: Array<{ id: string; cards: Card[] }>,
  config: Pick<RuleConfig, 'a23Mode' | 'rule235Mode' | 'suitTieBreak'> = DEFAULT_RULE_CONFIG,
): string[] {
  if (contenders.length === 0) return [];
  if (contenders.length === 1) return [contenders[0].id];

  const standardConfig = { ...config, rule235Mode: 'off' as const };
  let standardWinners = [contenders[0]];
  let standardBestEval = evaluateHand(contenders[0].cards, standardConfig);

  for (let i = 1; i < contenders.length; i++) {
    const candidate = contenders[i];
    const candidateEval = evaluateHand(candidate.cards, standardConfig);
    if (candidateEval.score > standardBestEval.score) {
      standardWinners = [candidate];
      standardBestEval = candidateEval;
    } else if (candidateEval.score === standardBestEval.score) {
      standardWinners.push(candidate);
    }
  }

  if (
    config.rule235Mode !== 'off' &&
    isQualifyingLeopard(standardBestEval, config.rule235Mode)
  ) {
    const special235List = contenders.filter(
      (c) => evaluateHand(c.cards, config).isSpecial235,
    );
    if (special235List.length > 0) {
      let best235 = [special235List[0]];
      let best235Eval = evaluateHand(special235List[0].cards, config);
      for (let i = 1; i < special235List.length; i++) {
        const ev = evaluateHand(special235List[i].cards, config);
        if (ev.score > best235Eval.score) {
          best235 = [special235List[i]];
          best235Eval = ev;
        } else if (ev.score === best235Eval.score) {
          best235.push(special235List[i]);
        }
      }
      return best235.map((w) => w.id);
    }
  }

  return standardWinners.map((w) => w.id);
}
