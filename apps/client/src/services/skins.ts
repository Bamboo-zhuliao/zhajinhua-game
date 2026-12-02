import { DEFAULT_SKINS, EquippedLoadout, SkinItem } from '@zhajinhua/game-core';

export function applySkinLoadout(
  catalog: SkinItem[],
  loadout: EquippedLoadout,
): void {
  const root = document.documentElement;
  const items = catalog.length > 0 ? catalog : DEFAULT_SKINS;
  const byId = new Map(items.map((s) => [s.id, s]));

  const felt = byId.get(loadout.table_felt);
  if (felt) {
    root.style.setProperty('--felt-center', felt.assetManifest['--felt-center'] ?? '#0f5c41');
    root.style.setProperty('--felt-mid', felt.assetManifest['--felt-mid'] ?? '#0b4430');
    root.style.setProperty('--felt-edge', felt.assetManifest['--felt-edge'] ?? '#072c1f');
  }

  const cardBack = byId.get(loadout.card_back);
  if (cardBack) {
    root.style.setProperty('--card-back-start', cardBack.assetManifest.gradientStart ?? '#1d4ed8');
    root.style.setProperty('--card-back-end', cardBack.assetManifest.gradientEnd ?? '#1e3a8a');
    root.style.setProperty('--card-accent', cardBack.assetManifest.accent ?? '#f5c85b');
    root.style.setProperty(
      '--card-back-image',
      cardBack.id === 'back_royal_blue' ? 'url(/assets/card-back-royal.png)' : 'none',
    );
  }
}
