import type { RegisteredPoint } from '../core';
import type { User } from './user-store';

/**
 * A "route" is a point group shown on one UI page. Until pages have their own config,
 * a route id is simply the group id of the points on it.
 *
 * - Admins see everything.
 * - Other users see points whose group is one of their routes.
 * - Ungrouped points are visible to admins only.
 */
export function canSeePoint(user: User, point: RegisteredPoint): boolean {
  if (user.isAdmin) return true;
  const group = point.config.group?.toLowerCase();
  return group !== undefined && user.routes.includes(group);
}

/** Writing needs the explicit write permission (admins do not get it for free) and visibility of the point. */
export function canWritePoint(user: User, point: RegisteredPoint): boolean {
  return user.canWrite && canSeePoint(user, point);
}

/** Socket.IO rooms a user's connection belongs to. */
export function roomsFor(user: User): string[] {
  const rooms = [`user:${String(user.id)}`];
  if (user.isAdmin) rooms.push('all');
  else rooms.push(...user.routes.map((route) => `group:${route}`));
  return rooms;
}

/** Rooms that must receive an event about this point. */
export function roomsForPoint(point: RegisteredPoint | undefined): string[] {
  const rooms = ['all'];
  const group = point?.config.group?.toLowerCase();
  if (group !== undefined) rooms.push(`group:${group}`);
  return rooms;
}

/** Changes whenever a user's permissions change, used to re-connect live sockets with new rooms. */
export const permissionKey = (user: User): string =>
  JSON.stringify([user.isAdmin, user.canWrite, [...user.routes].sort(), user.disabled]);
