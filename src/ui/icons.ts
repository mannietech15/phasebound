import type { PowerKind } from "../characters";
import type { WeaponId } from "../weapons";

/**
 * Icons drawn as SVG paths, made for this game. Line icons sit in a 24×24 box and are drawn
 * with a stroke; gun silhouettes sit in a 64×20 box and are filled.
 */

const SVG = "http://www.w3.org/2000/svg";

export const LINE_ICONS = {
  fire: "M12 2v5M12 17v5M2 12h5M17 12h5M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
  jump: "M5 15l7-7l7 7M5 20l7-7l7 7",
  chute: "M3 11a9 6 0 0 1 18 0M3 11l9 9l9-9M8.5 11l3.5 9l3.5-9",
  /** A low car from the side. */
  drive: "M2 16v-3l3.5-1.2L9 8h6l4.5 3.8l2.5.7V16h-1.5M7.5 16h9M2 16h1.5M5.5 14a2 2 0 1 0 0 4a2 2 0 1 0 0-4M18.5 14a2 2 0 1 0 0 4a2 2 0 1 0 0-4",
  /** Out through a door. */
  exit: "M14 4h5v16h-5M10 8l-4 4l4 4M6 12h10",
} as const;

export const POWER_ICONS: Record<PowerKind, string> = {
  dash: "M4 6l6 6l-6 6M12 6l6 6l-6 6",
  wall: "M3 20h18M5 20V9M10 20V6M14 20V6M19 20V9",
  nova: "M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19",
  heal: "M12 5v14M5 12h14",
};

/** Side views, muzzle to the right. */
export const WEAPON_SILHOUETTES: Record<WeaponId, string> = {
  talon: "M2 7h10v6H2zM12 6h22v6H12zM34 8h22v2H34zM34 6.5h12v5H34zM24 12h5l2 6h-5zM14 12h4l-1 5h-4zM18 3h10v2.5H18z",
  hornet: "M3 7h9v1.2H3zM3 10h9v1.2H3zM3 7h1.5v4.2H3zM12 5.5h20v6H12zM32 7.5h8v2.5h-8zM22 11.5h3.5v8H22zM14 11.5h4l-1 5h-4zM28 11.5h2.5v4H28zM18 3.5h5v2h-5z",
  breaker: "M2 7h14v6L2 15zM16 6h14v6H16zM30 6.5h30V9H30zM30 9.5h24v2H30zM36 9h10v3.5H36zM18 12h4l-1.5 5h-4z",
  longwatch: "M2 6.5h12v7H2zM5 5h8v1.5H5zM14 6.5h20V12H14zM34 8h28v1.8H34zM34 6.5h14v5H34zM17 2.5h16v3H17zM24 12h4v4h-4zM16 12h4l-1 5h-4z",
  lynx: "M20 5h20v4.5H20zM21 9.5h16V12H21zM22 12h5l-2 7h-5z",
};

/** A stroked line icon (24×24). */
export function lineIcon(path: string): SVGSVGElement {
  return svg(path, "0 0 24 24", "line");
}

/** A filled gun silhouette (64×20). */
export function gunIcon(id: WeaponId): SVGSVGElement {
  return svg(WEAPON_SILHOUETTES[id], "0 0 64 20", "gun");
}

function svg(path: string, viewBox: string, className: string): SVGSVGElement {
  const root = document.createElementNS(SVG, "svg");
  root.setAttribute("viewBox", viewBox);
  root.setAttribute("aria-hidden", "true");
  root.classList.add(className);
  const p = document.createElementNS(SVG, "path");
  p.setAttribute("d", path);
  root.append(p);
  return root;
}
