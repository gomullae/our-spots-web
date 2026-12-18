export type PlaceType = 'RESTAURANT' | 'KIDS_PLAYGROUND' | 'RELAXATION'
  | 'MY_FOOTPRINT' | 'RECOMMENDED_RESTAURANT' | 'RECOMMENDED_SPOT' | 'OTHER';

export interface Place {
  id: number;
  name: string;
  type: PlaceType;
  address: string;
  latitude: number;
  longitude: number;
  description?: string;
  grade?: number;
  googlePlaceId?: string;
  googleRating?: number;
  googleRatingsTotal?: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  photos: Photo[];
}

// 장소/일정이 공용으로 쓰는 사진 — Cloudflare R2에 업로드된 파일의 메타데이터만 DB/응답에 실림
export type PhotoEntityType = 'PLACE' | 'SCHEDULE_EVENT';

export interface Photo {
  id: number;
  url: string;
  // 목록/썸네일용 축소본 — 이 기능 추가 전에 올라간 사진은 빈 문자열일 수 있어(원본으로 대체 표시)
  thumbnailUrl: string;
  displayOrder: number;
  // 전체공개 여부 — 신규 업로드는 항상 false(비공개)로 시작, 관리자가 "등록 사진 이력"에서 전환
  isPublic: boolean;
}

// 관리자 "등록 사진 이력" 화면 전용 — Photo는 Place와 FK 없이 연결돼있어서 장소명을 서버가 별도로 채워서 내려줌
export interface PhotoAdminEntry {
  id: number;
  placeId: number;
  placeName: string;
  url: string;
  thumbnailUrl: string;
  isPublic: boolean;
  createdAt: string;
}

export interface PhotoPresignResponse {
  uploadUrl: string;
  objectKey: string;
  publicUrl: string;
}

export type PlaceDetail = Place;

export interface Marker {
  id: number;
  name: string;
  type: PlaceType;
  latitude: number;
  longitude: number;
  grade?: number;
  hasPhotos: boolean;
  // 공개 사진이 하나라도 있는지 — hasPhotos는 true인데 이게 false면 "사진은 있지만 전부 비공개"라
  // 마커 배지를 옅은 회색으로 표시함(눌러봐야 비로그인 사용자에겐 안 보인다는 힌트)
  hasPublicPhoto: boolean;
}

export type PlaceRecentSortBy = 'CREATED_AT' | 'UPDATED_AT';

export interface SearchResultPlace {
  label: string;
  name: string;
  category: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
}

