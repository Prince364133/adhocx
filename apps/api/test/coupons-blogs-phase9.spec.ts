import { CouponsService } from '../src/modules/coupons/coupons.service';
import { BlogsService } from '../src/modules/blogs/blogs.service';

describe('Phase 9 Coupons ROI & Blogs Lead Attribution Metrics', () => {
  it('computes coupon GMV, ROI multiplier, repeat usage rate & top coupons', async () => {
    const db: any = {
      coupon: {
        count: jest.fn().mockResolvedValueOnce(4).mockResolvedValueOnce(2),
      },
      couponRedemption: {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            couponId: 'c1',
            userId: 'u1',
            referenceType: 'REQUIREMENT_BOOKING',
            orderAmount: 2000,
            discountAmount: 200,
            finalAmount: 1800,
            coupon: { code: 'CORP200', title: 'Corporate 200' },
          },
          {
            couponId: 'c1',
            userId: 'u1',
            referenceType: 'WALLET_TOPUP',
            orderAmount: 1000,
            discountAmount: 100,
            finalAmount: 900,
            coupon: { code: 'CORP200', title: 'Corporate 200' },
          },
          {
            couponId: 'c2',
            userId: 'u2',
            referenceType: 'REQUIREMENT_BOOKING',
            orderAmount: 1000,
            discountAmount: 100,
            finalAmount: 900,
            coupon: { code: 'WELCOME100', title: 'Welcome' },
          },
        ]),
      },
    };
    const audit: any = { log: jest.fn() };
    const service = new CouponsService(db, audit);

    const metrics = await service.getCouponMetrics();

    expect(metrics.totalCoupons).toBe(4);
    expect(metrics.activeCoupons).toBe(2);
    expect(metrics.totalRedemptions).toBe(3);
    expect(metrics.totalDiscountDisbursed).toBe(400);
    expect(metrics.totalOrderGmv).toBe(4000);
    expect(metrics.netRevenueCollected).toBe(3600);
    expect(metrics.roiMultiplier).toBe(10);
    expect(metrics.uniqueRedeemers).toBe(2);
    expect(metrics.repeatRedeemers).toBe(1);
    expect(metrics.repeatUsageRatePct).toBe(50);
    expect(metrics.contextBreakdown).toEqual({
      bookingRedemptions: 2,
      bookingGmv: 3000,
      walletRedemptions: 1,
      walletGmv: 1000,
    });
    expect(metrics.topCouponsByRoi[0].code).toBe('CORP200');
  });

  it('computes blog SEO completeness, category views & LeadCapture attribution', async () => {
    const prisma: any = {
      blogPost: {
        findMany: jest.fn().mockResolvedValueOnce([
          {
            status: 'PUBLISHED',
            category: 'Enterprise ETS',
            views: 1200,
            seoTitle: 'ETS Compliance Guide',
            seoDescription: 'Full guide',
            seoKeywords: 'ets,safety',
          },
          {
            status: 'DRAFT',
            category: 'Fleet Ops',
            views: 0,
            seoTitle: null,
            seoDescription: null,
            seoKeywords: null,
          },
        ]),
      },
      leadCapture: {
        findMany: jest.fn().mockResolvedValueOnce([
          { type: 'ENTERPRISE_DEMO', status: 'CONVERTED' },
          { type: 'NEWSLETTER', status: 'NEW' },
          { type: 'ENTERPRISE_DEMO', status: 'NEW' },
        ]),
      },
    };
    const service = new BlogsService(prisma);

    const metrics = await service.getMetrics();

    expect(metrics.total).toBe(2);
    expect(metrics.published).toBe(1);
    expect(metrics.totalViews).toBe(1200);
    expect(metrics.seoCompleteCount).toBe(1);
    expect(metrics.seoHealthPct).toBe(50);
    expect(metrics.categoryBreakdown[0].category).toBe('Enterprise ETS');
    expect(metrics.leadAttribution).toEqual({
      totalLeads: 3,
      enterpriseDemoLeads: 2,
      newsletterSubscribers: 1,
      convertedLeads: 1,
      viewsPerLead: 400,
    });
  });
});
