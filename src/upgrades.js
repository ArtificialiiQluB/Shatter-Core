// Roguelite in-run upgrades & permanent Core Lab gem upgrades.

export const RUN_UPGRADES = [
  {
    id: 'multiball',
    name: '+3 Volley Orbs',
    icon: '✦',
    chip: '● +3',
    rarity: 'common',
    desc: 'Add 3 permanent orbs to every launch volley.',
    apply(s) {
      s.orbCount += 3;
    },
  },
  {
    id: 'damage',
    name: 'Heavy Core',
    icon: '▲',
    chip: 'DMG',
    rarity: 'common',
    desc: '+1 base damage on every orb hit.',
    apply(s) {
      s.damage += 1;
    },
  },
  {
    id: 'crit',
    name: 'Solar Crit',
    icon: '★',
    chip: 'CRIT',
    rarity: 'common',
    desc: '+12% critical hit chance (3× golden damage).',
    apply(s) {
      s.critChance = Math.min(0.85, s.critChance + 0.12);
    },
  },
  {
    id: 'speed',
    name: 'Hyper Velocity',
    icon: '»',
    chip: 'SPD',
    rarity: 'common',
    desc: 'Orbs travel 16% faster and build Fever faster.',
    apply(s) {
      s.orbSpeedMult += 0.16;
      s.feverGainMult += 0.18;
    },
  },
  {
    id: 'blast',
    name: 'Blast Core',
    icon: '✹',
    chip: 'BOOM',
    rarity: 'rare',
    desc: 'Broken blocks explode, splashing neighbors.',
    apply(s) {
      s.blastLevel += 1;
    },
  },
  {
    id: 'lightning',
    name: 'Storm Arc',
    icon: '⚡',
    chip: 'ZAP',
    rarity: 'rare',
    desc: '20% chance per hit to chain lightning across blocks.',
    apply(s) {
      s.lightningLevel += 1;
    },
  },
  {
    id: 'split',
    name: 'Echo Split',
    icon: '◈',
    chip: 'SPLIT',
    rarity: 'rare',
    desc: 'Every 6th wall/block bounce spawns a mini comet.',
    apply(s) {
      s.splitLevel += 1;
    },
  },
  {
    id: 'pierce',
    name: 'Phase Lance',
    icon: '◆',
    chip: 'PIERCE',
    rarity: 'legendary',
    desc: 'Orbs pierce right through blocks they shatter!',
    apply(s) {
      s.pierceLevel += 1;
      s.damage += 1;
    },
  },
  {
    id: 'nova',
    name: 'Volley Surge',
    icon: '☄',
    chip: '● +6',
    rarity: 'legendary',
    desc: 'Add 6 orbs to every volley & +25% Fever duration.',
    apply(s) {
      s.orbCount += 6;
      s.feverGainMult += 0.25;
    },
  },
  {
    id: 'gem_rush',
    name: 'Golden Prism',
    icon: '❖',
    chip: 'GEMS',
    rarity: 'rare',
    desc: '+40% gems dropped & +10% crit chance.',
    apply(s) {
      s.gemMult += 0.4;
      s.critChance = Math.min(0.85, s.critChance + 0.1);
    },
  },
];

export function rollUpgradeChoices(isBoss = false) {
  const pool = [...RUN_UPGRADES];
  const picks = [];
  for (let i = 0; i < 3; i++) {
    const weighted = pool.map((u) => {
      let w = 1;
      if (u.rarity === 'common') w = isBoss ? 0.5 : 1.4;
      if (u.rarity === 'rare') w = isBoss ? 1.5 : 1.0;
      if (u.rarity === 'legendary') w = isBoss ? 1.9 : 0.48;
      return { u, w };
    });
    const total = weighted.reduce((sum, x) => sum + x.w, 0);
    let r = Math.random() * total;
    let chosenIdx = 0;
    for (let k = 0; k < weighted.length; k++) {
      r -= weighted[k].w;
      if (r <= 0) {
        chosenIdx = k;
        break;
      }
    }
    const chosen = weighted[chosenIdx].u;
    picks.push(chosen);
    const removeAt = pool.findIndex((p) => p.id === chosen.id);
    if (removeAt >= 0) pool.splice(removeAt, 1);
  }
  return picks;
}

export const LAB_UPGRADES = [
  {
    id: 'labOrbs',
    name: 'Starting Volley',
    desc: '+1 orb on every new run',
    max: 6,
    baseCost: 25,
    costStep: 28,
  },
  {
    id: 'labDamage',
    name: 'Base Impact',
    desc: '+1 starting damage per hit',
    max: 5,
    baseCost: 35,
    costStep: 42,
  },
  {
    id: 'labCrit',
    name: 'Crit Matrix',
    desc: '+6% starting crit chance',
    max: 5,
    baseCost: 30,
    costStep: 35,
  },
  {
    id: 'labGems',
    name: 'Gem Magnet',
    desc: '+20% gems from all blocks',
    max: 5,
    baseCost: 20,
    costStep: 25,
  },
];

export function getLabCost(item, level) {
  return Math.round(item.baseCost + level * item.costStep + level * level * 8);
}