export interface WeightRecord {
  id: number;
  recordedDate: string;
  weightKg: number;
  memo?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WeightRecordUpsertPayload {
  recordedDate: string;
  weightKg: number;
  memo?: string;
}

export interface WeightMeta {
  count: number;
  lastModified: string | null;
}

export type PaymentMethod = 'WOW_CARD' | 'KB_CARD' | 'WOORI_CARD' | 'HYUNDAI_CARD' | 'JINWOO_IEUM_CARD' | 'CHOYOUNG_IEUM_CARD' | 'CHOYOUNG_PAYMENT' | 'OTHER' | 'SUBSIDY';
export type ExpenseCategory = 'FOOD' | 'LIVING' | 'IRREGULAR';

export interface ExpenseRecord {
  id: number;
  expenseDate: string;
  paymentMethod: PaymentMethod;
  category: ExpenseCategory;
  merchant: string;
  amount: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface ExpenseRecordPayload {
  expenseDate: string;
  paymentMethod: PaymentMethod;
  category: ExpenseCategory;
  merchant: string;
  amount: number;
}

export interface ExpenseMeta {
  count: number;
  lastModified: string | null;
}

export type BackupTable =
  | 'PLACES'
  | 'EXPENSE_RECORDS'
  | 'WEIGHT_RECORDS'
  | 'LOGIN_ATTEMPTS'
  | 'FEEDBACKS'
  | 'ERROR_LOGS'
  | 'ACCESS_DENIED_LOGS'
  | 'SCHEDULE_EVENTS'
  | 'HOUSEHOLD_INCOMES'
  | 'HOUSEHOLD_BUDGET_ITEMS'
  | 'HOUSEHOLD_HISTORY'
  | 'HOUSEHOLD_HOLDINGS'
  | 'HOUSEHOLD_HOLDING_HISTORY';
export type BackupPeriod = 'ALL' | 'RECENT_3_MONTHS';

export type ScheduleCategory =
  | 'COMMON'
  | 'SHARED'
  | 'MUST_CHECK'
  | 'JINWOO'
  | 'CHOYOUNG'
  | 'WORK_FROM_HOME'
  | 'HOLIDAY'
  | 'TRAVEL'
  | 'ANNIVERSARY';

export interface ScheduleMemo {
  id: number;
  content: string;
  createdAt: string;
}

export interface ScheduleEvent {
  id: number;
  title: string;
  category: ScheduleCategory;
  startAt: string;
  endAt: string;
  allDay: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  photos: Photo[];
  memos: ScheduleMemo[];
}

export interface ScheduleEventPayload {
  title: string;
  category: ScheduleCategory;
  startAt: string;
  endAt: string;
  allDay: boolean;
  // 이 저장에 새로 딸려 들어오는(아직 confirm 안 된) 사진 개수 — 텔레그램 알림에 "사진 N장 추가됨"
  // 한 줄을 넣기 위한 신호일 뿐 DB에 저장되는 값이 아님(ScheduleEventRequest.newPhotoCount 참고)
  newPhotoCount?: number;
}

export interface ScheduleMeta {
  count: number;
  lastModified: string | null;
}

export interface TableData {
  headers: string[];
  rows: (string | number | boolean | null)[][];
}

// 가계 현황("Our Budget" 4번째 탭) — 금액은 백엔드에서 DB엔 암호화 저장되지만 API 응답은 평문 숫자로 내려옴
export type HouseholdSectionType = 'FIXED_COST' | 'ASSET' | 'PLANNED_EXPENSE' | 'SUBSCRIPTION';
export type HouseholdAssetKind = 'ASSET' | 'LIABILITY';
export type HouseholdPayer = 'JINWOO' | 'CHOYOUNG' | 'FAMILY';
export type HouseholdAccount = 'UTILITY_ACCOUNT' | 'JINWOO_ACCOUNT' | 'LIVING_ACCOUNT' | 'OTHER';
export type HouseholdAutoDebitSource = 'SHINHAN_BANK' | 'WOORI_BANK' | 'KB_BANK' | 'CHOYOUNG_ACCOUNT' | 'HYUNDAI_CARD' | 'KB_CARD' | 'OTHER';
// REFRESH: 투자 종목 시세 갱신으로 평가금액만 바뀐 이력(투자 현황 이력 전용)
export type HouseholdHistoryAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE' | 'REFRESH';

export interface HouseholdIncome {
  id: number;
  label: string;
  amount: number;
  memo?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface HouseholdIncomePayload {
  label: string;
  amount: number;
  memo?: string;
}

export interface HouseholdBudgetItem {
  id: number;
  sectionType: HouseholdSectionType;
  assetKind?: HouseholdAssetKind;
  label: string;
  vendor?: string;
  amount: number;
  payer?: HouseholdPayer;
  autoDebitBank?: HouseholdAutoDebitSource;
  debitDay?: number;
  account?: HouseholdAccount;
  plannedMonth?: string;
  memo?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

export interface HouseholdBudgetItemPayload {
  sectionType: HouseholdSectionType;
  assetKind?: HouseholdAssetKind;
  label: string;
  vendor?: string;
  amount: number;
  payer?: HouseholdPayer;
  autoDebitBank?: HouseholdAutoDebitSource;
  debitDay?: number;
  account?: HouseholdAccount;
  plannedMonth?: string;
  memo?: string;
}

// 투자 현황 — STOCK은 종목(투자원금/평가금액으로 손익 계산), CASH는 증권 계좌의 예수금(원금·매수일 없음)
export type HouseholdHoldingKind = 'STOCK' | 'CASH';

// 시세 자동 갱신용 시장 — 국내(코스피/코스닥 통합, 주식·ETF), 미국(달러→원화 환산), 코인(거래소 현물)
export type HouseholdHoldingMarket = 'KR' | 'US' | 'CRYPTO';

export interface HouseholdHolding {
  id: number;
  kind: HouseholdHoldingKind;
  owner: HouseholdPayer;
  name: string;
  broker?: string;
  principal?: number;
  evaluation: number;
  purchaseDate?: string;
  priceUpdatedAt: string;
  memo?: string;
  // 시장/코드/수량이 있으면 "시세 갱신"으로 평가금액이 자동 계산되는 종목, 없으면 수동 입력 종목
  market?: HouseholdHoldingMarket;
  symbol?: string;
  quantity?: number;
  avgPrice?: number;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
}

// 폼의 "시세 확인" 응답 — 원화 환산 현재가(미국 주식은 환율 적용 후)와 적용 환율(원화 종목은 없음)
export interface HoldingQuote {
  priceKrw: number;
  fxRate?: number;
}

// 종목 하나 "시세 갱신" 결과 — 새 평가금액, 값이 실제로 바뀌었는지, 적용한 환율(미국 종목만)
export interface HoldingPriceRefreshResult {
  evaluation: number;
  changed: boolean;
  fxRate?: number;
}

export interface HouseholdHoldingPayload {
  kind: HouseholdHoldingKind;
  owner: HouseholdPayer;
  name?: string;
  broker?: string;
  principal?: number;
  evaluation: number;
  purchaseDate?: string;
  memo?: string;
  market?: HouseholdHoldingMarket;
  symbol?: string;
  quantity?: number;
  avgPrice?: number;
}

export interface HouseholdHoldingHistoryEntry {
  id: number;
  action: HouseholdHistoryAction;
  kind: HouseholdHoldingKind;
  owner: HouseholdPayer;
  name: string;
  broker?: string;
  principal?: number;
  evaluation: number;
  purchaseDate?: string;
  memo?: string;
  createdAt: string;
}

export interface HouseholdBudgetOverview {
  incomes: HouseholdIncome[];
  items: HouseholdBudgetItem[];
  // 투자 현황 도입 전에 저장된 localStorage 캐시에는 이 필드가 없을 수 있어서 optional — 읽는 쪽에서 ?? [] 처리
  holdings?: HouseholdHolding[];
}

export interface HouseholdBudgetMeta {
  count: number;
  lastModified: string | null;
}

export interface HouseholdHistoryEntry {
  id: number;
  action: HouseholdHistoryAction;
  sectionType?: HouseholdSectionType;
  assetKind?: HouseholdAssetKind;
  label: string;
  vendor?: string;
  amount: number;
  payer?: HouseholdPayer;
  autoDebitBank?: HouseholdAutoDebitSource;
  debitDay?: number;
  account?: HouseholdAccount;
  plannedMonth?: string;
  memo?: string;
  createdAt: string;
}
