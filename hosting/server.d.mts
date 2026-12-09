import type { Server } from "node:http";

export function cacheControl(path: string): string;
export function resolvePath(urlPath: string): { file: string; path: string } | null;
export const server: Server;
