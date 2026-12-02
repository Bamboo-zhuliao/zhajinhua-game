import { ZhajinhuaEngine } from './engine.js';
import { evaluateHand } from './evaluator.js';
import { PlayerAction } from './types.js';

export interface AIProfile {
  id: string;
  name: string;
  title: string;
  styleDesc: string;
  avatarKey: string;
  color: string;
  traits: {
    blindProb: number;
    bluffProb: number;
    aggression: number;
    tightness: number;
    compareBoldness: number;
  };
  lines: {
    blind: string[];
    look: string[];
    call: string[];
    raise: string[];
    fold: string[];
    compare: string[];
    win: string[];
  };
}

export const BUILTIN_AI_PROFILES: AIProfile[] = [
  {
    id: 'ai_zhou',
    name: '老周',
    title: '沉稳老炮',
    styleDesc: '极少虚张声势，拿好牌稳步加码，牌差果断止损。',
    avatarKey: 'ai_zhou',
    color: '#10b981',
    traits: { blindProb: 0.25, bluffProb: 0.08, aggression: 0.42, tightness: 0.68, compareBoldness: 0.55 },
    lines: {
      blind: ['先闷一手看看风向', '不急，先跟着'],
      look: ['我先瞧一眼底牌', '看下牌再说'],
      call: ['这手还能跟', '稳着来，跟注'],
      raise: ['牌不错，加点码', '这局我有点底气'],
      fold: ['牌面不行，撤了', '留得青山在'],
      compare: ['来，亮牌比一下', '别藏着了，开牌'],
      win: ['姜还是老的辣！', '承让承让～'],
    },
  },
  {
    id: 'ai_huo',
    name: '阿火',
    title: '闷牌狂魔',
    styleDesc: '热衷全程闷牌猛冲，用气势逼退看牌的对手。',
    avatarKey: 'ai_huo',
    color: '#f97316',
    traits: { blindProb: 0.78, bluffProb: 0.28, aggression: 0.78, tightness: 0.30, compareBoldness: 0.72 },
    lines: {
      blind: ['闷到底！怕什么', '闭眼跟，就赌气势！'],
      look: ['行吧，看一眼', '让我看看是不是豹子'],
      call: ['跟！谁怂谁输', '小意思，继续'],
      raise: ['直接加注，敢跟吗？', '火力全开！'],
      fold: ['晦气，下把赢回来', '这次算你狠'],
      compare: ['别磨蹭，直接比！', '是骡子是马牵出来'],
      win: ['哈哈！闷牌才是王道！', '收米收米！'],
    },
  },
  {
    id: 'ai_fox',
    name: '狐狸姐',
    title: '心理博弈',
    styleDesc: '擅长节奏变化与精准诈唬，拿到大牌也爱扮猪吃虎。',
    avatarKey: 'ai_fox',
    color: '#ec4899',
    traits: { blindProb: 0.45, bluffProb: 0.38, aggression: 0.65, tightness: 0.46, compareBoldness: 0.62 },
    lines: {
      blind: ['猜猜我是什么牌？', '先陪你们玩一轮'],
      look: ['嗯…有点意思哦', '让我看看运气如何'],
      call: ['跟一手，不急嘛', '这池子越来越香了'],
      raise: ['加点筹码才刺激呀', '你确定要跟吗？'],
      fold: ['这局让给你啦', '不陪你疯咯'],
      compare: ['让我拆穿你的演技', '来比比谁心虚'],
      win: ['演得不错吧？谢谢老板', '筹码归我啦～'],
    },
  },
  {
    id: 'ai_lin',
    name: '林博士',
    title: '概率大师',
    styleDesc: '严格计算牌型胜率与底池赔率，极度理智冷静。',
    avatarKey: 'ai_lin',
    color: '#38bdf8',
    traits: { blindProb: 0.32, bluffProb: 0.14, aggression: 0.52, tightness: 0.60, compareBoldness: 0.60 },
    lines: {
      blind: ['按期望值先闷一轮', '样本不足，先跟'],
      look: ['获取信息，计算胜率', '看牌评估 EV'],
      call: ['赔率合适，跟注', '数学上值得跟'],
      raise: ['当前胜率领先，加注', '扩大底池收益'],
      fold: ['负期望，果断弃牌', '概率不支持继续'],
      compare: ['检验假设的时候到了', '比牌收敛结果'],
      win: ['一切都在计算之中', '概率不会说谎'],
    },
  },
  {
    id: 'ai_qi',
    name: '小七',
    title: '气氛担当',
    styleDesc: '牌风随性洒脱，喜欢凑热闹和戏剧性比牌。',
    avatarKey: 'ai_qi',
    color: '#a855f7',
    traits: { blindProb: 0.52, bluffProb: 0.24, aggression: 0.58, tightness: 0.36, compareBoldness: 0.78 },
    lines: {
      blind: ['我也来凑个热闹！', '盲跟一波图开心'],
      look: ['哇，让我瞄一眼', '千万别是散牌呀'],
      call: ['跟着大部队走', '走起走起！'],
      raise: ['冲呀！搞大一点', '感觉要翻盘了！'],
      fold: ['溜了溜了～', '这牌太惨不忍睹'],
      compare: ['来来来，咱俩碰一碰！', '刺激！开牌看个究竟'],
      win: ['耶！运气爆棚啦！', '今晚我请客～'],
    },
  },
];

