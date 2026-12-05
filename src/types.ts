export type Lang = 'ar' | 'en';

export type UserRole = 'individual' | 'merchant' | 'company' | 'institution';

export type AccessTier = 'guest' | 'registered' | 'phone' | 'kyc';

export type VerificationStatus =
  | 'none'
  | 'registered_unverified'
  | 'phone_verified'
  | 'kyc_approved'
  | 'kyc_pending'
  | 'kyc_needs_info'
  | 'kyc_expired'
  | 'suspended';

export interface RegistrationConsentRecord {
  acceptedTerms: boolean;
  acknowledgedPrivacy: boolean;
  marketingOptIn: boolean;
  consentedAt: string;
}

export interface GuestPrivateDraft {
  id: string;
  door: DoorType;
  track: TrackType;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  conditionNoteAr?: string;
  governorateAr: string;
  governorateEn: string;
  neighborhoodAr: string;
  neighborhoodEn: string;
  valueNebu: number | null;
  createdAt: string;
  isTemporaryGuestDraft: true;
}

export type DoorType = 'have' | 'need' | 'both';

export type TrackType =
  | 'general'
  | 'goods'
  | 'hamo'
  | 'rahwan'
  | 'saba'
  | 'seneb'
  | 'sia'
  | 'maat';

export type ExecutionMode = 'in_person' | 'remote' | 'hybrid' | 'delivery';

export interface ListingItem {
  id: string;
  door: DoorType;
  track: TrackType;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  conditionNoteAr?: string;
  conditionNoteEn?: string;
  categoryAr: string;
  categoryEn: string;
  customCategoryAr?: string;
  customCategoryEn?: string;
  ownerAccountId?: string;
  ownerNameAr: string;
  ownerNameEn: string;
  ownerRole: 'individual' | 'merchant' | 'company' | 'institution';
  ownerTier: AccessTier;
  isDemoData?: boolean;
  executionMode?: ExecutionMode;
  governorateAr: string;
  governorateEn: string;
  neighborhoodAr: string;
  neighborhoodEn: string;
  lat: number | null;
  lng: number | null;
  valueNebu: number | null; // User-decided value (planned 1 Nebu = 1 EGP); null if open/skill gift
  ownerAskingPriceNebu?: number | null; // Explicit owner asking price (kept separate from market guidance & requester budget)
  requesterBudgetNebu?: number | null; // Explicit requester budget for 'need' or needed side of 'both'
  agreedExchangeValueNebu?: number | null; // Explicit mutually agreed value upon party consent
  valuationId?: string; // Optional saved market valuation reference for 'have' or 'need'
  offeringValuationId?: string; // Optional saved market valuation for offering side of 'both'
  neededValuationId?: string; // Optional saved market valuation for needed side of 'both'
  valuationSpecSummary?: string;
  availabilityStatus: 'available' | 'reserved_availability' | 'in_active_circle' | 'withdrawn' | 'fulfilled';
  version?: number;
  updatedAt?: string;
  quantity?: number;
  haveSummaryAr?: string;
  haveSummaryEn?: string;
  needSummaryAr?: string;
  needSummaryEn?: string;
  acceptableReturnAr?: string;
  acceptableReturnEn?: string;
  timeWindowAr: string;
  timeWindowEn: string;
  mandatoryRequirementsAr?: string[];
  mandatoryRequirementsEn?: string[];
  preferencesAr?: string[];
  preferencesEn?: string[];
  termsAr?: string;
  termsEn?: string;
  unlockIdeasAr: string[];
  unlockIdeasEn: string[];
  requiresShipping: boolean;
  providerQualificationsAr?: string;
  providerQualificationsEn?: string;
  cancellationRuleAr?: string;
  cancellationRuleEn?: string;
  photos?: string[];
  createdAt: string;
}

export interface CircleParticipant {
  id: string;
  nameAr: string;
  nameEn: string;
  neighborhoodAr: string;
  neighborhoodEn: string;
  givesAr: string;
  givesEn: string;
  givesValueNebu: number;
  receivesAr: string;
  receivesEn: string;
  receivesValueNebu: number;
  nebuDifference: number; // positive = pays diff into escrow, negative = receives diff
  approvedVersion: boolean;
  isCurrentUser?: boolean;
  accountId?: string;
  brokenLink?: boolean;
}

