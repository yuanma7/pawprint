import { showPhoto } from './photos';

const SVG = 'http://www.w3.org/2000/svg';

/** A dog's photo, or a paw until there is one. The class sets its size. */
export function avatar(className: string, photo?: string | null): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `avatar ${className}`;
  span.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', '#icon-paw');
  svg.append(use);
  span.append(svg);
  if (photo) showPhoto(span, photo);
  return span;
}
