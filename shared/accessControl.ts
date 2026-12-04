import type {
  AccessTier,
  Lang,
  ServerAccountSession,
  UserRole,
  VerificationStatus,
} from '../src/types.ts';

export interface EffectivePermissions {
  effectiveTier: AccessTier;
  verificationStatus: VerificationStatus;
  canBrowse: boolean;
  canViewPublicOpportunities: boolean;
  canViewAnonymisedCircles: boolean;
  canViewFullCircleParticipants: boolean;
  canConsultNasih: boolean;
  canViewNebuEntryPoint: boolean;
  canViewPersonalBalances: boolean;
  canPrepareGuestDrafts: boolean;
  canPublishListing: boolean;
  canSaveAccountActivity: boolean;
  canInteractCircles: boolean;
  canTransactNebu: boolean;
  canAccessPrivateInfo: boolean;
}

export type RestrictedActionKind =
  | 'publish_listing'
  | 'save_activity'
  | 'circle_interaction'
  | 'nebu_transaction'
  | 'view_balances';

export const ACCOUNT_ROLE_META: Record<
  UserRole,
  { labelAr: string; labelEn: string; summaryAr: string; summaryEn: string }
> = {
  individual: {
    labelAr: 'فرد',
    labelEn: 'Individual',
    summaryAr:
      'حساب فردي مستقل لتبادل السلع والخدمات والمهارات والانضمام للدوائر بموافقة صريحة.',
    summaryEn:
      'Independent individual account for exchanging goods, services, skills, and joining circles by explicit consent.',
  },
  merchant: {
    labelAr: 'تاجر',
    labelEn: 'Merchant',
    summaryAr:
      'حساب تاجر مستقل للمشاركة في دوائر الترقية بسلع جديدة وتسوية الفروق عبر نبو دون امتياز توثيق تلقائي.',
    summaryEn:
      'Independent merchant account for upgrade circles and Nebu settlement without automatic verification privileges.',
  },
  company: {
    labelAr: 'شركة',
    labelEn: 'Company',
    summaryAr:
      'حساب شركة مستقل لعرض الفوائض والقدرات التجارية، ويظل خاضعاً لنفس مراحل التحقق والهوية دون استثناء.',
    summaryEn:
      'Independent company account for commercial offerings; remains subject to the same phone & KYC verification steps.',
  },
  institution: {
    labelAr: 'مؤسسة',
    labelEn: 'Institution',
    summaryAr:
      'حساب مؤسسة مستقل للتنسيق الخدمي والمبادرات، ولا يمنح صلاحيات موثقة تلقائياً قبل استكمال التحقق.',
    summaryEn:
      'Independent institution account for coordinated services; never receives verified privileges automatically.',
  },
};

export const VERIFICATION_STATE_META: Record<
  VerificationStatus,
  { labelAr: string; labelEn: string; noteAr: string; noteEn: string }
