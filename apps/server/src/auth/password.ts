import { hash, verify } from '@node-rs/argon2';

/** OWASP-recommended minimum for argon2id: 19 MiB of memory, 2 iterations, 1 lane. */
const OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 256;

export const hashPassword = (password: string): Promise<string> => hash(password, OPTIONS);

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;

/**
 * A valid hash nobody knows the password of. Verifying against it when the user does not exist
 * makes "unknown user" take as long as "wrong password", so login timing does not reveal names.
 */
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword('this-is-not-a-real-password');
  return dummy;
}
