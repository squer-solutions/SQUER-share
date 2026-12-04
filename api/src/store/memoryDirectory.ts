import type { GuestDirectory } from '../domain/ports.js';

/** In-memory guest accounts for tests and local development. */
export class MemoryDirectory implements GuestDirectory {
  readonly emails = new Set<string>();
  /** When set, every call fails like an unreachable directory. */
  failWith: Error | undefined;

  async ensureGuest(email: string): Promise<'existing' | 'created'> {
    if (this.failWith) throw this.failWith;
    const key = email.toLowerCase();
    if (this.emails.has(key)) return 'existing';
    this.emails.add(key);
    return 'created';
  }
}
