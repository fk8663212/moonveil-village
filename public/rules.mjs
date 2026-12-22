export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;
export const NAME_LIMIT = 16;
export const MESSAGE_LIMIT = 300;
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{6}$/;

export const MODES = Object.freeze({
  basic: { name: '基礎模式', minimum: MIN_PLAYERS },
  advanced: { name: '進階模式', minimum: 8 },
});

export const PHASE_SECONDS = Object.freeze({ deal: 30, night: 45, witch: 25, discussion: 90, vote: 40, hunter: 25 });

export const ROLES = Object.freeze({
  wolf: {
    name: '狼人',
    faction: '狼人陣營',
    card: '/assets/cards/wolf.webp',
    icon: 'wolf',
    color: 'rose',
    description: '每晚和狼隊選擇一位玩家襲擊。',
  },
  seer: {
    name: '預言家',
    faction: '村民陣營',
    card: '/assets/cards/seer.webp',
    icon: 'eye',
    color: 'violet',
    description: '每晚查驗一位玩家的陣營。',
  },
  guard: {
    name: '守衛',
    faction: '村民陣營',
    card: '/assets/cards/guard.webp',
    icon: 'shield',
    color: 'teal',
    description: '每晚保護一位玩家，抵擋狼隊的襲擊。',
    mode: 'basic',
  },
  villager: {
    name: '村民',
    faction: '村民陣營',
    card: '/assets/cards/villager.webp',
    icon: 'flame',
    color: 'gold',
    description: '在白天討論與投票，找出藏在村裡的狼人。',
  },
  witch: {
    name: '女巫',
    faction: '村民陣營',
    card: '/assets/cards/witch.webp',
    icon: 'flask',
    color: 'jade',
    description: '用解藥救回遭襲擊的玩家，或用毒藥使另一位玩家出局。',
    mode: 'advanced',
  },
  hunter: {
    name: '獵人',
    faction: '村民陣營',
    card: '/assets/cards/hunter.webp',
    icon: 'bow',
    color: 'amber',
    description: '出局時可以指定一位存活玩家一起出局。',
    mode: 'advanced',
  },
});

export function roleCounts(playerCount, mode = 'basic') {
  if (mode === 'advanced') {
    const wolf = playerCount === MAX_PLAYERS ? 3 : 2;
    return { wolf, seer: 1, witch: 1, hunter: 1, villager: playerCount - wolf - 3 };
  }
  const wolf = playerCount >= 7 ? 2 : 1;
  const guard = playerCount >= 5 ? 1 : 0;
  return { wolf, seer: 1, guard, villager: playerCount - wolf - guard - 1 };
}
