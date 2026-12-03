/**
 * Ad signal audit (docs/superpowers/plans/2026-12-04-ad-signal-programme.md, Phase 0): the numbers that decide how this
 * store should report orders to its ad platforms. Aggregates only — no name, phone, email or address is read out — and
 * the whole run is one READ ONLY transaction, so it cannot change anything.
 *
 * Run on a store's server, against that store's own database:
 *   cd /opt/<store>/apps/api && npx tsx scripts/ads-signal-audit.ts            (last 90 days)
 *   npx tsx scripts/ads-signal-audit.ts --days 30
 *   npx tsx scripts/ads-signal-audit.ts --json                                 (machine-readable)
 * In Docker: docker compose exec api npx tsx scripts/ads-signal-audit.ts
 */
import { PrismaClient } from "@prisma/client";

const args = process.argv.slice(2);
const days = Math.max(1, Math.min(730, Number(args[args.indexOf("--days") + 1]) || 90));
const asJson = args.includes("--json");

type Row = Record<string, unknown>;
const num = (v: unknown) => (typeof v === "bigint" ? Number(v) : typeof v === "object" && v !== null ? Number(String(v)) : Number(v ?? 0));
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

async function main() {
  const prisma = new PrismaClient();
  const since = new Date(Date.now() - days * 86_400_000);
  try {
    const report = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const q = (sql: string, ...params: unknown[]) => tx.$queryRawUnsafe<Row[]>(sql, ...params);
      const live = `o."deletedAt" IS NULL AND o."createdAt" >= $1`;

      const [totals] = await q(
        `SELECT count(*) orders,
                count(*) FILTER (WHERE o."paymentMethod" = 'COD') cod,
                count(*) FILTER (WHERE o.status = 'DELIVERED') delivered,
                count(*) FILTER (WHERE o.status = 'PARTIALLY_DELIVERED') partial,
                count(*) FILTER (WHERE o.status = 'CANCELLED' AND o."courierConsignmentId" IS NULL) cancelled_before_booking,
                count(*) FILTER (WHERE o.status = 'CANCELLED' AND o."courierConsignmentId" IS NOT NULL) cancelled_after_booking,
                count(*) FILTER (WHERE o.status IN ('RETURNED','REFUNDED')) returned,
                count(*) FILTER (WHERE o.status IN ('PENDING','CONFIRMED','PROCESSING','PACKED','SHIPPED')) open,
                count(*) FILTER (WHERE coalesce(o."customerEmail", '') <> '') with_email,
                count(*) FILTER (WHERE o."sessionId" IS NOT NULL) web,
                round(avg(o.total) FILTER (WHERE o.status = 'DELIVERED'), 0) avg_delivered_value,
                extract(epoch FROM (max(o."createdAt") - min(o."createdAt"))) / 86400 span_days
         FROM "Order" o WHERE ${live}`,
        since,
      );

      const [speed] = await q(
        `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY d) median_days,
                percentile_cont(0.9) WITHIN GROUP (ORDER BY d) p90_days,
                count(*) FILTER (WHERE d <= 7) within_7_days,
                count(*) n
         FROM (SELECT extract(epoch FROM (min(h."createdAt") - o."createdAt")) / 86400 d
               FROM "Order" o JOIN "OrderStatusHistory" h ON h."orderId" = o.id AND h.status IN ('DELIVERED','PARTIALLY_DELIVERED')
               WHERE ${live} GROUP BY o.id, o."createdAt") t`,
        since,
      );

      const [repeat] = await q(
        `SELECT count(*) buyers, count(*) FILTER (WHERE n > 1) repeat_buyers, count(*) FILTER (WHERE refused >= 2) repeat_refusers
         FROM (SELECT o."customerPhone", count(*) n,
                      count(*) FILTER (WHERE o.status = 'CANCELLED' AND o."courierConsignmentId" IS NOT NULL) refused
               FROM "Order" o WHERE ${live} GROUP BY 1) t`,
        since,
      );

      const channels = await q(
        `SELECT coalesce(lower(src), '(no utm)') channel, count(*) orders, count(*) FILTER (WHERE status IN ('DELIVERED','PARTIALLY_DELIVERED')) delivered,
                count(*) FILTER (WHERE status NOT IN ('PENDING','CONFIRMED','PROCESSING','PACKED','SHIPPED')) closed
         FROM (SELECT o.status, (SELECT p."utmSource" FROM "PageView" p WHERE p."sessionId" = o."sessionId" AND p."utmSource" IS NOT NULL ORDER BY p."createdAt" LIMIT 1) src
               FROM "Order" o WHERE ${live} AND o."sessionId" IS NOT NULL) t
         GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
        since,
      );

      // Present only once the ad-signal migration has run on this store.
      const hasAttribution = (await q(`SELECT to_regclass('"OrderAttribution"') IS NOT NULL ok`))[0]?.ok === true;
      const [attribution] = hasAttribution
        ? await q(
            `SELECT count(*) n, count(*) FILTER (WHERE a.fbc IS NOT NULL) fbc, count(*) FILTER (WHERE a.fbp IS NOT NULL) fbp,
                    count(*) FILTER (WHERE a.ttclid IS NOT NULL) ttclid,
                    count(*) FILTER (WHERE a.gclid IS NOT NULL OR a.gbraid IS NOT NULL OR a.wbraid IS NOT NULL) google_click,
                    count(*) FILTER (WHERE a.consent = 'GRANTED') consent
             FROM "OrderAttribution" a JOIN "Order" o ON o.id = a."orderId" WHERE ${live}`,
            since,
          )
        : [undefined];

      const [catalog] = await q(
        `SELECT (SELECT count(*) FROM "Product" WHERE "deletedAt" IS NULL AND "isActive") products,
                (SELECT count(*) FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId" WHERE p."deletedAt" IS NULL AND p."isActive" AND v."isActive") variants,
                (SELECT count(*) FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId" WHERE p."deletedAt" IS NULL AND p."isActive" AND v."isActive" AND v."costPrice" IS NULL AND p."costPrice" IS NULL) variants_without_cost`,
      );

      return { totals, speed, repeat, channels, attribution, catalog };
    });

    const t = report.totals!;
    const orders = num(t.orders);
    const delivered = num(t.delivered) + num(t.partial);
    const closed = orders - num(t.open);
    // The span the orders actually cover (a young store, or a copied database, has fewer days than the window).
    const weeks = Math.max(1, Math.min(days, num(t.span_days) || days) / 7);
    const summary = {
      window: { days, since: since.toISOString().slice(0, 10) },
      orders: {
        total: orders,
        perWeek: Math.round(orders / weeks),
        codPct: pct(num(t.cod), orders),
        webPct: pct(num(t.web), orders),
        emailPct: pct(num(t.with_email), orders),
        avgDeliveredValue: num(t.avg_delivered_value),
      },
      outcomesOfClosedOrders: {
        closed,
        deliveredPct: pct(delivered, closed),
        cancelledBeforeBookingPct: pct(num(t.cancelled_before_booking), closed),
        refusedOrCancelledAfterBookingPct: pct(num(t.cancelled_after_booking), closed),
        returnedPct: pct(num(t.returned), closed),
      },
      deliveredPerWeek: Math.round(delivered / weeks),
      daysToDeliver: {
        median: Math.round(num(report.speed?.median_days) * 10) / 10,
        p90: Math.round(num(report.speed?.p90_days) * 10) / 10,
        within7DaysPct: pct(num(report.speed?.within_7_days), num(report.speed?.n)),
      },
      customers: {
        buyers: num(report.repeat?.buyers),
        repeatPct: pct(num(report.repeat?.repeat_buyers), num(report.repeat?.buyers)),
        refusedTwiceOrMore: num(report.repeat?.repeat_refusers),
      },
      channels: report.channels.map((c) => ({ channel: String(c.channel), orders: num(c.orders), deliveredPct: pct(num(c.delivered), num(c.closed)) })),
      attribution: report.attribution
        ? {
            websiteOrders: num(report.attribution.n),
            metaClickPct: pct(num(report.attribution.fbc), num(report.attribution.n)),
            metaBrowserPct: pct(num(report.attribution.fbp), num(report.attribution.n)),
            tiktokClickPct: pct(num(report.attribution.ttclid), num(report.attribution.n)),
            googleClickPct: pct(num(report.attribution.google_click), num(report.attribution.n)),
            consentPct: pct(num(report.attribution.consent), num(report.attribution.n)),
          }
        : "not yet collected (ad-signal migration not deployed)",
      catalog: {
        products: num(report.catalog?.products),
        variants: num(report.catalog?.variants),
        variantsWithoutCost: num(report.catalog?.variants_without_cost),
      },
    };

    if (asJson) {
      console.log(JSON.stringify(summary, null, 2));
      return;
    }
    const o = summary.orders;
    const out = summary.outcomesOfClosedOrders;
    console.log(`Ad signal audit — last ${days} days (since ${summary.window.since})\n`);
    console.log(`Orders: ${o.total} (${o.perWeek}/week) · COD ${o.codPct}% · website ${o.webPct}% · email ${o.emailPct}% · avg delivered ৳${o.avgDeliveredValue}`);
    console.log(`Closed orders: ${out.closed} · delivered ${out.deliveredPct}% · cancelled before booking ${out.cancelledBeforeBookingPct}% · refused/cancelled after booking ${out.refusedOrCancelledAfterBookingPct}% · returned ${out.returnedPct}%`);
    console.log(`Delivered per week: ${summary.deliveredPerWeek} (Meta suggests ~50 per ad set to optimize for a conversion)`);
    console.log(`Days to deliver: median ${summary.daysToDeliver.median}, 90th pct ${summary.daysToDeliver.p90}, within 7 days ${summary.daysToDeliver.within7DaysPct}%`);
    console.log(`Buyers: ${summary.customers.buyers} · repeat ${summary.customers.repeatPct}% · refused 2+ times ${summary.customers.refusedTwiceOrMore}`);
    console.log(`Channels (first UTM source of the order's visit):`);
    for (const c of summary.channels) console.log(`  ${c.channel.padEnd(16)} ${String(c.orders).padStart(5)} orders · ${c.deliveredPct}% of closed delivered`);
    console.log(`Attribution: ${typeof summary.attribution === "string" ? summary.attribution : JSON.stringify(summary.attribution)}`);
    console.log(`Catalog: ${summary.catalog.products} products, ${summary.catalog.variants} variants, ${summary.catalog.variantsWithoutCost} without a cost price`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
