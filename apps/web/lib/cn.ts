import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * tailwind-merge must know Fieldbook's custom type scale (app/globals.css). Without this it read
 * `text-body` (a size) and `text-on-accent` (a colour) as the same group and dropped the colour,
 * which left primary buttons with dark text on teal (caught by axe, Dec 10, 2026).
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['caption', 'dense', 'body', 'title', 'page', 'count'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
