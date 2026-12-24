import { prisma } from '../config/prisma.js';
import { AREAS, RECORDS } from '../logic/history.js';

const PAGE = 100;

/**
 * Pass the transaction client as `db` when the entry belongs to a larger change.
 * `changes` is [{ label, from, to }], from changesOf.
 */
export const logActivity = ({ userId, action, summary, details, changes, entityId, allowedBy }, db = prisma) =>
  db.activityLog.create({
    data: { user_id: userId, action, summary, details: changes ? { ...details, changes } : details, entity_id: entityId, allowed_by: allowedBy },
  });

/** For an edit: nothing is written when nothing was changed. `by` is { actor, allowedBy }. */
export const logEdit = async ({ actor, allowedBy }, entry, db) => {
  if (entry.changes.length) await logActivity({ ...entry, userId: actor.id, allowedBy }, db);
};

/** Newest first, 100 at a time. `before` is the id of the last entry already shown. */
export const listActivity = async ({ area, userId, from, to, record, recordId, before }) => {
  const actions = record ? RECORDS[record] : area && AREAS[area];
  const rows = await prisma.activityLog.findMany({
    where: {
      ...(actions && { action: { in: actions } }),
      ...(record && { entity_id: recordId }),
      ...(userId && { OR: [{ user_id: userId }, { allowed_by: userId }] }),
      ...(before && { id: { lt: before } }),
      at: {
        ...(from && { gte: new Date(`${from}T00:00:00+05:30`) }),
        ...(to && { lt: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000) }),
      },
    },
    orderBy: { id: 'desc' },
    take: PAGE + 1,
    include: { user: { select: { name: true } }, allower: { select: { name: true } } },
  });
  return {
    more: rows.length > PAGE,
    entries: rows.slice(0, PAGE).map((r) => ({
      id: r.id,
      at: r.at,
      action: r.action,
      summary: r.summary,
      changes: r.details?.changes ?? [],
      user: r.user.name,
      allowedBy: r.allower?.name ?? null,
    })),
  };
};
