import { NativeModule, requireOptionalNativeModule } from 'expo';

export type SignerApp = { package: string; label: string };

/** What a signer app answers: `rejected`, or the result (and a signed event for sign_event). */
export type SignerAnswer = { rejected?: boolean; result?: string; signature?: string; event?: string; package?: string };

declare class FujinNostrModule extends NativeModule {
  /** Checks an event's id (SHA-256 of `serialized`) and its Schnorr signature with libsecp256k1. */
  verifyEvent(serialized: string, id: string, pubkey: string, sig: string): boolean;
  /** Signer apps on this phone (NIP-55). */
  signerApps(): SignerApp[];
  /** The signer app offers this request type (its content provider exists), e.g. pay_invoice (Kinko). */
  signerSupports(pkg: string, type: string): boolean;
  /** Background request (content provider); null when the user has to decide in the signer app first. */
  signerQuery(pkg: string, type: string, content: string, pubkey: string | null, currentUser: string | null): Promise<SignerAnswer | null>;
  /** Opens the signer's approval screen (get_public_key is the login). */
  signerIntent(pkg: string, type: string, content: string, extras: Record<string, string>): Promise<SignerAnswer>;
}

/** Null where the native module is missing (iOS, web, Expo Go). */
export const FujinNostr = requireOptionalNativeModule<FujinNostrModule>('FujinNostr');
