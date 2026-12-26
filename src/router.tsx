/**
 * 零依赖 hash 路由（自研，避免引入 react-router）。
 * 路由形如 #/tools/json-format、#/cyberchef、#/knowledge/3、#/tasks?view=calendar。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface RouteState {
  path: string;
  segments: string[];
  params: URLSearchParams;
}

interface RouterValue {
  route: RouteState;
  navigate: (path: string) => void;
}

const RouterContext = createContext<RouterValue>({
  route: { path: '/', segments: [], params: new URLSearchParams() },
  navigate: () => {},
});

export function RouterProvider({ children }: { children: ReactNode }) {
  const [hash, setHash] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const route = useMemo<RouteState>(() => {
    const raw = hash.slice(1) || '/';
    const [path, query = ''] = raw.split('?');
    return { path, segments: path.split('/').filter(Boolean), params: new URLSearchParams(query) };
  }, [hash]);
  const navigate = useCallback((path: string) => {
    window.location.hash = path.startsWith('#') ? path : `#${path}`;
  }, []);
  return <RouterContext.Provider value={{ route, navigate }}>{children}</RouterContext.Provider>;
}

export const useRouter = () => useContext(RouterContext);
