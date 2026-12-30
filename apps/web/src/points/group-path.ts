/** URL segment for points that have no group. */
export const UNGROUPED = '_other';

export const groupPath = (groupId: string | undefined): string =>
  `/groups/${encodeURIComponent(groupId ?? UNGROUPED)}`;
