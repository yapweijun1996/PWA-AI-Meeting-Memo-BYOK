// Pomelo App Contract v1 constants. No side effects: safe to import from domain code.
export const POMELO_APP_ID = "meeting-memo";
const env = (import.meta.env ?? {}) as Record<string, string | boolean | undefined>;
export const POMELO_ISSUER = String(env.VITE_POMELO_ISSUER || "https://app.pomelostem.com").replace(/\/+$/, "");
export const POMELO_GATEWAY = String(env.VITE_POMELO_GATEWAY || "https://gateway.pomelostem.com/v1").replace(/\/+$/, "");
/** Development/test switch: a local stand-in for Pomelo sign-in. Never enabled in a production build. */
export const POMELO_MOCK = env.VITE_POMELO_MOCK === "1" && env.PROD !== true;
/** Production builds keep sign-in closed until Pomelo app OAuth (TK-1225) is live; build with VITE_POMELO_SIGNIN=1 to open it. */
export const POMELO_SIGNIN_OPEN = POMELO_MOCK || env.VITE_POMELO_SIGNIN === "1" || env.PROD !== true;
export const POMELO_SCOPES = ["pomelo.read", "pomelo.tickets.write"];
export const pomeloTopUpUrl = () => `${POMELO_ISSUER}/app/ai/credit`;
/** Every AI route goes through the Pomelo AI Gateway, whichever model family was chosen. */
export const gatewayUrl = (path: string) => `${POMELO_GATEWAY}${path.startsWith("/") ? path : `/${path}`}`;