export function pickRandomAILine(
  profile: AIProfile,
  category: keyof AIProfile['lines'],
  rng: () => number = Math.random,
): string {
  const pool = profile.lines[category];
  if (!pool || pool.length === 0) return '';
  return pool[Math.floor(rng() * pool.length)];
}

export function decideAIAction(
  engine: ZhajinhuaEngine,
  aiPlayerId: string,
  profile: AIProfile,
  rng: () => number = Math.random,
): PlayerAction {
  const player = engine.getPlayer(aiPlayerId);
  const avail = engine.getAvailableActions(aiPlayerId);
  const rules = engine.getRules();
  const state = engine.getPublicStateForViewer(aiPlayerId);
  const t = profile.traits;

  if (!player) {
    return { type: 'fold' };
  }

  // Decide whether to stay blind or look first
  if (!player.seen && avail.canLook) {
    const stayBlindChance = t.blindProb * Math.pow(0.82, Math.max(0, state.round - 1));
    const potPressure = avail.callCost > player.chips * 0.2 ? 0.45 : 1;
    if (rng() < stayBlindChance * potPressure && state.round <= 5) {
      if (avail.canCompare && state.round >= rules.minCompareRound && rng() < 0.28) {
        const targetId = avail.compareTargetIds[Math.floor(rng() * avail.compareTargetIds.length)];
        return { type: 'compare', targetId };
      }
      if (avail.canRaise && rng() < t.aggression * 0.32) {
        const idx = avail.raiseOptions.length > 1 && rng() < 0.4 ? 1 : 0;
        return { type: 'raise', newUnit: avail.raiseOptions[idx] };
      }
      if (avail.canCall) {
        return { type: 'call' };
      }
      if (avail.canAllInCompare) {
        return rng() < 0.35 ? { type: 'all_in_compare' } : { type: 'fold' };
      }
    }
    return { type: 'look' };
  }

  const ev = evaluateHand(player.cards, rules);
  const isBluffing = rng() < t.bluffProb && state.round <= 6;
  const effectiveStrength = isBluffing ? Math.min(0.88, ev.strength + 0.42) : ev.strength;
  const foldThreshold = 0.22 + t.tightness * 0.16 + Math.min(0.14, (state.round - 1) * 0.02);

  if (avail.canAllInCompare) {
    return effectiveStrength >= 0.42 ? { type: 'all_in_compare' } : { type: 'fold' };
  }

  // Strong hand
  if (effectiveStrength >= 0.72) {
    if (avail.canCompare && avail.compareTargetIds.length === 1 && rng() < 0.32) {
      return { type: 'compare', targetId: avail.compareTargetIds[0] };
    }
    if (avail.canRaise && rng() < t.aggression * 0.75) {
      const idx = effectiveStrength > 0.85 && avail.raiseOptions.length > 1 ? 1 : 0;
      return { type: 'raise', newUnit: avail.raiseOptions[idx] };
    }
    if (avail.canCall) return { type: 'call' };
  }

  // Medium hand
  if (effectiveStrength >= foldThreshold) {
    if (avail.canCompare && rng() < t.compareBoldness * 0.38) {
      const targetId = avail.compareTargetIds[Math.floor(rng() * avail.compareTargetIds.length)];
      return { type: 'compare', targetId };
    }
    if (
      avail.canRaise &&
      rng() < t.aggression * 0.22 &&
      state.currentUnit < state.maxUnit * 0.5
    ) {
      return { type: 'raise', newUnit: avail.raiseOptions[0] };
    }
    if (avail.canCall) return { type: 'call' };
  }

  // Weak hand: occasional cheap compare when heads-up, otherwise fold
  if (
    avail.canCompare &&
    avail.compareTargetIds.length === 1 &&
    avail.compareCost <= state.pot * 0.25 &&
    rng() < 0.2
  ) {
    return { type: 'compare', targetId: avail.compareTargetIds[0] };
  }

  return { type: 'fold' };
}
