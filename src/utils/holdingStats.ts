import { HouseholdHolding, HouseholdHoldingMarket, HouseholdPayer } from '@/types';
import { parseDateString } from '@/utils/weightDate';

// 투자 현황(household_holdings) 계산 모음 — 손익/수익률/보유일은 DB에 저장하지 않고 매번 여기서 계산.
// 수익률과 손익은 종목(STOCK)만 대상이고, 예수금(CASH)은 투자한 돈이 아니라서 계좌 총액에만 더함
// (계좌 총액 = 종목 평가금액 + 예수금 — 화면 합계와 텔레그램 요약, 자산 현황 자동 합산이 전부 이 정의를 씀)

// 마지막 저장/시세 갱신 후 이 일수 이상 지난 시세는 "오래됨" 표시 — 백엔드 HouseholdHoldingService.STALE_DAYS와 같은 값
export const STALE_DAYS = 7;

const OWNERS: HouseholdPayer[] = ['JINWOO', 'CHOYOUNG'];

const DAY_MS = 24 * 60 * 60 * 1000;

export interface OwnerHoldingGroup {
  owner: HouseholdPayer;
  stocks: HouseholdHolding[];
  cash: HouseholdHolding[];
  totals: HoldingTotals;
}

export interface HoldingTotals {
  principal: number;
  stockEvaluation: number;
  cashTotal: number;
  accountTotal: number;
  profit: number;
  ratePercent: number | null;
}

export function ratePercent(profit: number, principal: number): number | null {
  return principal > 0 ? (profit * 100) / principal : null;
}

// 표/삭제 확인/이력 제목에 쓰는 이름 — 종목은 종목명 그대로, 예수금은 어느 증권사 계좌의 돈인지 보이게
// "토스증권 예수금"처럼 증권사를 앞에 붙임(예수금은 이름이 항상 "예수금"이라 증권사가 없으면 구분이 안 됨)
export function holdingDisplayName(holding: HouseholdHolding): string {
  return holding.kind === 'CASH' ? `${holding.broker ? `${holding.broker} ` : ''}${holding.name}` : holding.name;
}

export function stockProfit(holding: HouseholdHolding): number {
  return holding.evaluation - (holding.principal ?? 0);
}

export function stockRatePercent(holding: HouseholdHolding): number | null {
  return ratePercent(stockProfit(holding), holding.principal ?? 0);
}

function totalsOf(stocks: HouseholdHolding[], cash: HouseholdHolding[]): HoldingTotals {
  const principal = stocks.reduce((sum, h) => sum + (h.principal ?? 0), 0);
  const stockEvaluation = stocks.reduce((sum, h) => sum + h.evaluation, 0);
  const cashTotal = cash.reduce((sum, h) => sum + h.evaluation, 0);
  const profit = stockEvaluation - principal;
  return { principal, stockEvaluation, cashTotal, accountTotal: stockEvaluation + cashTotal, profit, ratePercent: ratePercent(profit, principal) };
}

// 종목 표시 순서 — 시장별로 코스피 → 코스닥 → 미국 → 코인 순, 시세 자동 갱신 미설정(수동) 종목은 맨 뒤
const MARKET_ORDER: Record<HouseholdHoldingMarket, number> = { KOSPI: 0, KOSDAQ: 1, US: 2, CRYPTO: 3 };
const marketRank = (h: HouseholdHolding) => (h.market ? MARKET_ORDER[h.market] : Object.keys(MARKET_ORDER).length);

// 대상자(진우 → 초영 순)별로 묶음 — 종목은 시장 순(코스피/코스닥/미국/코인/수동) 안에서 투자원금(매입금액) 큰 순(미설정 종목 묶음도 동일),
// 보유한 게 하나도 없는 대상자는 아예 안 나옴
export function groupHoldingsByOwner(holdings: HouseholdHolding[]): OwnerHoldingGroup[] {
  return OWNERS.flatMap((owner) => {
    const mine = holdings.filter((h) => h.owner === owner);
    const stocks = mine
      .filter((h) => h.kind === 'STOCK')
      .sort(
        (a, b) => marketRank(a) - marketRank(b) || (b.principal ?? 0) - (a.principal ?? 0) || b.evaluation - a.evaluation || a.id - b.id
      );
    const cash = mine.filter((h) => h.kind === 'CASH').sort((a, b) => b.evaluation - a.evaluation || a.id - b.id);
    if (stocks.length === 0 && cash.length === 0) return [];
    return [{ owner, stocks, cash, totals: totalsOf(stocks, cash) }];
  });
}

