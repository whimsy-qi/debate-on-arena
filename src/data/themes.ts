import type { ArenaThemeId } from '../types/debate';

export interface ArenaThemeMeta {
  id: ArenaThemeId;
  name: string;
  enName: string;
  badge: string;
  description: string;
  bestFor: string;
  startActionText: string;
  critVerb: string;
  crackVerb: string;
  previewSwatches: [string, string, string, string];
}

export const ARENA_THEMES: Record<ArenaThemeId, ArenaThemeMeta> = {
  studio: {
    id: 'studio',
    name: '复古演播室',
    enName: 'ON AIR STUDIO',
    badge: '复古广电 · 直播对峙',
    description: '70 年代电视演播厅质感：棚顶暖白格栅灯、焦糖橙与广电绿撞色、实时直播导播台与 ON AIR 红灯。',
    bestFor: '热点交锋 / 综艺拉票',
    startActionText: 'ON AIR · 切入直播开辩',
    critVerb: '高能跑票',
    crackVerb: '导播暴击·破防',
    previewSwatches: ['#1E2229', '#E66A25', '#27874D', '#2A5CAA'],
  },
  roundtable: {
    id: 'roundtable',
    name: '圆桌洽谈',
    enName: 'ROUNDTABLE',
    badge: '极简白棚 · 砖红圆环',
    description: '纯白美术馆无影棚与标志性砖红色大圆环，4 席围绕圆桌松弛对谈，在克制留白中见招拆招。',
    bestFor: '生活热搜 / 观点碰撞',
    startActionText: '围桌落座 · 开始交锋',
    critVerb: '全场转票',
    crackVerb: '当桌破防',
    previewSwatches: ['#F6F5F2', '#C64739', '#3B82C4', '#242424'],
  },
  parliament: {
    id: 'parliament',
    name: '黑金议会厅',
    enName: 'GRAND COUNCIL',
    badge: '电影长桌 · 圣殿光束',
    description: '深胡桃木议事长桌与倾泻而下的暖金色门廊光束，复古黄铜细线与衬线大字，自带殿堂级思辨压迫感。',
    bestFor: '深度思辨 / 价值终局',
    startActionText: '大门合拢 · 敲槌开议',
    critVerb: '席位倒戈',
    crackVerb: '论据崩解',
    previewSwatches: ['#120D0A', '#B64638', '#4F728E', '#D5B06C'],
  },
};

export const ARENA_THEME_LIST: ArenaThemeMeta[] = [
  ARENA_THEMES.studio,
  ARENA_THEMES.roundtable,
  ARENA_THEMES.parliament,
];