export interface CircleRecord {
  id: string;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
  version: number;
  status: 'awaiting_approvals' | 'activated' | 'replacement_found' | 'disputed';
  carrierNameAr: string;
  carrierNameEn: string;
  transportCostNebu: number;
  guaranteeHoldNebu: number;
  inspectionWindowHours: number;
  collectionWindowHours: number;
  deliveryWindowHours: number;
  participants: CircleParticipant[];
  objectionNote?: string;
}

export interface NebuLedgerEntry {
  id: string;
  date: string;
  labelAr: string;
  labelEn: string;
  bucket: 'available' | 'guaranteeHeld' | 'valueDiffHeld' | 'pendingRefund';
  amountNebu: number;
  direction: 'credit' | 'debit' | 'hold' | 'release' | 'refund';
}

export interface NebuWallet {
  ownerAccountId?: string;
  available: number;
  guaranteeHeld: number;
  valueDiffHeld: number;
  pendingRefund: number;
  ledger: NebuLedgerEntry[];
}

export interface WabotiShipment {
  id: string;
  circleId: string;
  itemTitleAr: string;
  itemTitleEn: string;
  carrierNameAr: string;
  carrierNameEn: string;
  stage: 'collection' | 'inspection' | 'ready_for_delivery' | 'delivered';
  collectionLocationAr: string;
  collectionLocationEn: string;
  inspectionLocationAr: string;
  inspectionLocationEn: string;
  deliveryLocationAr: string;
  deliveryLocationEn: string;
  collectionDeadlineHours: number;
  inspectionDeadlineHours: number;
  deliveryDeadlineHours: number;
  deliveryCodeRequired: boolean;
  inspectionAccepted: boolean;
  allCircleInspectionsAccepted: boolean;
  custodyEvidenceAr: string[];
  custodyEvidenceEn: string[];
  lat: number;
  lng: number;
}

export interface MeetingVenue {
  id: string;
  type: 'cafe' | 'salon' | 'knowledge_hall' | 'waboti_hub';
  nameAr: string;
  nameEn: string;
  areaAr: string;
  areaEn: string;
  purposeAr: string;
  purposeEn: string;
  lat: number;
  lng: number;
}

export interface MaatOffer {
  id: string;
  itemTitleAr: string;
  itemTitleEn: string;
  buyerEntityAr: string;
  buyerEntityEn: string;
  marketPriceNebu?: number;
  grossOfferNebu: number;
  inspectionFeeNebu: number;
  transportFeeNebu: number;
  netPayoutNebu: number;
  paymentMethodAr: string;
  paymentMethodEn: string;
  paymentDateAr: string;
  paymentDateEn: string;
  status: 'pending_user_decision' | 'accepted' | 'declined';
  ownerAccountId?: string;
  isDemoData?: boolean;
}

export interface NasihDraft {
  door: DoorType;
  track: TrackType;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  customCategoryAr?: string;
  customCategoryEn?: string;
  executionMode?: ExecutionMode;
  timeWindowAr?: string;
  timeWindowEn?: string;
  termsAr?: string;
  termsEn?: string;
  mandatoryRequirementsAr?: string[];
  mandatoryRequirementsEn?: string[];
  preferencesAr?: string[];
  preferencesEn?: string[];
  conditionNoteAr?: string;
  conditionNoteEn?: string;
  governorateAr: string;
  governorateEn: string;
  neighborhoodAr: string;
  neighborhoodEn: string;
  valueNebu: number | null;
  unlockIdeasAr: string[];
  unlockIdeasEn: string[];
}

export type NasihMatchStatus = 'matched' | 'conditional' | 'awaiting_match' | 'general_guidance';

export interface NasihMatchRecommendation {
  listingId: string;
  providerAccountId: string;
  providerNameAr: string;
  providerNameEn: string;
  isDemoData: boolean;
  availabilityStatus: ListingItem['availabilityStatus'];
  executionMode: ExecutionMode;
  distanceKm: number | null;
  matchConfidence?: 'confirmed' | 'potential';
  matchReasonAr: string;
  matchReasonEn: string;
  constraintsAr: string[];
  constraintsEn: string[];
  item: ListingItem;
}

