import React from 'react';
import { Card, rankToText } from '@zhajinhua/game-core';

const SUIT_INFO: Record<Card['suit'], { sym: string; red: boolean }> = {
  S: { sym: '♠', red: false },
  H: { sym: '♥', red: true },
  C: { sym: '♣', red: false },
  D: { sym: '♦', red: true },
};

export const MiniCards: React.FC<{
  hasCards: boolean;
  cards: Card[] | null;
}> = ({ hasCards, cards }) => {
  if (!hasCards) return null;
  const items: Array<Card | null> = cards && cards.length === 3 ? cards : [null, null, null];

  return (
    <div className="mini-cards-row">
      {items.map((card, idx) => {
        if (!card) {
          return (
            <div key={idx} className="mini-card mini-card-back">
              <div className="mini-card-back-inner" />
            </div>
          );
        }
        const suit = SUIT_INFO[card.suit];
        return (
          <div
            key={idx}
            className={`mini-card mini-card-front ${suit.red ? 'card-red' : 'card-black'}`}
          >
            <span className="mini-rank">{rankToText(card.rank)}</span>
            <span className="mini-suit">{suit.sym}</span>
          </div>
        );
      })}
    </div>
  );
};

export const HumanCards: React.FC<{
  hasCards: boolean;
  cards: Card[] | null;
  handName: string | null;
  canClickLook: boolean;
  onLook: () => void;
}> = ({ hasCards, cards, handName, canClickLook, onLook }) => {
  const flipped = Boolean(cards && cards.length === 3);
  const displayCards: Array<Card | null> = flipped ? cards! : [null, null, null];

  return (
    <div className="human-cards-area">
      {flipped && handName && (
        <div className="hand-rank-badge">
          {handName} ·{' '}
          {cards!.map((c) => `${SUIT_INFO[c.suit].sym}${rankToText(c.rank)}`).join(' ')}
        </div>
      )}
      <div
        className={`human-cards-wrap ${canClickLook ? 'clickable' : ''}`}
        onClick={() => {
          if (canClickLook) onLook();
        }}
        title={canClickLook ? '点击看牌' : undefined}
      >
        {displayCards.map((card, idx) => {
          const suit = card ? SUIT_INFO[card.suit] : null;
          const rTxt = card ? rankToText(card.rank) : '';
          return (
            <div key={idx} className="card-scene">
              <div
                className={`card-inner ${flipped ? 'is-flipped' : ''}`}
                style={{ transitionDelay: `${idx * 55}ms` }}
              >
                <div className="card-face card-back">
                  <div className="card-back-pattern">
                    <span className="card-back-glyph">金</span>
                  </div>
                </div>
                <div
                  className={`card-face card-front ${
                    suit?.red ? 'card-red' : 'card-black'
                  }`}
                >
                  {suit && (
                    <>
                      <div className="card-corner-top">
                        <span className="card-corner-rank">{rTxt}</span>
                        <span className="card-corner-suit">{suit.sym}</span>
                      </div>
                      <div className="card-center-suit">{suit.sym}</div>
                      <div className="card-corner-bottom">
                        <span className="card-corner-rank">{rTxt}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {hasCards && canClickLook && (
          <div className="look-hint-pill">轻触牌面看牌</div>
        )}
      </div>
    </div>
  );
};
