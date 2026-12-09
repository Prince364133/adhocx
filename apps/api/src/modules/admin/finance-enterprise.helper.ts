import { DatabaseService } from '../../database/database.service';

export async function getFinanceEnterpriseSummary(db: DatabaseService) {
  const client = db as any;
  const now = new Date();
  const since30d = new Date(now.getTime() - 30 * 86_400_000);

  const [
    subscriptionPayments,
    quotes,
    pricingSnapshots,
    bankAccountsTableRows,
    digioBankRows,
    recentSettlementBanks,
  ] = await Promise.all([
    client.driverSubscriptionPayment?.findMany
      ? client.driverSubscriptionPayment
          .findMany({
            orderBy: { createdAt: 'desc' },
            take: 100,
            select: {
              id: true,
              driverId: true,
              amount: true,
              discountAmount: true,
              finalAmount: true,
              paymentMethod: true,
              paymentRef: true,
              couponCode: true,
              periodStart: true,
              periodEnd: true,
              createdAt: true,
              driver: { select: { fullName: true, phone: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.tripQuote?.findMany
      ? client.tripQuote
          .findMany({
            where: { createdAt: { gte: since30d } },
            select: {
              id: true,
              status: true,
              isPeak: true,
              vendorPricePaise: true,
              driverPayoutPaise: true,
              createdAt: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.tripPricingSnapshot?.findMany
      ? client.tripPricingSnapshot
          .findMany({
            where: { createdAt: { gte: since30d } },
            select: {
              id: true,
              vendorPricePaise: true,
              driverPayoutPaise: true,
              grossSpreadPaise: true,
              overrideReason: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.bankAccount?.findMany
      ? client.bankAccount
          .findMany({
            orderBy: { updatedAt: 'desc' },
            take: 100,
          })
          .catch(() => [])
      : Promise.resolve([]),
    client.digioVerification?.findMany
      ? client.digioVerification
          .findMany({
            where: {
              verificationType: { in: ['BANK_ACCOUNT', 'PENNY_DROP', 'FLEET_BANK_ACCOUNT'] },
            },
            orderBy: { updatedAt: 'desc' },
            take: 100,
            select: {
              id: true,
              driverId: true,
              tenantId: true,
              identifier: true,
              verifiedName: true,
              status: true,
              verified: true,
              summary: true,
              updatedAt: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    db.settlement
      .findMany({
        where: { bankAccountNumber: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 120,
        select: {
          id: true,
          driverId: true,
          bankAccountName: true,
          bankAccountNumber: true,
          bankIfsc: true,
          bankName: true,
          status: true,
          createdAt: true,
          driver: { select: { id: true, fullName: true, phone: true } },
        },
      })
      .catch(() => []),
  ]);

  // 1. Driver Subscription Metrics
  const subRows = subscriptionPayments as any[];
  const totalSubscriptionRevenueInr = Math.round(
    subRows.reduce((s, r) => s + Number(r.finalAmount || 0), 0),
  );
  const totalSubscriptionDiscountInr = Math.round(
    subRows.reduce((s, r) => s + Number(r.discountAmount || 0), 0),
  );
  const activeSubscriberDriverIds = new Set(
    subRows.filter((r) => new Date(r.periodEnd) >= now).map((r) => r.driverId),
  );

  // 2. Pricing Quote Conversion & Leakage Funnel (30d)
  const qRows = quotes as any[];
  const confirmedQuotes = qRows.filter((q) => q.status === 'CONFIRMED').length;
  const expiredQuotes = qRows.filter((q) => q.status === 'EXPIRED').length;
  const activeQuotes = qRows.filter((q) => q.status === 'ACTIVE').length;
  const peakQuotesCount = qRows.filter((q) => q.isPeak).length;
  const conversionRatePct =
    qRows.length > 0 ? Math.round((confirmedQuotes / qRows.length) * 1000) / 10 : 0;

  const snapRows = pricingSnapshots as any[];
  const confirmedSpreadInr = Math.round(
    snapRows.reduce((s, sn) => s + Number(sn.grossSpreadPaise || 0) / 100, 0),
  );
  const overrideSnaps = snapRows.filter((sn) => Boolean(sn.overrideReason));
  const negativeSpreadCount = snapRows.filter((sn) => Number(sn.grossSpreadPaise || 0) < 0).length;

  // 3. Unified Bank Verification Ledger
  const bankMap = new Map<string, any>();

  for (const b of bankAccountsTableRows as any[]) {
    const key = `${b.ownerType}:${b.ownerId}:${b.ifsc}:${String(b.accountNumber).slice(-4)}`;
    bankMap.set(key, {
      id: b.id,
      ownerType: b.ownerType,
      ownerId: b.ownerId,
      ownerName: b.accountHolderName,
      accountHolderName: b.accountHolderName,
      maskedAccountNumber: `••••${String(b.accountNumber || '').slice(-4)}`,
      ifsc: b.ifsc,
      bankName: b.bankName || 'Bank',
      verificationStatus: b.verificationStatus,
      source: 'BANK_LEDGER',
      updatedAt: b.updatedAt,
    });
  }

  for (const d of digioBankRows as any[]) {
    const summary: any = d.summary || {};
    const ownerType = summary.ownerType || (d.driverId ? 'DRIVER' : 'FLEET');
    const ownerId = d.driverId || d.tenantId || d.id;
    const ifsc = summary.ifsc || '—';
    const last4 = String(d.identifier || '').slice(-4);
    const key = `${ownerType}:${ownerId}:${ifsc}:${last4}`;
    if (!bankMap.has(key)) {
      bankMap.set(key, {
        id: d.id,
        ownerType,
        ownerId,
        ownerName: d.verifiedName || summary.accountHolderName || 'Beneficiary',
        accountHolderName: d.verifiedName || summary.accountHolderName || '—',
        maskedAccountNumber: d.identifier || (last4 ? `••••${last4}` : '—'),
        ifsc,
        bankName: summary.bankName || 'Bank',
        verificationStatus: d.verified ? 'VERIFIED' : d.status || 'PENDING',
        source: 'DIGIO',
        updatedAt: d.updatedAt,
      });
    }
  }

  for (const st of recentSettlementBanks as any[]) {
    const last4 = String(st.bankAccountNumber || '').slice(-4);
    const key = `DRIVER:${st.driverId}:${st.bankIfsc || '—'}:${last4}`;
    if (!bankMap.has(key)) {
      bankMap.set(key, {
        id: `stl-${st.id}`,
        ownerType: 'DRIVER',
        ownerId: st.driverId,
        ownerName: st.driver?.fullName || st.bankAccountName || 'Driver',
        accountHolderName: st.bankAccountName || st.driver?.fullName || '—',
        maskedAccountNumber: last4 ? `••••${last4}` : '—',
        ifsc: st.bankIfsc || '—',
        bankName: st.bankName || 'Bank',
        verificationStatus: st.status === 'SETTLED' ? 'VERIFIED' : 'PENDING',
        source: 'SETTLEMENT_SNAPSHOT',
        updatedAt: st.createdAt,
      });
    }
  }

  const bankAccounts = Array.from(bankMap.values()).slice(0, 80);

  return {
    subscriptions: {
      totalRevenueInr: totalSubscriptionRevenueInr,
      totalDiscountInr: totalSubscriptionDiscountInr,
      paymentCount: subRows.length,
      activeSubscribers: activeSubscriberDriverIds.size,
      recentPayments: subRows.slice(0, 20).map((r) => ({
        id: r.id,
        driverId: r.driverId,
        driverName: r.driver?.fullName || 'Driver',
        driverPhone: r.driver?.phone || null,
        amountInr: Number(r.amount || 0),
        discountInr: Number(r.discountAmount || 0),
        finalAmountInr: Number(r.finalAmount || 0),
        paymentMethod: r.paymentMethod,
        paymentRef: r.paymentRef,
        couponCode: r.couponCode,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        createdAt: r.createdAt,
      })),
    },
    quoteFunnel: {
      windowDays: 30,
      totalQuotes: qRows.length,
      confirmedQuotes,
      expiredQuotes,
      activeQuotes,
      conversionRatePct,
      peakQuotesCount,
      confirmedSpreadInr,
      overrideCount: overrideSnaps.length,
      negativeSpreadCount,
    },
    bankLedger: {
      totalAccounts: bankAccounts.length,
      verifiedCount: bankAccounts.filter((b) => b.verificationStatus === 'VERIFIED').length,
      pendingCount: bankAccounts.filter((b) => b.verificationStatus !== 'VERIFIED').length,
      accounts: bankAccounts,
    },
  };
}
