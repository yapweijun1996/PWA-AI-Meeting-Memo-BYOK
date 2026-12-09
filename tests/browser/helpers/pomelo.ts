// Browser tests start signed in to Pomelo (see playwright.config.ts storageState); AI calls go to the Pomelo gateway.
export const POMELO_TEST_TOKEN = "e2e-pomelo-token";
export const POMELO_BEARER = `Bearer ${POMELO_TEST_TOKEN}`;
export const GATEWAY = "https://gateway.pomelostem.com/v1";
/** Use in a describe block or file to run signed out of Pomelo. */
export const SIGNED_OUT = { cookies: [], origins: [] };
