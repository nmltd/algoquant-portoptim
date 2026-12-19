import type {ComponentType} from 'react';
import {Home} from './pages/Home';
import {MarkowitzBasic} from './pages/MarkowitzBasic';
import {MarkowitzRunning} from './pages/MarkowitzRunning';
import {MarkowitzSocp} from './pages/MarkowitzSocp';

// Each path also needs a route in App.java, which serves index.html for it.
const routes: Record<string, ComponentType> = {
  '/': Home,
  '/markowitz/basic': MarkowitzBasic,
  '/markowitz/running': MarkowitzRunning,
  '/markowitz/socp': MarkowitzSocp
};

export function pageFor(pathname: string): ComponentType {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  return routes[path] ?? Home;
}
