import type { RouteRecordRaw } from 'vue-router';
import { TREASURE_SEEKER_MAP_KEY } from '@hexoflat/engine/registry/quest-map-key';

const LoginPage = () => import('@/a-game-scenes/login-scene/components/login-view.vue');
const GameEntry = () => import('@/a-game-scenes/map-scene/components/game-entry.vue');

export const ROUTES = {
  LOGIN: 'login',
  REGISTER: 'register',
  WORLD: 'world',
  QUEST_MAP: 'quest-map',
} as const;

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
    component: GameEntry,
    meta: { requiresAuth: true },
  },
  {
    path: '/world/:locationKey?',
    name: ROUTES.WORLD,
    component: GameEntry,
    props: (route) => ({ locationKey: route.params.locationKey }),
    meta: { requiresAuth: true },
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: { name: ROUTES.LOGIN },
  },
];
