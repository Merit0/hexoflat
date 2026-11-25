import { createRouter, createWebHistory } from 'vue-router';
import { useUserStore } from '@/stores/user-store';
import { ROUTES, routeTable } from './route-table';

export { ROUTES };

const router = createRouter({
  history: createWebHistory(),
  routes: routeTable,
});

router.beforeEach((to) => {
  const userStore = useUserStore();

  if (to.meta.requiresAuth && !userStore.isUserLoggedIn) {
    return { name: ROUTES.LOGIN };
  }

  return true;
});

export default router;
