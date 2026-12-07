import { HouseholdHolding, HouseholdPayer } from '@/types';
import { parseDateString } from '@/utils/weightDate';

// 투자 현황(household_holdings) 계산 모음 — 손익/수익률/보유일은 DB에 저장하지 않고 매번 여기서 계산.
// 수익률과 손익은 종목(STOCK)만 대상이고, 예수금(CASH)은 투자한 돈이 아니라서 계좌 총액에만 더함
// (계좌 총액 = 종목 평가금액 + 예수금 — 화면 합계와 텔레그램 요약, 자산 현황 자동 합산이 전부 이 정의를 씀)

// 이 일수보다 오래 저장(확인)되지 않은 시세는 "오래됨" 표시 — 백엔드 HouseholdHoldingService.STALE_DAYS와 같은 값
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

// 대상자(진우 → 초영 순)별로 묶음 — 종목은 평가금액 큰 순, 보유한 게 하나도 없는 대상자는 아예 안 나옴
export function groupHoldingsByOwner(holdings: HouseholdHolding[]): OwnerHoldingGroup[] {
  return OWNERS.flatMap((owner) => {
    const mine = holdings.filter((h) => h.owner === owner);
    const stocks = mine.filter((h) => h.kind === 'STOCK').sort((a, b) => b.evaluation - a.evaluation || a.id - b.id);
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
  return days > STALE_DAYS;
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
