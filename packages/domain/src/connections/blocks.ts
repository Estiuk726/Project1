import { DomainError } from '../accounts/errors';
import type { AccountView } from '../ports/user-repository';
import type { ConnectionDeps } from './requests';

/**
 * PRD 10.4: immediate and mutual in effect. Neither side sees the other in discovery, pending
 * requests are cancelled, the connection and conversation close. The blocked user is not told.
 */
export async function blockUser(
  deps: Pick<ConnectionDeps, 'connections' | 'clock'>,
  account: AccountView,
  userId: string,
): Promise<void> {
  if (userId === account.id) throw new DomainError('RULE_VIOLATION', 'You cannot block yourself.');
  if (!(await deps.connections.getInteractionUser(userId))) {
    throw new DomainError('NOT_FOUND', 'User not found.');
  }
  await deps.connections.block(account.id, userId, deps.clock.now());
}

/** Unblocking does not restore requests or the connection; either side may say hi again. */
export async function unblockUser(
  deps: Pick<ConnectionDeps, 'connections'>,
  account: AccountView,
  userId: string,
): Promise<void> {
  if (!(await deps.connections.unblock(account.id, userId))) {
    throw new DomainError('NOT_FOUND', 'That user is not blocked.');
  }
}

export function listBlockedUsers(deps: Pick<ConnectionDeps, 'connections'>, account: AccountView) {
  return deps.connections.listBlocked(account.id);
}
