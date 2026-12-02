import { describe, expect, it } from 'vitest';
import { Card, ZhajinhuaEngine, evaluateHand } from '../src/index.js';

function makePlayers(count: number, chips = 2000) {
  return Array.from({ length: count }).map((_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    isAI: false,
    avatarKey: 'human_default',
    chips,
    seatIndex: i,
  }));
}

/**
 * Helper to inject deterministic cards into engine players for targeted scenario tests.
 */
function setPlayerCards(engine: ZhajinhuaEngine, cardMap: Record<string, Card[]>) {
  for (const [id, cards] of Object.entries(cardMap)) {
    const p = engine.getPlayer(id);
    if (!p) throw new Error(`Missing player ${id}`);
    p.cards = cards;
  }
}

const c = (suit: Card['suit'], rank: Card['rank']): Card => ({ suit, rank });

describe('ZhajinhuaEngine', () => {
  it('fixes round progression: folding in Round 1 does not jump to Round 2 prematurely', () => {
    const engine = new ZhajinhuaEngine({ ante: 10 });
    engine.startHand(makePlayers(6));

    // Dealer is p1 (idx 0), first actor is p2 (idx 1)
    expect(engine.getTurnPlayerId()).toBe('p2');
    expect(engine.getPublicStateForViewer('p2').round).toBe(1);

    // First 3 actors fold in Round 1
    engine.applyAction('p2', { type: 'fold' });
    engine.applyAction('p3', { type: 'fold' });
    engine.applyAction('p4', { type: 'fold' });

    // Remaining active players: p5, p6, p1 -> NONE of them have acted yet!
    const stateAfter3Folds = engine.getPublicStateForViewer('p5');
    expect(stateAfter3Folds.round).toBe(1);
    expect(engine.getTurnPlayerId()).toBe('p5');
    // Cannot compare in Round 1
    expect(stateAfter3Folds.availableActions?.canCompare).toBe(false);

    // Remaining 3 players call to finish Round 1
    engine.applyAction('p5', { type: 'call' });
    expect(engine.getPublicStateForViewer('p6').round).toBe(1);
    engine.applyAction('p6', { type: 'call' });
    expect(engine.getPublicStateForViewer('p1').round).toBe(1);
    engine.applyAction('p1', { type: 'call' });

    // Now Round 2 begins
    expect(engine.getPublicStateForViewer('p5').round).toBe(2);
  });

  it('enforces blind compare rule: forbidden with 3+ players, allowed in heads-up (2 players)', () => {
    const engine = new ZhajinhuaEngine({
      ante: 10,
      minCompareRound: 2,
      compareFeeMultiplier: 2,
      blindCompareMode: 'heads_up_only',
    });
    engine.startHand(makePlayers(3, 1000));

    // Round 1: p2, p3, p1 call; p2 and p3 look, p1 stays blind
    engine.applyAction('p2', { type: 'look' });
    engine.applyAction('p2', { type: 'call' });
    engine.applyAction('p3', { type: 'look' });
    engine.applyAction('p3', { type: 'call' });
    engine.applyAction('p1', { type: 'call' }); // blind

    // Round 2, 3 active players: p2 (seen), p3 (seen), p1 (blind)
    const p2Avail = engine.getAvailableActions('p2');
    expect(p2Avail.canCompare).toBe(true);
    // p2 can target p3 (seen), CANNOT target p1 (blind)
    expect(p2Avail.compareTargetIds).toEqual(['p3']);
    // 2x compare fee: seen callCost is 20, compareCost is 40
    expect(p2Avail.compareCost).toBe(40);

    // p2 calls, p3 calls, now p1's turn (blind, 3 players alive)
    engine.applyAction('p2', { type: 'call' });
    engine.applyAction('p3', { type: 'call' });
    const p1Avail = engine.getAvailableActions('p1');
    // Blind p1 CANNOT initiate compare when 3 players are active
    expect(p1Avail.canCompare).toBe(false);
    expect(() => engine.applyAction('p1', { type: 'compare', targetId: 'p2' })).toThrow();

    // p1 calls -> Round 3, p2 folds -> now heads-up (p3 seen, p1 blind)
    engine.applyAction('p1', { type: 'call' });
    engine.applyAction('p2', { type: 'fold' });

    // p3's turn (heads-up): CAN compare against blind p1!
    const p3HeadsUp = engine.getAvailableActions('p3');
    expect(p3HeadsUp.canCompare).toBe(true);
    expect(p3HeadsUp.compareTargetIds).toEqual(['p1']);

    // p3 calls, now blind p1's turn (heads-up): CAN initiate compare against p3!
    engine.applyAction('p3', { type: 'call' });
    const p1HeadsUp = engine.getAvailableActions('p1');
    expect(p1HeadsUp.canCompare).toBe(true);
    expect(p1HeadsUp.compareTargetIds).toEqual(['p3']);
    // Blind callCost = 10, compareCost = 20
    expect(p1HeadsUp.compareCost).toBe(20);
  });

  it('handles exact tie on compare by making initiator lose', () => {
    const engine = new ZhajinhuaEngine({ ante: 10, minCompareRound: 1, blindCompareMode: 'always' });
    engine.startHand(makePlayers(2, 500));

    setPlayerCards(engine, {
      p1: [c('S', 14), c('H', 13), c('C', 9)],
      p2: [c('D', 14), c('C', 13), c('H', 9)],
    });

    // p2 is first actor, initiates compare against p1 with identical hand ranks
    const res = engine.applyAction('p2', { type: 'compare', targetId: 'p1' });
    expect(res.handFinished).toBe(true);
    const state = engine.getPublicStateForViewer('p1');
    expect(state.winnerIds).toEqual(['p1']);
    expect(engine.getPlayer('p2')?.lostCompare).toBe(true);
  });

  it('supports all_in_compare (孤注一掷): sweeps all opponents or stops on first loss', () => {
    // Case A: All-in player has strongest hand and sweeps everyone
    const engineA = new ZhajinhuaEngine({ ante: 10 });
    engineA.startHand([
      { id: 'p1', name: 'P1', isAI: false, avatarKey: 'a', chips: 500, seatIndex: 0 },
      { id: 'p2', name: 'P2', isAI: false, avatarKey: 'a', chips: 15, seatIndex: 1 },
      { id: 'p3', name: 'P3', isAI: false, avatarKey: 'a', chips: 500, seatIndex: 2 },
    ]);
    setPlayerCards(engineA, {
      p1: [c('S', 10), c('H', 10), c('D', 3)], // pair of 10s
      p2: [c('S', 14), c('H', 14), c('C', 14)], // AAA leopard (wins!)
      p3: [c('D', 13), c('C', 13), c('H', 2)], // pair of Ks
    });

    // p2 (first actor) has 5 chips left after ante=10, and looks -> callCost becomes 20 > 5!
    engineA.applyAction('p2', { type: 'look' });
    const availA = engineA.getAvailableActions('p2');
    expect(availA.canCall).toBe(false);
    expect(availA.canAllInCompare).toBe(true);
    expect(availA.allInCost).toBe(5);

    const sweepRes = engineA.applyAction('p2', { type: 'all_in_compare' });
    expect(sweepRes.handFinished).toBe(true);
    const stateA = engineA.getPublicStateForViewer('p2');
    expect(stateA.winReason).toBe('all_in_sweep');
    expect(stateA.winnerIds).toEqual(['p2']);
    expect(engineA.getPlayer('p2')?.chips).toBe(35); // 3*10 + 5

    // Case B: All-in player beats first opponent (p3) then loses to second (p1) -> p3 stays out, p1 wins
    const engineB = new ZhajinhuaEngine({ ante: 10 });
    engineB.startHand([
      { id: 'p1', name: 'P1', isAI: false, avatarKey: 'a', chips: 500, seatIndex: 0 },
      { id: 'p2', name: 'P2', isAI: false, avatarKey: 'a', chips: 15, seatIndex: 1 },
      { id: 'p3', name: 'P3', isAI: false, avatarKey: 'a', chips: 500, seatIndex: 2 },
    ]);
    setPlayerCards(engineB, {
      p1: [c('S', 14), c('H', 14), c('C', 14)], // strongest
      p2: [c('S', 10), c('H', 10), c('D', 3)], // beats p3, loses to p1
      p3: [c('D', 2), c('C', 7), c('H', 9)], // weakest
    });
    engineB.applyAction('p2', { type: 'look' });
    const resB = engineB.applyAction('p2', { type: 'all_in_compare' });
    expect(resB.handFinished).toBe(true);
    expect(engineB.getPlayer('p3')?.lostCompare).toBe(true);
    expect(engineB.getPlayer('p2')?.lostCompare).toBe(true);
    expect(engineB.getPublicStateForViewer('p1').winnerIds).toEqual(['p1']);
  });

  it('prevents card leaks via getPublicStateForViewer and supports optional reveal on fold win', () => {
    const engine = new ZhajinhuaEngine({ ante: 10, revealWinnerOnFoldWin: false });
    engine.startHand(makePlayers(2));

    // Blind player cannot even see their own cards in public state
    const p2BlindState = engine.getPublicStateForViewer('p2');
    expect(p2BlindState.players.find((p) => p.id === 'p2')?.cards).toBeNull();
    expect(p2BlindState.players.find((p) => p.id === 'p1')?.cards).toBeNull();

    // After looking, p2 sees own cards, p1 still cannot see p2's cards
    engine.applyAction('p2', { type: 'look' });
    expect(engine.getPublicStateForViewer('p2').players.find((p) => p.id === 'p2')?.cards).toHaveLength(3);
    expect(engine.getPublicStateForViewer('p1').players.find((p) => p.id === 'p2')?.cards).toBeNull();

    // p2 folds -> p1 wins without revealing cards by default
    engine.applyAction('p2', { type: 'fold' });
    const p2AfterFold = engine.getPublicStateForViewer('p2');
    expect(p2AfterFold.phase).toBe('showdown');
    expect(p2AfterFold.players.find((p) => p.id === 'p1')?.cards).toBeNull();

    // Winner p1 can voluntarily reveal hand
    expect(engine.getAvailableActions('p1').canReveal).toBe(true);
    engine.applyAction('p1', { type: 'reveal_hand' });
    const p2AfterReveal = engine.getPublicStateForViewer('p2');
    const p1Cards = p2AfterReveal.players.find((p) => p.id === 'p1')?.cards;
    expect(p1Cards).toHaveLength(3);
    expect(p2AfterReveal.players.find((p) => p.id === 'p1')?.handName).toBe(
      evaluateHand(p1Cards!, engine.getRules()).name,
    );
  });
});
