export const DEFAULT_ORG_ID = 'f56b03a9-9097-4638-8c4a-6f68227b2789';
export const DEFAULT_USER_ID = 'd79ebd86-73b7-4f55-9108-cdda19919cf0';
export const GLOBAL_SPIN_CONFIG_ID = 'b1000000-0000-4000-8000-000000000001';

export const DEFAULT_COURSES = [
  {
    id: 'c1000000-0000-4000-8000-000000000001',
    name: 'Python Full Stack Development',
    slug: 'python-full-stack-development',
    original_fee: 20000,
  },
  {
    id: 'c1000000-0000-4000-8000-000000000002',
    name: 'Data Science & AI Engineering',
    slug: 'data-science-ai-engineering',
    original_fee: 28000,
  },
  {
    id: 'c1000000-0000-4000-8000-000000000003',
    name: 'MERN Stack Development',
    slug: 'mern-stack-development',
    original_fee: 22000,
  },
  {
    id: 'c1000000-0000-4000-8000-000000000004',
    name: 'UI/UX Product Design',
    slug: 'ui-ux-product-design',
    original_fee: 18000,
  },
  {
    id: 'c1000000-0000-4000-8000-000000000005',
    name: 'Digital Marketing & Analytics',
    slug: 'digital-marketing-analytics',
    original_fee: 15000,
  },
];

export const DEFAULT_SPIN_OPTIONS = [
  { id: 'd1000000-0000-4000-8000-000000000001', label: '10% OFF', discount_percentage: 10, probability_weight: 25, color: '#2563EB', sort_order: 1 },
  { id: 'd1000000-0000-4000-8000-000000000002', label: '15% OFF', discount_percentage: 15, probability_weight: 20, color: '#7C3AED', sort_order: 2 },
  { id: 'd1000000-0000-4000-8000-000000000003', label: '20% OFF', discount_percentage: 20, probability_weight: 20, color: '#059669', sort_order: 3 },
  { id: 'd1000000-0000-4000-8000-000000000004', label: '25% OFF', discount_percentage: 25, probability_weight: 15, color: '#D97706', sort_order: 4 },
  { id: 'd1000000-0000-4000-8000-000000000005', label: '30% OFF', discount_percentage: 30, probability_weight: 10, color: '#EA580C', sort_order: 5 },
  { id: 'd1000000-0000-4000-8000-000000000006', label: '40% OFF', discount_percentage: 40, probability_weight: 6, color: '#DB2777', sort_order: 6 },
  { id: 'd1000000-0000-4000-8000-000000000007', label: '50% OFF', discount_percentage: 50, probability_weight: 4, color: '#DC2626', sort_order: 7 },
];

export async function ensureSpinCampaignSeed(prisma) {
  const existingConfig = await prisma.spinCampaignConfig.findUnique({
    where: { id: GLOBAL_SPIN_CONFIG_ID },
  });

  if (!existingConfig) {
    const anyGlobal = await prisma.spinCampaignConfig.findFirst({
      where: { org_id: DEFAULT_ORG_ID, event_id: null },
    });
    if (!anyGlobal) {
      await prisma.spinCampaignConfig.create({
        data: {
          id: GLOBAL_SPIN_CONFIG_ID,
          org_id: DEFAULT_ORG_ID,
          event_id: null,
          is_enabled: true,
        },
      });
    }
  }

  const courseCount = await prisma.course.count({ where: { org_id: DEFAULT_ORG_ID } });
  if (courseCount === 0) {
    for (const c of DEFAULT_COURSES) {
      await prisma.course.upsert({
        where: { slug: c.slug },
        update: {},
        create: {
          id: c.id,
          org_id: DEFAULT_ORG_ID,
          name: c.name,
          slug: c.slug,
          original_fee: c.original_fee,
          is_active: true,
          spin_enabled: true,
        },
      });
    }
  }

  const optionCount = await prisma.spinDiscountOption.count({
    where: { org_id: DEFAULT_ORG_ID, event_id: null, course_id: null },
  });
  if (optionCount === 0) {
    for (const opt of DEFAULT_SPIN_OPTIONS) {
      await prisma.spinDiscountOption.upsert({
        where: { id: opt.id },
        update: {},
        create: {
          id: opt.id,
          org_id: DEFAULT_ORG_ID,
          event_id: null,
          course_id: null,
          label: opt.label,
          discount_percentage: opt.discount_percentage,
          probability_weight: opt.probability_weight,
          is_enabled: true,
          max_winners: null,
          color: opt.color,
          sort_order: opt.sort_order,
        },
      });
    }
  }
}

export async function ensureNeonSeed(prisma) {
  const existingExpectedOrg = await prisma.organization.findUnique({
    where: { id: DEFAULT_ORG_ID },
  });

  if (!existingExpectedOrg) {
    const slugOwner = await prisma.organization.findUnique({
      where: { slug: 'acadeno' },
    });

    if (slugOwner) {
      await prisma.event.deleteMany({ where: { org_id: slugOwner.id } });
      await prisma.auditLog.deleteMany({ where: { org_id: slugOwner.id } });
      await prisma.user.deleteMany({ where: { org_id: slugOwner.id } });
      await prisma.organization.delete({ where: { id: slugOwner.id } });
    }

    await prisma.organization.create({
      data: {
        id: DEFAULT_ORG_ID,
        name: 'Acadeno Research & Innovation Centre, First Floor, Kottakkal Arya Vaidyasala Building, Kallai Rd, Palayam, Kozhikode',
        slug: 'acadeno',
        logo_url: 'https://images.unsplash.com/photo-1572021335469-31706a17aaef?w=150&auto=format&fit=crop&q=80',
        plan: 'enterprise',
      },
    });
  }

  const existingExpectedUser = await prisma.user.findUnique({
    where: { id: DEFAULT_USER_ID },
  });

  if (!existingExpectedUser) {
    const emailOwner = await prisma.user.findUnique({
      where: { email: 'admin@acadeno.in' },
    });

    if (emailOwner) {
      await prisma.auditLog.deleteMany({ where: { user_id: emailOwner.id } });
      await prisma.event.deleteMany({ where: { created_by: emailOwner.id } });
      await prisma.user.delete({ where: { id: emailOwner.id } });
    }

    await prisma.user.create({
      data: {
        id: DEFAULT_USER_ID,
        org_id: DEFAULT_ORG_ID,
        name: 'Super Admin',
        email: 'admin@acadeno.in',
        password_hash: 'Acadeno2026!',
        role: 'super_admin',
        status: 'active',
      },
    });
  } else if (!existingExpectedUser.password_hash) {
    await prisma.user.update({
      where: { id: DEFAULT_USER_ID },
      data: { password_hash: 'Acadeno2026!' },
    });
  }

  await ensureSpinCampaignSeed(prisma);
}
