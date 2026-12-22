export const ROUTES = {
  LOGIN: 'login',
  WORLD: 'world',
} as const;

export type RouteName = (typeof ROUTES)[keyof typeof ROUTES];
