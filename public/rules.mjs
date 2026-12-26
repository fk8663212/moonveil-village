export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 16;
export const NAME_LIMIT = 16;
export const MESSAGE_LIMIT = 300;
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
const WOLF_FACTION = '狼人陣營';

export const MODES = Object.freeze({
  basic: { name: '基礎模式', minimum: MIN_PLAYERS, maximum: 10 },
  advanced: { name: '進階模式', minimum: 8, maximum: 10 },
  'six-guard': { name: '六人守衛板', roles: { wolf: 2, seer: 1, guard: 1, villager: 2 } },
  'six-hunter': { name: '六人獵人板', roles: { wolf: 2, seer: 1, hunter: 1, villager: 2 } },
  'eight-knight': { name: '八人騎士板', roles: { wolf: 3, seer: 1, guard: 1, knight: 1, villager: 2 } },
  'nine-classic': { name: '九人預女獵', roles: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 } },
  'ten-classic': { name: '十人預女獵', roles: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 4 } },
  'ten-fool': { name: '十人愚者板', roles: { wolf: 3, seer: 1, witch: 1, hunter: 1, fool: 1, villager: 3 } },
  'twelve-classic': { name: '十二人標準板', roles: { wolf: 4, seer: 1, witch: 1, hunter: 1, fool: 1, villager: 4 } },
  'wolf-beauty-knight': { name: '狼美人騎士', roles: { wolf: 3, 'wolf-beauty': 1, seer: 1, witch: 1, knight: 1, guard: 1, villager: 4 } },
  'gargoyle-gravekeeper': { name: '石像鬼守墓人', roles: { wolf: 3, gargoyle: 1, seer: 1, witch: 1, hunter: 1, gravekeeper: 1, villager: 4 } },
  'wolf-king-silencer': { name: '黑狼王禁言長老', roles: { wolf: 3, 'wolf-king': 1, seer: 1, witch: 1, hunter: 1, silencer: 1, villager: 4 } },
  'bear-white-wolf': { name: '馴熊師白狼王', roles: { wolf: 3, 'white-wolf-king': 1, seer: 1, witch: 1, guard: 1, 'bear-tamer': 1, villager: 4 } },
  'snow-hidden-wolf': { name: '雪狼隱狼', roles: { wolf: 2, 'snow-wolf': 1, 'hidden-wolf': 1, seer: 1, witch: 1, hunter: 1, knight: 1, villager: 4 } },
  'fourteen-snow-knight': { name: '十四人雪狼騎士', roles: { wolf: 3, 'snow-wolf': 1, seer: 1, witch: 1, hunter: 1, guard: 1, knight: 1, villager: 5 } },
  'fifteen-king-hidden': { name: '十五人黑狼王隱狼', roles: { wolf: 3, 'wolf-king': 1, 'hidden-wolf': 1, seer: 1, witch: 1, hunter: 1, guard: 1, silencer: 1, villager: 5 } },
  'sixteen-wolf-pack': { name: '十六人群狼之夜', roles: { wolf: 2, 'white-wolf-king': 1, 'snow-wolf': 1, 'hidden-wolf': 1, seer: 1, witch: 1, hunter: 1, guard: 1, knight: 1, 'bear-tamer': 1, villager: 5 } },
  custom: { name: '自訂板子', minimum: MIN_PLAYERS, maximum: MAX_PLAYERS },
});

export const PHASE_SECONDS = Object.freeze({
  deal: 30, night: 45, witch: 25, discussion: 90, vote: 40, 'tie-speech': 30, 'last-words': 30, hunter: 25,
});
// Face-to-face games: eyes close, each role is called in turn, then results are announced.
export const TABLE_SECONDS = Object.freeze({ close: 7, turn: 50, quiet: [16, 23], settle: 5, dawn: 15, verdict: 15 });
export const DISCUSSION_MODES = Object.freeze({
  free: { name: '自由討論', defaultSeconds: PHASE_SECONDS.discussion },
  turns: { name: '輪流發言', defaultSeconds: 45 },
});
export const DISCUSSION_SECONDS = Object.freeze({ minimum: 5, maximum: 180 });

export function discussionError(mode, seconds) {
  if (typeof mode !== 'string' || !Object.hasOwn(DISCUSSION_MODES, mode)) return '請選擇白天討論方式。';
  const { minimum, maximum } = DISCUSSION_SECONDS;
  if (!Number.isInteger(seconds) || seconds < minimum || seconds > maximum) {
    return `請輸入 ${minimum}–${maximum} 秒的整數。`;
  }
  return '';
}

