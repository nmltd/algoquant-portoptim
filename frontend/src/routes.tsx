import type {ComponentType} from 'react';
import {Home} from './pages/Home';
import {MarkowitzBasic} from './pages/MarkowitzBasic';

// Each path also needs a route in App.java, which serves index.html for it.
const routes: Record<string, ComponentType> = {
  '/': Home,
  '/markowitz/basic': MarkowitzBasic
};

export function pageFor(pathname: string): ComponentType {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  return routes[path] ?? Home;
}
