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

/** The person's photo, or the first letter of their name until there is one. The class sets its size. */
export function face(className: string, name: string, photo?: string | null): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `avatar face ${className}`;
  span.setAttribute('aria-hidden', 'true');
  const initial = name.trim().charAt(0).toUpperCase();
  if (initial) span.textContent = initial;
  else {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    const use = document.createElementNS(SVG, 'use');
    use.setAttribute('href', '#icon-person');
    svg.append(use);
    span.append(svg);
  }
  if (photo) showPhoto(span, photo, 'profile');
  return span;
}