export const ROLES = Object.freeze({
  wolf: {
    name: '狼人',
    faction: WOLF_FACTION,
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
    unique: true,
    description: '每晚查驗一位玩家的陣營。',
  },
  guard: {
    name: '守衛',
    faction: '村民陣營',
    card: '/assets/cards/guard.webp',
    icon: 'shield',
    color: 'teal',
    description: '每晚保護一位玩家，抵擋狼隊的襲擊。',
    unique: true,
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
    unique: true,
  },
  hunter: {
    name: '獵人',
    faction: '村民陣營',
    card: '/assets/cards/hunter.webp',
    icon: 'bow',
    color: 'amber',
    description: '因狼襲、毒藥或投票出局後，可指定一位存活玩家一起出局。',
    unique: true,
  },
  knight: {
    name: '騎士',
    faction: '村民陣營',
    card: '/assets/cards/knight.webp',
    icon: 'flag',
    color: 'sky',
    description: '每局可在白天決鬥一次。選中狼人則狼人出局，選中好人則騎士出局。',
    unique: true,
  },
  fool: {
    name: '愚者',
    faction: '村民陣營',
    card: '/assets/cards/fool.webp',
    icon: 'sparkle',
    color: 'silver',
    description: '第一次被投票放逐時公開身分、留在場上，之後只保留發言權。',
    unique: true,
  },
  'wolf-beauty': {
    name: '狼美人',
    faction: WOLF_FACTION,
    card: '/assets/cards/wolf-beauty.webp',
    icon: 'sparkle',
    color: 'rose',
    unique: true,
    description: '每晚參與狼隊襲擊，並可魅惑一人。因放逐、毒藥或獵人反擊出局時，魅惑對象也會出局。',
  },
  gargoyle: {
    name: '石像鬼',
    faction: WOLF_FACTION,
    card: '/assets/cards/gargoyle.webp',
    icon: 'eye',
    color: 'rose',
    unique: true,
    description: '與狼隊互不相認，每晚可查驗一人的確切身分。其餘狼人出局後接手襲擊，並保留查驗。',
  },
  gravekeeper: {
    name: '守墓人',
    faction: '村民陣營',
    card: '/assets/cards/gravekeeper.webp',
    icon: 'book',
    color: 'teal',
    unique: true,
    description: '夜晚可得知上一個白天被投票放逐者的陣營。',
  },
  'wolf-king': {
    name: '黑狼王',
    faction: WOLF_FACTION,
    card: '/assets/cards/wolf-king.webp',
    icon: 'crown',
    color: 'rose',
    unique: true,
    description: '每晚參與狼隊襲擊。因投票、毒藥或獵人反擊出局後，可指定一位存活玩家一起出局。',
  },
  silencer: {
    name: '禁言長老',
    faction: '村民陣營',
    card: '/assets/cards/silencer.webp',
    icon: 'mute',
    color: 'sky',
    unique: true,
    description: '每晚可禁言一位其他玩家。對方隔天白天不能發言，但仍可投票。',
  },
  'white-wolf-king': {
    name: '白狼王',
    faction: WOLF_FACTION,
    card: '/assets/cards/white-wolf-king.webp',
    icon: 'burst',
    color: 'rose',
    unique: true,
    description: '每晚參與狼隊襲擊。白天討論時可自爆並帶走一位玩家，當天不投票，直接進入夜晚。',
  },
  'bear-tamer': {
    name: '馴熊師',
    faction: '村民陣營',
    card: '/assets/cards/bear-tamer.webp',
    icon: 'paw',
    color: 'amber',
    unique: true,
    description: '天亮時，若左右兩側最近的存活玩家中有狼人，熊就會咆哮，所有人都會知道。',
  },
  'snow-wolf': {
    name: '雪狼',
    faction: WOLF_FACTION,
    card: '/assets/cards/snow-wolf.webp',
    icon: 'snow',
    color: 'rose',
    unique: true,
    disguised: true,
    description: '每晚參與狼隊襲擊。預言家、馴熊師的熊和守墓人都會把你當成好人。',
  },
  'hidden-wolf': {
    name: '隱狼',
    faction: WOLF_FACTION,
    card: '/assets/cards/hidden-wolf.webp',
    icon: 'mask',
    color: 'rose',
    unique: true,
    disguised: true,
    description: '你知道狼隊是誰，狼隊不知道你。查驗時你會被當成好人。狼隊全部出局後，由你接手襲擊。',
  },
});

export function isWolfRole(role) {
  return ROLES[role]?.faction === WOLF_FACTION;
}

// What the seer, the bear and the gravekeeper find out. Disguised wolves pass as villagers.
export function appearsWolf(role) {
  return isWolfRole(role) && !ROLES[role].disguised;
}

export function countRoles(roles) {
  return Object.values(roles).reduce((total, count) => total + count, 0);
}

export function boardLimits(mode, customRoles = null) {
  const { roles, minimum, maximum } = MODES[mode];
  const lineup = mode === 'custom' ? customRoles : roles;
  if (!lineup) return { minimum, maximum };
  const size = countRoles(lineup);
  return { minimum: size, maximum: size };
}

export function customRoleError(roles) {
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) return '請填寫自訂角色配置。';
  for (const [id, count] of Object.entries(roles)) {
    if (!Object.hasOwn(ROLES, id)) return '配置包含無法辨識的角色。';
    if (!Number.isInteger(count) || count < 0 || count > MAX_PLAYERS) return '角色數量須為有效的非負整數。';
    if (ROLES[id].unique && count > 1) return `${ROLES[id].name}最多配置 1 張。`;
  }
  const total = countRoles(roles);
  if (total < MIN_PLAYERS || total > MAX_PLAYERS) return `請配置 ${MIN_PLAYERS}–${MAX_PLAYERS} 張身分牌。`;
  const wolves = Object.entries(roles).reduce((sum, [role, count]) => sum + (isWolfRole(role) ? count : 0), 0);
  if (wolves === 0) return '至少需要 1 張狼人陣營牌。';
  if (wolves >= total - wolves) return '狼人須少於村民陣營。';
  return '';
}

export function roleCounts(playerCount, mode = 'basic', customRoles = null) {
  const lineup = mode === 'custom' ? customRoles : MODES[mode].roles;
  if (lineup) return lineup;
  if (mode === 'advanced') {
    const wolf = playerCount === MODES.advanced.maximum ? 3 : 2;
    return { wolf, seer: 1, witch: 1, hunter: 1, villager: playerCount - wolf - 3 };
  }
  const wolf = playerCount >= 7 ? 2 : 1;
  const guard = playerCount >= 5 ? 1 : 0;
  return { wolf, seer: 1, guard, villager: playerCount - wolf - guard - 1 };
}