export interface NasihGroundingSource {
  title: string;
  uri: string;
  kind: 'maps' | 'web';
  domain?: string;
  snippet?: string;
  lat?: number;
  lng?: number;
  address?: string;
  provider?: 'google_places_new' | 'google_maps_grounding' | 'openstreetmap' | 'google_search' | 'external_web';
  placeId?: string;
  phone?: string;
  rating?: number;
  userRatingCount?: number;
  openNow?: boolean;
  distanceKm?: number;
  primaryType?: string;
  isExternalBusiness?: boolean;
}

export interface NasihResolvedLocation {
  labelAr: string;
  labelEn: string;
  lat?: number;
  lng?: number;
  source: 'explicit_landmark' | 'user_gps' | 'geocoded' | 'unresolved';
  clarificationNeeded?: boolean;
}

export interface NasihStageTimings {
  intentRoutingMs?: number;
  internalMatchingMs?: number;
  locationResolutionMs?: number;
  externalSearchMs?: number;
  visionExtractionMs?: number;
  responseGenerationMs?: number;
  firstVisibleMs?: number;
  totalMs?: number;
  apiCallsCount?: number;
  apiCallsBreakdown?: {
    model: number;
    vision: number;
    webResearch: number;
    places: number;
  };
}

export type NasihPlacesSearchStatus =
  | 'ok'
  | 'unconfigured'
  | 'quota_exceeded'
  | 'unavailable'
  | 'no_results'
  | 'clarification_needed'
  | 'not_needed';

export type NasihWebSearchStatus = 'used' | 'not_needed' | 'failed' | 'unavailable';

export interface NasihMessage {
  scopeDecision?: { classification: 'in_scope' | 'out_of_scope'; reason: string };
  potentialOpportunities?: NasihMatchRecommendation[];
  id: string;
  role: 'user' | 'nasih';
  text: string;
  timestamp: string;
  isStreaming?: boolean;
  isPartial?: boolean;
  isEmergency?: boolean;
  safetyBanner?: string;
  imagePreview?: string;
  imagePreviews?: string[];
  userAudioUrl?: string;
  voiceDurationSec?: number;
  matchedListings?: ListingItem[];
  recommendations?: NasihMatchRecommendation[];
  matchStatus?: NasihMatchStatus;
  mapsSources?: NasihGroundingSource[];
  webSources?: NasihGroundingSource[];
  webSearchQueries?: string[];
  webSearchStatus?: NasihWebSearchStatus;
  placesStatus?: NasihPlacesSearchStatus;
  resolvedLocation?: NasihResolvedLocation;
  clarificationNeeded?: boolean;
  timings?: NasihStageTimings;
  providerUsed?: 'khabeer' | 'gemini';
  modelUsed?: string;
  draft?: NasihDraft;
  drafts?: NasihDraft[];
  valuationResult?: ValuationRecord;
  toolsUsed?: string[];
  audioBase64?: string;
  audioMimeType?: 'audio/wav' | 'audio/mpeg';
  audioChunks?: Array<{ audioBase64: string; mimeType: 'audio/wav' | 'audio/mpeg' }>;
}

export interface PlatformSnapshot {
  listings: ListingItem[];
  circles: CircleRecord[];
  wallet: NebuWallet | null;
  walletHiddenForAccessLevel?: boolean;
  circlesAnonymised?: boolean;
  shipmentsHiddenForAccessLevel?: boolean;
  maatHiddenForAccessLevel?: boolean;
  shipments: WabotiShipment[];
  venues: MeetingVenue[];
  maatOffers: MaatOffer[];
}

export interface InternalPlatformSnapshot extends Omit<PlatformSnapshot, 'wallet'> {
  wallet: NebuWallet;
}

export interface PublishListingResult {
  ok: boolean;
  listing?: ListingItem;
  listingId?: string;
  version?: number;
  error?: string;
}

export interface ServerAccountSession {
  accountId: string;
  displayNameAr: string;
  displayNameEn: string;
  role: UserRole;
  accessTier: AccessTier;
  verificationStatus: VerificationStatus;
  authProvider?: 'google' | 'email' | 'demo' | null;
  emailMasked?: string;
  phoneVerified: boolean;
  kycStatus: 'none' | 'pending' | 'needs_info' | 'approved' | 'expired';
  accountSuspended: boolean;
  consents?: RegistrationConsentRecord;
  isDemoAccount: boolean;
  demoNoticeAr?: string;
  demoNoticeEn?: string;
  createdAt: string;
}

