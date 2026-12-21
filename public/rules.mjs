export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 10;
export const NAME_LIMIT = 16;
export const MESSAGE_LIMIT = 300;
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{6}$/;

export const PHASE_SECONDS = Object.freeze({ night: 45, discussion: 90, vote: 40 });

export const ROLES = Object.freeze({
  wolf: {
    name: '狼人',
    faction: '狼人陣營',
    icon: 'wolf',
    color: 'rose',
    description: '每晚和狼隊選擇一位玩家襲擊。',
  },
  seer: {
    name: '預言家',
    faction: '村民陣營',
    icon: 'eye',
    color: 'violet',
    description: '每晚查驗一位玩家的陣營。',
  },
  guard: {
    name: '守衛',
    faction: '村民陣營',
    icon: 'shield',
    color: 'teal',
    description: '每晚保護一位玩家，抵擋狼隊的襲擊。',
  },
  villager: {
    name: '村民',
    faction: '村民陣營',
    icon: 'flame',
    color: 'gold',
    description: '在白天討論與投票，找出藏在村裡的狼人。',
  },
});

export function roleCounts(playerCount) {
  const wolf = playerCount >= 7 ? 2 : 1;
  const guard = playerCount >= 5 ? 1 : 0;
  return { wolf, seer: 1, guard, villager: playerCount - wolf - guard - 1 };
}
