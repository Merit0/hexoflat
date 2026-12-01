import type { RouteRecordRaw } from 'vue-router';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import { TREASURE_SEEKER_MAP_KEY } from '@hexoflat/engine/registry/quest-map-key';

const LoginPage = () => import('@/a-game-scenes/login-scene/components/login-view.vue');
const HexWorldMap = () => import('@/a-game-scenes/map-scene/components/hex-world-map.vue');
const DevBattlefieldPage = import.meta.env.DEV
  ? () => import('@/a-game-scenes/battle-scene/components/dev-battlefield-page.vue')
  : null;

export const ROUTES = {
  LOGIN: 'login',
  REGISTER: 'register',
  WORLD: 'world',
  QUEST_MAP: 'quest-map',
  BATTLE: 'battle',
  DEV_BATTLEFIELD: 'dev-battlefield',
} as const;

const DEV_ROUTES: RouteRecordRaw[] =
  import.meta.env.DEV && DevBattlefieldPage
    ? [
        {
          path: '/dev/battlefield',
          name: ROUTES.DEV_BATTLEFIELD,
          component: DevBattlefieldPage,
          meta: { requiresAuth: false },
        },
      ]
    : [];

export const routeTable: RouteRecordRaw[] = [
  {
    path: '/',
    redirect: '/login',
  },
  {
    path: '/login',
    name: ROUTES.LOGIN,
    component: LoginPage,
    meta: { requiresAuth: false },
  },
  {
    path: '/register',
    name: ROUTES.REGISTER,
    redirect: { name: ROUTES.LOGIN, query: { mode: 'new' } },
    meta: { requiresAuth: false },
  },
  {
    path: `/world/${TREASURE_SEEKER_MAP_KEY}`,
    name: ROUTES.QUEST_MAP,
    component: HexWorldMap,
    meta: { requiresAuth: true },
  },
  {
    path: '/world/:locationKey?',
    name: ROUTES.WORLD,
    component: HexWorldMap,
    props: (route) => ({
      locationKey: (route.params.locationKey as string | undefined) || CAMP_LOCATION,
    }),
    meta: { requiresAuth: true },
  },
  ...DEV_ROUTES,
  {
    path: '/:pathMatch(.*)*',
    redirect: { name: ROUTES.LOGIN },
  },
];