export type EngineRunTargetType = 'listing' | 'private_search';

export type EngineRunStatus =
  | 'ready'
  | 'evaluating'
  | 'active'
  | 'awaiting_match'
  | 'matched'
  | 'paused'
  | 'needs_info'
  | 'finished'
  | 'error';

export type EngineAiMode =
  | 'ai_semantic_and_verified'
  | 'deterministic_fallback_provider_unavailable'
  | 'deterministic_only';

export type EngineProposalKind =
  | 'direct_offer'
  | 'direct_request'
  | 'mutual_exchange'
  | 'one_way_exchange_lead'
  | 'proposed_circle'
  | 'conditional_alternative';

export interface EngineRequirementCheck {
  labelAr: string;
  labelEn: string;
  kind: 'mandatory' | 'preference';
  satisfied: boolean;
  detailAr: string;
  detailEn: string;
}

export interface EngineCostBreakdown {
  itemValueNebu: number | null;
  counterpartyValueNebu: number | null;
  valueDifferenceNebu: number | null;
  estimatedTransportNebu: number | null;
  sourceAr: string;
  sourceEn: string;
}

export interface EngineCircleLeg {
  fromListingId: string;
  fromAccountId: string;
  fromNameAr: string;
  fromNameEn: string;
  fromListingVersion: number;
  toListingId: string;
  toAccountId: string;
  toNameAr: string;
  toNameEn: string;
  toListingVersion: number;
  itemOfferedAr: string;
  itemOfferedEn: string;
  itemValueNebu: number | null;
  executionMode: ExecutionMode;
  isDemoData: boolean;
  linkReasonAr: string;
  linkReasonEn: string;
}

export interface EngineRegisteredParty {
  listingId: string;
  accountId: string;
  nameAr: string;
  nameEn: string;
  neighborhoodAr: string;
  neighborhoodEn: string;
  governorateAr: string;
  governorateEn: string;
  isDemoData: boolean;
  availabilityStatus: ListingItem['availabilityStatus'];
  listingVersion: number;
}

export interface EngineProposal {
  id: string;
  signature: string;
  proposalVersion: number;
  kind: EngineProposalKind;
  status: 'proposed_unapproved' | 'invalidated_source_changed' | 'unavailable_party';
  invalidationReasonAr?: string;
  invalidationReasonEn?: string;
  requiresFreshApproval: boolean;
  titleAr: string;
  titleEn: string;
  reasonAr: string;
  reasonEn: string;
  sourceListingIds: string[];
  sourceListingVersions: Record<string, number>;
  registeredParties: EngineRegisteredParty[];
  matchedConditions: EngineRequirementCheck[];
  missingOrFailedConditions: EngineRequirementCheck[];
  missingDataNotesAr: string[];
  missingDataNotesEn: string[];
  costBreakdown: EngineCostBreakdown;
  circleLegs?: EngineCircleLeg[];
  containsDemoData: boolean;
  aiAssisted: boolean;
  lastVerifiedAt: string;
}

export interface PrivateSearchContext {
  query: string;
  door: DoorType;
  track: TrackType | 'all';
  governorateAr?: string;
  governorateEn?: string;
  executionMode?: ExecutionMode;
  mandatoryRequirementsAr?: string[];
  preferencesAr?: string[];
  maxValueNebu?: number | null;
  haveText?: string;
  needText?: string;
  isPrivate: true;
}

export interface EngineRunCounts {
  direct: number;
  mutual: number;
  circles: number;
  oneWayLeads: number;
  conditionalAlternatives: number;
  totalActionable: number;
}

