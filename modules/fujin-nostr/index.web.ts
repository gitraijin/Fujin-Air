/** No native helpers on the web. */
export const FujinNostr = null;
export type SignerApp = { package: string; label: string };
export type SignerAnswer = { rejected?: boolean; result?: string; signature?: string; event?: string; package?: string };