> = {
  none: {
    labelAr: 'زائر (المستوى 0)',
    labelEn: 'Guest (Level 0)',
    noteAr: 'تصفح عام واستشارة ناصح ومعاينة الدوائر المجهولة بدون نشر نشط أو أرصدة شخصية.',
    noteEn: 'Public browsing, Nasih guidance, and anonymised circles without active publishing or personal balances.',
  },
  registered_unverified: {
    labelAr: 'مستخدم مسجل (المستوى 1)',
    labelEn: 'Registered (Level 1)',
    noteAr: 'مسجل عبر Google أو البريد — لا يثبت ملكية الهاتف ولا يتيح النشر أو الدوائر أو نبو قبل تأكيد الهاتف.',
    noteEn: 'Registered via Google or email — does not establish phone ownership; phone verification required to publish.',
  },
  phone_verified: {
    labelAr: 'مفعل برقم الهاتف (المستوى 2)',
    labelEn: 'Phone Verified (Level 2)',
    noteAr: 'يتيح النشر وحفظ النشاط بالحساب دون اشتراط KYC، وتبقى الدوائر وعمليات نبو مقيدة حتى اعتماد الهوية.',
    noteEn: 'Allows publishing and account activity saving without KYC; circle negotiation & NEBU transactions require valid KYC.',
  },
  kyc_approved: {
    labelAr: 'موثق الهوية KYC (المستوى 3)',
    labelEn: 'KYC Verified (Level 3)',
    noteAr: 'صلاحية التفاعل في الدوائر والتفاوض وعمليات نبو ضمن البروتوكول وبموافقة صريحة في كل عملية.',
    noteEn: 'Eligible for circle interaction, negotiation, and NEBU operations subject to protocol rules and explicit consent.',
  },
  kyc_pending: {
    labelAr: 'قيد المراجعة',
    labelEn: 'KYC Pending Review',
    noteAr: 'طلب توثيق الهوية قيد المراجعة — لا يمنح صلاحيات KYC المعتمدة ولا يمس الأرصدة والحقوق القائمة.',
    noteEn: 'KYC submission is pending review — does not grant approved KYC privileges; existing balances remain preserved.',
  },
  kyc_needs_info: {
    labelAr: 'يحتاج استكمالًا',
    labelEn: 'KYC Needs More Info',
    noteAr: 'يلزم استكمال بيانات التحقق من الهوية — لا يمنح صلاحيات KYC المعتمدة مع حفظ الأرصدة القائمة.',
    noteEn: 'Additional KYC information required — does not grant approved KYC privileges; existing balances remain preserved.',
  },
  kyc_expired: {
    labelAr: 'منتهي التوثيق',
    labelEn: 'KYC Expired',
    noteAr: 'انتهت صلاحية توثيق الهوية — يلزم التجديد قبل التفاعل بالدوائر أو عمليات نبو، مع حفظ الأرصدة والحقوق.',
    noteEn: 'KYC verification has expired — renewal required before circle negotiation or NEBU transactions; balances preserved.',
  },
  suspended: {
    labelAr: 'حساب موقوف',
    labelEn: 'Account Suspended',
    noteAr: 'الحساب موقوف مؤقتاً — تُقيد العمليات النشطة دون مسح الأرصدة أو الالتزامات أو الحقوق المشروعة.',
    noteEn: 'Account is suspended — active operations are restricted while existing balances, obligations, and rights remain intact.',
  },
};

export function normalizeVerificationStatus(
  session?: Partial<ServerAccountSession> | null
): VerificationStatus {
  if (!session) return 'none';
  if (session.accountSuspended || session.verificationStatus === 'suspended') {
    return 'suspended';
  }
  if (session.kycStatus === 'approved' && session.accessTier === 'kyc') {
    return 'kyc_approved';
  }
  if (session.kycStatus === 'pending' || session.verificationStatus === 'kyc_pending') {
    return 'kyc_pending';
  }
  if (session.kycStatus === 'needs_info' || session.verificationStatus === 'kyc_needs_info') {
    return 'kyc_needs_info';
  }
  if (session.kycStatus === 'expired' || session.verificationStatus === 'kyc_expired') {
    return 'kyc_expired';
  }
  if (session.phoneVerified || session.accessTier === 'phone') {
    return 'phone_verified';
  }
  if (session.accessTier === 'registered' || (session.accessTier as string) === 'google') {
    return 'registered_unverified';
  }
  if (session.verificationStatus && session.verificationStatus in VERIFICATION_STATE_META) {
    return session.verificationStatus;
  }
  return 'none';
}