export interface EngineRun {
  id: string;
  ownerAccountId: string;
  targetType: EngineRunTargetType;
  listingId?: string;
  listingVersion?: number;
  door: DoorType;
  scopeSummaryAr: string;
  scopeSummaryEn: string;
  privateSearchContext?: PrivateSearchContext;
  status: EngineRunStatus;
  aiMode: EngineAiMode;
  aiProviderUsed?: string | null;
  aiModelUsed?: string | null;
  aiErrorNoticeAr?: string;
  aiErrorNoticeEn?: string;
  needsInfoQuestionsAr?: string[];
  needsInfoQuestionsEn?: string[];
  activatedAt: string;
  lastEvaluatedAt: string | null;
  evaluationCount: number;
  runVersion: number;
  proposals: EngineProposal[];
  counts: EngineRunCounts;
  consentScopeAr: string;
  consentScopeEn: string;
}

export interface EngineUpdateNotice {
  id: string;
  signature: string;
  ownerAccountId: string;
  runId: string;
  listingId?: string;
  createdAt: string;
  read: boolean;
  kind:
    | 'engine_activated'
    | 'new_match'
    | 'new_circle'
    | 'source_changed'
    | 'party_unavailable';
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
}

// ===== Discover Value («اكتشف القيمة») Domain Types =====

export type ValuationPurpose = 'have' | 'need';

export type ValuationCategoryFamily =
  | 'goods'
  | 'car'
  | 'education'
  | 'repair'
  | 'service'
  | 'rental_time'
  | 'open';

export type ValuationStatus =
  | 'needs_details'
  | 'checking'
  | 'available'
  | 'insufficient_data'
  | 'stale'
  | 'source_unavailable'
  | 'service_unconfigured';

export type ValuationFreshness =
  | 'fresh_updated'
  | 'available_dated'
  | 'stale'
  | 'unavailable';

export type MarketEvidenceType =
  | 'listed_ad'
  | 'store_or_service_offer'
  | 'verified_completed_transaction';

export type ValuationCondition =
  | 'new'
  | 'used_like_new'
  | 'used_good'
  | 'used_fair'
  | 'needs_repair'
  | 'unspecified';

export type ValuationPricingUnit =
  | 'unit'
  | 'hour_60m'
  | 'session_90m'
  | 'session'
  | 'month'
  | 'visit'
  | 'day'
  | 'task';

export interface ValuationSpecInput {
  purpose: ValuationPurpose;
  categoryFamily: ValuationCategoryFamily;
  title: string;
  description?: string;
  brand?: string;
  model?: string;
  trim?: string;
  year?: number | string;
  mileageKm?: number | string;
  condition?: ValuationCondition;
  defectsOrConditionNote?: string;
  warranty?: 'yes' | 'no' | 'unspecified';
  specsCapacity?: string;
  quantity?: number;
  pricingUnit?: ValuationPricingUnit;
  deliveryOrMode?: ExecutionMode | 'unspecified';
  groupFormat?: 'individual' | 'group' | 'unspecified';
  educationSubject?: string;
  educationLevel?: string;
  qualifications?: string;
  includesSpareParts?: 'included' | 'excluded' | 'unspecified';
  includesVisitFee?: 'included' | 'excluded' | 'unspecified';
  carOrigin?: 'local' | 'imported' | 'unspecified';
  governorate?: string;
  neighborhood?: string;
  currency?: string;
  userProposedValue?: number | null;
  listingId?: string;
  listingVersion?: number;
  listingSide?: 'single' | 'offering' | 'needed';
  isPrivateDraft?: boolean;
}

export interface MarketEvidenceRecord {
  id: string;
  sourceName: string;
  sourceUrl: string;
  title: string;
  snippet?: string;
  priceOriginal: number | null;
  currencyOriginal: string;
  priceEgpNormalized: number | null;
  fxRateApplied?: {
    from: string;
    to: 'EGP';
    rate: number;
    rateDate: string;
  };
  evidenceType: MarketEvidenceType;
  pricingUnit?: ValuationPricingUnit | string;
  conditionLabel?: string;
  locationLabel?: string;
  publishedAt: string | null;
  fetchedAt: string;
  isActive: boolean;
  includedInCalculation: boolean;
  classification: 'exact_comparable' | 'less_similar_alternative' | 'excluded';
  exclusionReasonCode?: string;
  exclusionReasonAr?: string;
  exclusionReasonEn?: string;
  isSimulatedTestData?: boolean;
}

