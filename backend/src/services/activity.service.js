import { prisma } from '../config/prisma.js';

/** Pass the transaction client as `db` when the entry belongs to a larger change. */
export const logActivity = ({ userId, action, summary, details, allowedBy }, db = prisma) =>
  db.activityLog.create({ data: { user_id: userId, action, summary, details, allowed_by: allowedBy } });

export const latestActivity = async () => {
  const rows = await prisma.activityLog.findMany({
    orderBy: { id: 'desc' },
    take: 200,
    include: { user: { select: { name: true } }, allower: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action,
    summary: r.summary,
    user: r.user.name,
    allowedBy: r.allower?.name ?? null,
  }));
};