export function getEffectivePermissions(
  session?: Partial<ServerAccountSession> | null
): EffectivePermissions {
  const status = normalizeVerificationStatus(session);

  if (!session || status === 'none') {
    return {
      effectiveTier: 'guest',
      verificationStatus: 'none',
      canBrowse: true,
      canViewPublicOpportunities: true,
      canViewAnonymisedCircles: true,
      canViewFullCircleParticipants: false,
      canConsultNasih: true,
      canViewNebuEntryPoint: true,
      canViewPersonalBalances: false,
      canPrepareGuestDrafts: true,
      canPublishListing: false,
      canSaveAccountActivity: false,
      canInteractCircles: false,
      canTransactNebu: false,
      canAccessPrivateInfo: false,
    };
  }

  if (status === 'suspended') {
    return {
      effectiveTier: session.phoneVerified ? 'phone' : 'registered',
      verificationStatus: 'suspended',
      canBrowse: true,
      canViewPublicOpportunities: true,
      canViewAnonymisedCircles: true,
      canViewFullCircleParticipants: false,
      canConsultNasih: true,
      canViewNebuEntryPoint: true,
      canViewPersonalBalances: Boolean(session.phoneVerified),
      canPrepareGuestDrafts: false,
      canPublishListing: false,
      canSaveAccountActivity: false,
      canInteractCircles: false,
      canTransactNebu: false,
      canAccessPrivateInfo: false,
    };
  }

  if (status === 'registered_unverified') {
    return {
      effectiveTier: 'registered',
      verificationStatus: 'registered_unverified',
      canBrowse: true,
      canViewPublicOpportunities: true,
      canViewAnonymisedCircles: true,
      canViewFullCircleParticipants: false,
      canConsultNasih: true,
      canViewNebuEntryPoint: true,
      canViewPersonalBalances: false,
      canPrepareGuestDrafts: false,
      canPublishListing: false,
      canSaveAccountActivity: false,
      canInteractCircles: false,
      canTransactNebu: false,
      canAccessPrivateInfo: false,
    };
  }

  if (status === 'kyc_approved') {
    return {
      effectiveTier: 'kyc',
      verificationStatus: 'kyc_approved',
      canBrowse: true,
      canViewPublicOpportunities: true,
      canViewAnonymisedCircles: true,
      canViewFullCircleParticipants: true,
      canConsultNasih: true,
      canViewNebuEntryPoint: true,
      canViewPersonalBalances: true,
      canPrepareGuestDrafts: false,
      canPublishListing: true,
      canSaveAccountActivity: true,
      canInteractCircles: true,
      canTransactNebu: true,
      canAccessPrivateInfo: true,
    };
  }

  // Phone-verified OR non-approved KYC states (pending / needs_info / expired):
  // Never grant approved KYC privileges; preserve phone-level publication only if phoneVerified is true.
  const hasPhone = Boolean(session.phoneVerified);
  return {
    effectiveTier: hasPhone ? 'phone' : 'registered',
    verificationStatus: status,
    canBrowse: true,
    canViewPublicOpportunities: true,
    canViewAnonymisedCircles: true,
    canViewFullCircleParticipants: false,
    canConsultNasih: true,
    canViewNebuEntryPoint: true,
    canViewPersonalBalances: hasPhone,
    canPrepareGuestDrafts: false,
    canPublishListing: hasPhone,
    canSaveAccountActivity: hasPhone,
    canInteractCircles: false,
    canTransactNebu: false,
    canAccessPrivateInfo: hasPhone,
  };
}

