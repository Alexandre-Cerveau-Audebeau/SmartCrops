import { useLayoutEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

interface Props {
  /** Told where the router stands, and how to move it, each time it moves. */
  onRoute: (pathname: string, go: (to: string | number) => void) => void;
}

/**
 * SMA-432 — mounted under the page harness's router: it tells the harness the
 * route the page stands at, as the router itself says it, and hands it the
 * router's own `navigate`. A link followed moves the route, a button pressed
 * does not: what « a click on the row opens the garden, a click on the pencil
 * does not » is read from. Its own file: the harness is a script, this is a
 * component.
 */
export default function RouteProbe({ onRoute }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  useLayoutEffect(() => {
    onRoute(location.pathname, (to) => (typeof to === 'number' ? navigate(to) : navigate(to)));
  }, [location, navigate, onRoute]);
  return null;
}
