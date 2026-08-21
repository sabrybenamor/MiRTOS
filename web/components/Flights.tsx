"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { FLIGHTS, type Flight } from "@/lib/data";

/* ---------------------------------------------------------------------------
 * Words do not appear in a stack — they travel there. Every register cell,
 * stack word and TCB field registers its DOM node under a key; when the step
 * advances, each word that moved gets a ghost animated from the source rect to
 * the destination rect. It is the same eight-word transfer the core performs,
 * drawn at human speed.
 * ------------------------------------------------------------------------- */

type Registry = {
  bind: (key: string) => (el: HTMLElement | null) => void;
  get: (key: string) => HTMLElement | undefined;
};

const Ctx = createContext<Registry | null>(null);

export function useNode(key: string) {
  const reg = useContext(Ctx);
  return reg ? reg.bind(key) : undefined;
}

/* the SP rail needs to find a stack row on screen to line itself up with */
export function useNodeLookup() {
  const reg = useContext(Ctx);
  return reg ? reg.get : () => undefined;
}

const DURATION = 620;
const STAGGER = 46;

export function FlightProvider({
  step,
  direction,
  children,
}: {
  step: number;
  direction: number;
  children: ReactNode;
}) {
  const nodes = useRef(new Map<string, HTMLElement>());
  const layer = useRef<HTMLDivElement | null>(null);
  const binders = useRef(new Map<string, (el: HTMLElement | null) => void>());

  const bind = useCallback((key: string) => {
    let fn = binders.current.get(key);
    if (!fn) {
      fn = (el: HTMLElement | null) => {
        if (el) nodes.current.set(key, el);
        else nodes.current.delete(key);
      };
      binders.current.set(key, fn);
    }
    return fn;
  }, []);

  useEffect(() => {
    if (direction <= 0) return;
    const flights: Flight[] | undefined = FLIGHTS[step];
    if (!flights || !layer.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const host = layer.current;
    const running: Animation[] = [];

    flights.forEach((f, i) => {
      const from = nodes.current.get(f.from);
      const to = nodes.current.get(f.to);
      if (!from || !to) return;

      const a = from.getBoundingClientRect();
      const b = to.getBoundingClientRect();
      /* both ends off-screen: the flight would be invisible anyway */
      const vh = window.innerHeight;
      if ((a.bottom < 0 || a.top > vh) && (b.bottom < 0 || b.top > vh)) return;

      const ghost = document.createElement("div");
      ghost.className = "ghost " + f.hue;
      ghost.textContent = f.text;
      host.appendChild(ghost);

      const g = ghost.getBoundingClientRect();
      const x0 = a.right - g.width - 4;
      const y0 = a.top + (a.height - g.height) / 2;
      const x1 = b.right - g.width - 4;
      const y1 = b.top + (b.height - g.height) / 2;
      /* a shallow arc reads as a transfer rather than a slide */
      const lift = Math.min(38, Math.abs(y1 - y0) * 0.18 + 12);

      const anim = ghost.animate(
        [
          { transform: `translate(${x0}px, ${y0}px) scale(0.9)`, opacity: 0 },
          {
            transform: `translate(${(x0 + x1) / 2}px, ${(y0 + y1) / 2 - lift}px) scale(1)`,
            opacity: 1,
            offset: 0.45,
          },
          { transform: `translate(${x1}px, ${y1}px) scale(0.94)`, opacity: 0 },
        ],
        {
          duration: DURATION,
          delay: i * STAGGER,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "both",
        }
      );
      anim.onfinish = () => ghost.remove();
      running.push(anim);
    });

    return () => {
      running.forEach((a) => a.cancel());
      while (host.firstChild) host.removeChild(host.firstChild);
    };
  }, [step, direction]);

  const get = useCallback((key: string) => nodes.current.get(key), []);

  return (
    <Ctx.Provider value={{ bind, get }}>
      {children}
      <div className="flights" ref={layer} aria-hidden="true" />
    </Ctx.Provider>
  );
}
