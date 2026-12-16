import { HouseholdAccount, HouseholdAssetKind, HouseholdAutoDebitSource, HouseholdHoldingKind, HouseholdHoldingMarket, HouseholdPayer, HouseholdSectionType } from '@/types';

export const HOUSEHOLD_SECTION_LABELS: Record<HouseholdSectionType, string> = {
  FIXED_COST: '고정비',
  ASSET: '자산',
  PLANNED_EXPENSE: '지출예정액',
  SUBSCRIPTION: '구독료',
};

export const HOUSEHOLD_SECTIONS: HouseholdSectionType[] = ['FIXED_COST', 'ASSET', 'PLANNED_EXPENSE', 'SUBSCRIPTION'];

export const HOUSEHOLD_ASSET_KIND_LABELS: Record<HouseholdAssetKind, string> = {
  ASSET: '자산',
  LIABILITY: '부채',
};

export const HOUSEHOLD_PAYER_LABELS: Record<HouseholdPayer, string> = {
  JINWOO: '진우',
  CHOYOUNG: '초영',
  FAMILY: '가족',
};

export const HOUSEHOLD_PAYERS: HouseholdPayer[] = ['JINWOO', 'CHOYOUNG', 'FAMILY'];

// 연결계좌/자동이체 — 원래 자유 텍스트였는데, 오타 하나로 고정비 계좌 소계 그룹(fixedCostGroups)이나
// 정렬 기준(sortByAutoDebitAndDebitDay)이 조용히 갈라지는 문제가 있어 PaymentMethod(생활비 결제수단)와
// 동일한 패턴(고정 enum + OTHER)으로 전환(2026-09-02) — 새 계좌/카드가 생기면 이 두 매핑에 한 줄씩만 추가하면 됨
export const HOUSEHOLD_ACCOUNT_LABELS: Record<HouseholdAccount, string> = {
  UTILITY_ACCOUNT: '공과금통장',
  JINWOO_ACCOUNT: '진우통장',
  LIVING_ACCOUNT: '생활비통장',
  OTHER: '기타',
};
export const HOUSEHOLD_ACCOUNTS: HouseholdAccount[] = ['UTILITY_ACCOUNT', 'JINWOO_ACCOUNT', 'LIVING_ACCOUNT', 'OTHER'];

export const HOUSEHOLD_AUTO_DEBIT_LABELS: Record<HouseholdAutoDebitSource, string> = {
  SHINHAN_BANK: '신한은행',
  WOORI_BANK: '우리은행',
  KB_BANK: '국민은행',
  CHOYOUNG_ACCOUNT: '초영통장',
  HYUNDAI_CARD: '현대카드',
  KB_CARD: '국민카드',
  OTHER: '기타',
};
export const HOUSEHOLD_AUTO_DEBIT_SOURCES: HouseholdAutoDebitSource[] = [
  'SHINHAN_BANK',
  'WOORI_BANK',
  'KB_BANK',
  'CHOYOUNG_ACCOUNT',
  'HYUNDAI_CARD',
  'KB_CARD',
  'OTHER',
];

// 카드 좌측 보더 + 금액 텍스트 색 — 가계부 이력 탭의 카테고리 색 관례를 참고해 새 톤으로 지정
export const HOUSEHOLD_ASSET_ACCENT = { border: 'border-blue-400', text: 'text-blue-600', bg: 'bg-blue-50' };
export const HOUSEHOLD_LIABILITY_ACCENT = { border: 'border-red-400', text: 'text-red-600', bg: 'bg-red-50' };

// 투자 현황 — 종목(STOCK)과 증권 계좌의 현금 대기자금(CASH, 예수금)
export const HOUSEHOLD_HOLDING_KIND_LABELS: Record<HouseholdHoldingKind, string> = {
  STOCK: '종목',
  CASH: '예수금(대기자금)',
};

// 자산 현황에 자동 합산돼서 들어가는 줄의 항목명(대상자별 계좌 총액 = 종목 평가금액 + 예수금) —
// 용어를 바꾸고 싶으면 이 함수 한 곳만 고치면 됨
export function holdingAccountAssetLabel(ownerLabel: string): string {
  return `${ownerLabel} 증권 계좌`;
}

// 시세 자동 갱신 시장 — 코드 입력 예시는 폼 placeholder용(백엔드가 시장별로 네이버/Yahoo/업비트 조회로 변환)
export const HOUSEHOLD_HOLDING_MARKET_LABELS: Record<HouseholdHoldingMarket, string> = {
  KR: '국내',
  US: '미국',
  CRYPTO: '코인',
};
export const HOUSEHOLD_HOLDING_MARKETS: HouseholdHoldingMarket[] = ['KR', 'US', 'CRYPTO'];
export const HOUSEHOLD_HOLDING_SYMBOL_EXAMPLES: Record<HouseholdHoldingMarket, string> = {
  KR: '예: 005930 (6자리 종목 코드, 코스피/코스닥 공통)',
  US: '예: CPNG (티커)',
  CRYPTO: '예: BTC, ETH, XRP',
};

// 투자 현황 표의 종목 묶음 — 시장(market)이 곧 묶음이고, 시세 자동 갱신이 설정 안 된 종목은 MANUAL로 맨 뒤에 모음.
// 묶음마다 소계 줄 + 종목 줄에 같은 계열 색 띠를 붙여서 어느 묶음 소속인지 가로 스크롤해도 왼쪽 끝에서 바로 보이게 함.
// 색은 손익 색(빨강/파랑)과 겹치지 않는 보라/청록/주황/회색 — Tailwind가 클래스를 정적으로 찾으므로 문자열을 그대로 적을 것
export type HoldingBucket = HouseholdHoldingMarket | 'MANUAL';
export const HOLDING_BUCKET_ORDER: HoldingBucket[] = ['KR', 'US', 'CRYPTO', 'MANUAL'];
export const HOLDING_BUCKET_LABELS: Record<HoldingBucket, string> = {
  KR: '국내주식',
  US: '미국주식',
  CRYPTO: '코인',
  MANUAL: '직접 입력',
};
export const HOLDING_BUCKET_STYLES: Record<HoldingBucket, { header: string; text: string; headerEdge: string; itemEdge: string }> = {
  KR: { header: 'bg-violet-100', text: 'text-violet-900', headerEdge: 'border-l-4 border-violet-600', itemEdge: 'border-l-4 border-violet-300' },
  US: { header: 'bg-teal-100', text: 'text-teal-900', headerEdge: 'border-l-4 border-teal-600', itemEdge: 'border-l-4 border-teal-300' },
  CRYPTO: { header: 'bg-amber-100', text: 'text-amber-900', headerEdge: 'border-l-4 border-amber-600', itemEdge: 'border-l-4 border-amber-300' },
  MANUAL: { header: 'bg-gray-100', text: 'text-gray-800', headerEdge: 'border-l-4 border-gray-500', itemEdge: 'border-l-4 border-gray-300' },
};
