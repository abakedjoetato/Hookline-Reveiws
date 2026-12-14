import { Prisma } from "@platform/database";

/**
 * Songs waiting in each station's queue (queued or next up). The queue
 * carries across broadcasts, so this counts every waiting song for the
 * station, whether or not the host is live right now.
 */
export async function waitingCountsByStation(prisma: any, stationIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!stationIds.length) return counts;
  const rows: { stationId: string; n: bigint }[] = await prisma.$queryRaw`
    SELECT ls."stationId" AS "stationId", count(*) AS n
    FROM "queue_entries" q
    JOIN "live_sessions" ls ON ls.id = q."liveSessionId"
    WHERE q.status IN ('QUEUED', 'NEXT')
      AND ls."stationId" IN (${Prisma.join(stationIds.map((id) => Prisma.sql`${id}::uuid`))})
    GROUP BY ls."stationId"
  `;
  for (const r of rows) counts.set(r.stationId, Number(r.n));
  return counts;
}
