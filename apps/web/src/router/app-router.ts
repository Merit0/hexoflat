import type { Router } from 'vue-router';

let installed: Router | null = null;

export function installAppRouter(router: Router): void {
  installed = router;
}

export function appRouter(): Router {
  if (!installed) throw new Error('The app router is not installed');
  return installed;
}
