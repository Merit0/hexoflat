export const ROUTES = {
  BATTLE: 'battle',
  LOGIN: 'login',
  QUEST_MAP: 'quest-map',
  WORLD: 'world',
} as const;

export type RouteName = (typeof ROUTES)[keyof typeof ROUTES];
