import { DEFAULT_LOADOUT, EquippedLoadout, SkinItem, SkinSlot } from '@zhajinhua/game-core';
import { AppDatabase, normalizeRow, normalizeRows } from '../db/database.js';

interface SkinRow {
  id: string;
  slot: SkinSlot;
  name: string;
  description: string;
  rarity: SkinItem['rarity'];
  price_currency: SkinItem['priceCurrency'];
  price_amount: number;
  is_default: number;
  enabled: number;
  asset_manifest_json: string;
}

export class SkinService {
  constructor(private db: AppDatabase) {}

  public listCatalog(): SkinItem[] {
    const rows = normalizeRows<SkinRow & Record<string, unknown>>(
      this.db.raw
        .prepare('SELECT * FROM skins_catalog WHERE enabled = 1 ORDER BY is_default DESC, id ASC')
        .all(),
    );
    return rows.map((r) => ({
      id: r.id,
      slot: r.slot,
      name: r.name,
      description: r.description,
      rarity: r.rarity,
      priceCurrency: r.price_currency,
      priceAmount: r.price_amount,
      isDefault: r.is_default === 1,
      enabled: r.enabled === 1,
      assetManifest: JSON.parse(r.asset_manifest_json) as Record<string, string>,
    }));
  }

  public getUserOwnedIds(userId: string): string[] {
    const ownedRows = normalizeRows<{ skin_id: string }>(
      this.db.raw
        .prepare('SELECT skin_id FROM user_inventory WHERE user_id = ?')
        .all(userId),
    );
    const defaults = normalizeRows<{ id: string }>(
      this.db.raw
        .prepare('SELECT id FROM skins_catalog WHERE is_default = 1 AND enabled = 1')
        .all(),
    );
    const set = new Set<string>([
      ...defaults.map((d) => d.id),
      ...ownedRows.map((o) => o.skin_id),
    ]);
    return Array.from(set);
  }

  public getUserLoadout(userId: string): EquippedLoadout {
    const loadout: EquippedLoadout = { ...DEFAULT_LOADOUT };
    const rows = normalizeRows<{ slot: SkinSlot; skin_id: string }>(
      this.db.raw
        .prepare('SELECT slot, skin_id FROM user_loadout WHERE user_id = ?')
        .all(userId),
    );
    for (const r of rows) {
      if (r.slot in loadout) {
        loadout[r.slot] = r.skin_id;
      }
    }
    return loadout;
  }

  public equipSkin(userId: string, skinId: string): EquippedLoadout {
    const skin = normalizeRow<SkinRow & Record<string, unknown>>(
      this.db.raw
        .prepare('SELECT * FROM skins_catalog WHERE id = ? AND enabled = 1')
        .get(skinId),
    );
    if (!skin) {
      throw new Error('皮肤不存在或已下架');
    }

    const owned = this.getUserOwnedIds(userId);
    if (!owned.includes(skinId)) {
      throw new Error('尚未拥有该皮肤');
    }

    this.db.raw
      .prepare(
        `INSERT INTO user_loadout (user_id, slot, skin_id) VALUES (?, ?, ?)
         ON CONFLICT(user_id, slot) DO UPDATE SET skin_id = excluded.skin_id`,
      )
      .run(userId, skin.slot, skinId);

    return this.getUserLoadout(userId);
  }
}
