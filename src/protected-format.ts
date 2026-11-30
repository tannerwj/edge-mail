export const protectedSubject = "Password-protected message";
export const protectedDraftBody = "This message is protected with a password.";
export const protectedIdPattern = /^[a-f0-9]{64}$/;
export const protectedDay = 86400000;
export const protectedLifetimes = [1, 7, 30] as const;
export const protectedLimit = 65536;
export type ProtectedPayload = { version: 1; salt: string; nonce: string; ciphertext: string };
