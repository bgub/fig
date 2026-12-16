import type { HostIntrinsicElements } from "@bgub/fig-dom";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export type { ClassValue };

export type ElementProps<K extends keyof HostIntrinsicElements> = {
  [
    P in keyof HostIntrinsicElements[K] as P extends `on${string}` ? never : P
  ]: HostIntrinsicElements[K][P];
};

/**
 * Merges conditional class names and resolves Tailwind utility conflicts so
 * caller-supplied overrides win predictably (shadcn/ui's `cn`).
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