export interface ValuationRangeResult {
  minEgp: number;
  medianEgp: number;
  maxEgp: number;
  currency: 'EGP';
  pricingUnit: ValuationPricingUnit;
  pricingUnitAr: string;
  pricingUnitEn: string;
  methodVersion: string;
  comparableCount: number;
  excludedCount: number;
  alternativeCount: number;
  outliersFilteredCount: number;
  evidenceTypesPresent: MarketEvidenceType[];
  repairBreakdownNoteAr?: string;
  repairBreakdownNoteEn?: string;
}

export interface ValuationUserComparison {
  userValue: number;
  labelKind: 'asking_price' | 'budget';
  relation: 'within_range' | 'above_range' | 'below_range';
  noteAr: string;
  noteEn: string;
  budgetAdjustmentTipsAr?: string[];
  budgetAdjustmentTipsEn?: string[];
}

export interface ValuationRecord {
  id: string;
  cacheKey: string;
  ownerAccountId?: string;
  isPrivateDraft: boolean;
  listingId?: string;
  listingVersion?: number;
  listingSide?: 'single' | 'offering' | 'needed';
  purpose: ValuationPurpose;
  categoryFamily: ValuationCategoryFamily;
  specInput: ValuationSpecInput;
  subjectSummaryAr: string;
  subjectSummaryEn: string;
  status: ValuationStatus;
  freshness: ValuationFreshness;
  headlineStatusAr: string;
  headlineStatusEn: string;
  range: ValuationRangeResult | null;
  quality: 'high' | 'medium' | 'low' | 'insufficient';
  qualityReasonsAr: string[];
  qualityReasonsEn: string[];
  missingDetailQuestionsAr: string[];
  missingDetailQuestionsEn: string[];
  userComparison?: ValuationUserComparison;
  evidence: MarketEvidenceRecord[];
  alternatives: MarketEvidenceRecord[];
  excludedSamples: MarketEvidenceRecord[];
  lastSuccessAt: string | null;
  lastAttemptAt: string;
  lastAttemptErrorAt: string | null;
  lastAttemptErrorAr?: string;
  lastAttemptErrorEn?: string;
  oldestSourceDate: string | null;
  newestSourceDate: string | null;
  sourceConnectorName: string;
  isSimulatedTestData: boolean;
  methodVersion: string;
  cacheHit: boolean;
}

export interface ValuationListingSummary {
  listingId: string;
  listingVersion: number;
  valuationId: string;
  side: 'single' | 'offering' | 'needed';
  status: ValuationStatus;
  freshness: ValuationFreshness;
  range: ValuationRangeResult | null;
  lastSuccessAt: string | null;
  newestSourceDate: string | null;
  sourceConnectorName: string;
  isSimulatedTestData: boolean;
  versionMatchesListing: boolean;
}

export interface DualSideValuationResult {
  offering: ValuationRecord | null;
  needed: ValuationRecord | null;
  indicativeDifference: {
    comparable: boolean;
    differenceMedianEgp: number | null;
    noteAr: string;
    noteEn: string;
  };
}

export interface ValuationSchedulerState {
  enabled: boolean;
  intervalMs: number;
  lastRunAt: string | null;
  lastRunSuccessCount: number;
  lastRunFailedCount: number;
  lastRunSkippedCount: number;
  totalRuns: number;
  nextScheduledAt: string | null;
  isRunning: boolean;
}

export interface DiscoverValueReturnContext {
  source: 'home' | 'door' | 'discover_list' | 'quick_view' | 'nasih';
  doorMode?: DoorType;
  doorSide?: 'single' | 'offering' | 'needed';
  listingId?: string;
  initialPurpose?: ValuationPurpose;
  initialQuery?: string;
  initialDescription?: string;
  initialConditionNote?: string;
  initialGovernorate?: string;
  initialNeighborhood?: string;
  initialProposedValue?: number | null;
  initialCategoryFamily?: ValuationCategoryFamily;
}

export interface SelectedValuationTransfer {
  targetDoor: DoorType;
  targetSide: 'single' | 'offering' | 'needed';
  selectedValue: number | null;
  keepOwnPrice?: boolean;
  valuationId: string;
  valuationRecord: ValuationRecord;
  title?: string;
  description?: string;
  conditionNote?: string;
  governorate?: string;
  neighborhood?: string;
}

