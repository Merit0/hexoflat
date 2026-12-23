import type { RouteRecordRaw } from 'vue-router';

const LoginPage = () => import('@/a-game-scenes/login-scene/components/login-view.vue');
const GameEntry = () => import('@/a-game-scenes/map-scene/components/game-entry.vue');

export const ROUTES = {
  LOGIN: 'login',
  REGISTER: 'register',
  WORLD: 'world',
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