export function getRestrictionGuidance(
  action: RestrictedActionKind,
  session: Partial<ServerAccountSession> | null | undefined,
  lang: Lang
): { title: string; message: string; nextStep: 'register' | 'verify_phone' | 'complete_kyc' | 'suspended' } {
  const status = normalizeVerificationStatus(session);
  const isAr = lang === 'ar';

  if (status === 'suspended') {
    return {
      nextStep: 'suspended',
      title: isAr ? 'الحساب موقوف مؤقتاً' : 'Account Temporarily Suspended',
      message: isAr
        ? 'هذا الحساب موقوف حالياً ولا يمكن تنفيذ العمليات النشطة. تظل الأرصدة والالتزامات والحقوق المشروعة محفوظة دون مسح.'
        : 'This account is suspended and cannot perform active operations. Existing balances, obligations, and legitimate rights remain preserved.',
    };
  }

  if (action === 'publish_listing' || action === 'save_activity') {
    if (status === 'none') {
      return {
        nextStep: 'register',
        title: isAr ? 'يلزم دخول المستخدم وتأكيد رقم الهاتف' : 'Sign-In & Phone Verification Required',
        message: isAr
          ? 'تتصفح الآن كزائر (المستوى 0). يمكنك تجهيز مسودة خاصة مؤقتة محلياً، وللنشر النشط أو حفظ النشاط في الحساب يلزم التسجيل ثم تأكيد رقم الهاتف (المستوى 2).'
          : 'You are browsing as a Guest (Level 0). You can prepare temporary local drafts; active publishing or saving to an account requires registering and verifying a phone number (Level 2).',
      };
    }
    return {
      nextStep: 'verify_phone',
      title: isAr ? 'يلزم تأكيد رقم الهاتف (المستوى 2)' : 'Phone Verification Required (Level 2)',
      message: isAr
        ? 'التسجيل عبر Google أو البريد الإلكتروني لا يثبت ملكية الهاتف. أكّد رقم هاتفك لتتمكن من النشر وحفظ النشاط بالحساب (لا يُشترط KYC للنشر وحده).'
        : 'Google or email registration does not prove phone ownership. Verify your phone number to publish listings and save account activity (KYC is not required for publishing alone).',
    };
  }

  // circle_interaction | nebu_transaction | view_balances
  if (status === 'none') {
    return {
      nextStep: 'register',
      title: isAr ? 'يلزم التسجيل وتوثيق الهوية (KYC)' : 'Registration & KYC Verification Required',
      message: isAr
        ? 'الزائر يطّلع على الفرص العامة والدوائر المجهولة ومدخل نبو بدون أرصدة شخصية. للتفاعل في الدوائر أو المعاملات المالية يلزم التسجيل وتأكيد الهاتف ثم توثيق الهوية (المستوى 3).'
        : 'Guests can view public opportunities, anonymised circles, and the NEBU entry point without personal balances. Circle negotiation and NEBU operations require registration, phone verification, and approved KYC (Level 3).',
    };
  }

  if (status === 'registered_unverified') {
    return {
      nextStep: 'verify_phone',
      title: isAr ? 'الخطوة التالية: تأكيد الهاتف ثم توثيق الهوية' : 'Next Step: Phone Verification & KYC',
      message: isAr
        ? 'حسابك مسجل فقط (المستوى 1). الخطوة التالية هي تأكيد رقم الهاتف، ثم استكمال توثيق الهوية (KYC) قبل التفاعل بالدوائر أو عمليات نبو.'
        : 'Your account is Level 1 Registered only. Next, verify your phone number and then complete KYC verification before circle interaction or NEBU transactions.',
    };
  }

  if (status === 'kyc_pending') {
    return {
      nextStep: 'complete_kyc',
      title: isAr ? 'توثيق الهوية قيد المراجعة' : 'KYC Verification Pending Review',
      message: isAr
        ? 'طلب توثيق الهوية (KYC) قيد المراجعة حالياً. لا يمنح هذا الوضع صلاحيات التوثيق المعتمد للتفاوض بالدوائر أو عمليات نبو.'
        : 'Your KYC verification is pending review. Pending status does not grant approved KYC privileges for circle negotiation or NEBU transactions.',
    };
  }

  if (status === 'kyc_needs_info') {
    return {
      nextStep: 'complete_kyc',
      title: isAr ? 'توثيق الهوية يحتاج استكمالًا' : 'KYC Requires Additional Information',
      message: isAr
        ? 'يلزم استكمال متطلبات توثيق الهوية (KYC) أولاً. تظل الأرصدة القائمة محفوظة، ولا تتاح الدوائر أو عمليات نبو قبل الاعتماد النهائي.'
        : 'Additional KYC information is required before circle negotiation or NEBU operations. Existing balances remain preserved.',
    };
  }

  if (status === 'kyc_expired') {
    return {
      nextStep: 'complete_kyc',
      title: isAr ? 'انتهت صلاحية توثيق الهوية' : 'KYC Verification Expired',
      message: isAr
        ? 'توثيق الهوية منتهي الصلاحية ويحتاج تجديداً قبل التفاعل بالدوائر أو إجراء عمليات نبو. أرصدتك وحقوقك القائمة محفوظة.'
        : 'Your KYC verification has expired and must be renewed before circle interaction or NEBU transactions. Existing balances and rights remain preserved.',
    };
  }

  return {
    nextStep: 'complete_kyc',
    title: isAr ? 'يلزم توثيق الهوية (المستوى 3 — KYC)' : 'KYC Verification Required (Level 3)',
    message: isAr
      ? 'الخطوة التالية المطلوبة هي استكمال توثيق الهوية (KYC) لإتاحة التفاعل في الدوائر والتفاوض وشراء أو تحويل أو استرداد نبو.'
      : 'The required next step is completing KYC verification (Level 3) to unlock circle interaction, negotiation, and NEBU purchase, transfer, or redemption.',
  };
}
