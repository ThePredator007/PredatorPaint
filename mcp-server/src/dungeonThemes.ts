/** Colors of the built-in dungeon looks. liquid runs from dark to bright. */
export const LIQUIDS: Record<string, [string, string, string, string]> = {
  lava: ['#c22e12', '#f0641a', '#ffa62b', '#ffe27a'],
  water: ['#1c5a78', '#2a86a0', '#5fc0c8', '#c6f2ea'],
  poison: ['#3c6a22', '#66a02c', '#a6d644', '#e6f99a'],
  void: ['#0b0912', '#100d1b', '#171226', '#231a38'],
};

const common = { metal: '#4c5262', ink: '#17121f', brightness: 1.9 };

export const DUNGEON_THEMES = {
  crypt: { ...common, floor: '#555a70', wall: '#5f6786', trim: '#7f869e', top: '#1f2130', mortar: '#242535', moss: '#5d8048', mossAmount: 0.8, wood: '#74492b', accent: '#b98a30', cloth: '#8f2838', clay: '#a05636', liquid: LIQUIDS.poison },
  sandstone: { ...common, floor: '#7d6245', wall: '#866542', trim: '#a07d52', top: '#33241f', mortar: '#3d2a22', moss: '#6d7a3a', mossAmount: 0.55, wood: '#74492b', accent: '#b98a30', cloth: '#2f6f78', clay: '#a05636', liquid: LIQUIDS.water },
  ruins: { ...common, floor: '#5f6a55', wall: '#66735c', trim: '#849072', top: '#1f2a22', mortar: '#263026', moss: '#4f8a3a', mossAmount: 1, wood: '#6b4a2c', accent: '#b0913c', cloth: '#3f7a4a', clay: '#9a5a3a', liquid: LIQUIDS.water },
  inferno: { ...common, floor: '#54424a', wall: '#6a4448', trim: '#84585a', top: '#24161b', mortar: '#2a171c', moss: '#7a2a1c', mossAmount: 0.6, wood: '#5a3426', accent: '#c07a28', cloth: '#a02a22', clay: '#8a4030', liquid: LIQUIDS.lava },
  frost: { ...common, floor: '#5c7890', wall: '#6486a4', trim: '#7596ae', top: '#1c2c40', mortar: '#263a50', moss: '#93b6ca', mossAmount: 0.8, wood: '#64503e', accent: '#a8b4c0', cloth: '#34589a', clay: '#5a7a92', liquid: LIQUIDS.water },
};

export const DUNGEON_PROPS = [
  'barrel', 'crate', 'chest', 'chest-open', 'urn', 'pillar', 'pillar-broken', 'brazier', 'torch', 'banner',
  'door-closed', 'door-open', 'stairs-down', 'stairs-up', 'rubble', 'spikes', 'altar', 'bookshelf', 'coffin', 'table',
] as const;