export function totalHoldings(holdings: HouseholdHolding[]): HoldingTotals {
  return totalsOf(
    holdings.filter((h) => h.kind === 'STOCK'),
    holdings.filter((h) => h.kind === 'CASH')
  );
}

// 매수일부터 오늘까지의 일수. 매수일이 없거나 미래 날짜면 null
export function holdingDays(purchaseDate: string | undefined, today: string): number | null {
  if (!purchaseDate) return null;
  const days = Math.round((parseDateString(today).getTime() - parseDateString(purchaseDate).getTime()) / DAY_MS);
  return days >= 0 ? days : null;
}

// priceUpdatedAt은 서버가 내려주는 "2026-12-07T14:20:11.123" 형태 — 날짜 부분만 비교
export function isStaleHolding(priceUpdatedAt: string, today: string): boolean {
  const days = Math.round((parseDateString(today).getTime() - parseDateString(priceUpdatedAt.slice(0, 10)).getTime()) / DAY_MS);
  return days >= STALE_DAYS;
}

// "시세 갱신" 버튼이 건너뛰는 기준 — 마지막 갱신 후 이 시간이 안 지난 종목은 다시 받지 않음(외부 시세 API 호출 절약)
export const REFRESH_INTERVAL_MS = 24 * 60 * 60 * 1000;

// 시세 자동 갱신(시장/코드/수량)이 설정된 종목인지 — 설정 안 된 종목은 평가금액을 계속 손으로 고쳐야 해서 화면에서 주황으로 알려줌
export function isPriceTracked(holding: HouseholdHolding): boolean {
  return Boolean(holding.market && holding.symbol && holding.quantity);
}

// 이번 "시세 갱신"에서 실제로 시세를 받아올 대상 — 자동 갱신 종목 중 마지막 갱신 후 24시간 이상 지난 것
// (priceUpdatedAt은 시간대 표기 없는 서버 로컬 시각 문자열이라 브라우저 로컬 시각으로 해석됨 — 이 앱은 한국 시간대 전제)
export function isRefreshDue(holding: HouseholdHolding, nowMs: number): boolean {
  if (holding.kind !== 'STOCK' || !isPriceTracked(holding)) return false;
  return nowMs - new Date(holding.priceUpdatedAt).getTime() >= REFRESH_INTERVAL_MS;
}

// 주의 표시 사유 — 갱신이 7일 이상 지났거나(stale), 종목인데 자동 갱신이 설정 안 됨(untracked). 둘 다 해당하면 stale 우선
export function holdingAttention(holding: HouseholdHolding, today: string): 'stale' | 'untracked' | null {
  if (isStaleHolding(holding.priceUpdatedAt, today)) return 'stale';
  if (holding.kind === 'STOCK' && !isPriceTracked(holding)) return 'untracked';
  return null;
}

// "+300,000원" / "-100,000원" / "0원"
export function formatSignedAmount(amount: number): string {
  if (amount > 0) return `+${amount.toLocaleString('ko-KR')}원`;
  if (amount < 0) return `-${(-amount).toLocaleString('ko-KR')}원`;
  return '0원';
}

// "+2.4%" / "-6.3%" / "0.0%" / 계산 불가(원금 0)면 "-"
export function formatRatePercent(rate: number | null): string {
  if (rate === null) return '-';
  const text = Math.abs(rate).toFixed(1);
  if (Number(text) === 0) return '0.0%';
  return `${rate > 0 ? '+' : '-'}${text}%`;
}

// 국내 증권 앱 관례 — 상승 빨강, 하락 파랑
export function profitColorClass(amount: number): string {
  if (amount > 0) return 'text-red-500';
  if (amount < 0) return 'text-blue-500';
  return 'text-gray-500';
}

// "2025-10-15" → "2025.10.15"
export function formatDotDate(date: string): string {
  return date.slice(0, 10).replace(/-/g, '.');
}

// "2026-12-07T14:20:11" → "12.07"
export function formatMonthDayDot(iso: string): string {
  return iso.slice(5, 10).replace('-', '.');
}
