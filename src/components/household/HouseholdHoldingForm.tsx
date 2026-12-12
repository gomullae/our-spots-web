'use client';

import { useState } from 'react';
import FormModal from '@/components/FormModal';
import { useCommaAmountInput } from '@/hooks/useCommaAmountInput';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { HoldingQuote, HouseholdHoldingKind, HouseholdHoldingMarket, HouseholdHoldingPayload, HouseholdPayer } from '@/types';
import { HOUSEHOLD_HOLDING_KIND_LABELS, HOUSEHOLD_HOLDING_MARKET_LABELS, HOUSEHOLD_HOLDING_MARKETS, HOUSEHOLD_HOLDING_SYMBOL_EXAMPLES, HOUSEHOLD_PAYER_LABELS } from '@/constants/householdConfig';
import { householdBudgetApi } from '@/services/api';
import { formatSignedAmount, formatRatePercent, holdingDays, profitColorClass, ratePercent } from '@/utils/holdingStats';
import { todayString } from '@/utils/weightDate';

// 투자 현황은 부부 개인 계좌 기준이라 가족(FAMILY)은 선택지에서 뺌 — 백엔드 요청 검증도 같은 규칙
const OWNER_OPTIONS: HouseholdPayer[] = ['JINWOO', 'CHOYOUNG'];
const KIND_OPTIONS: HouseholdHoldingKind[] = ['STOCK', 'CASH'];

// 수량/매입단가처럼 소수점이 있는 숫자 입력 — 숫자와 점 하나만 남김
function sanitizeDecimal(value: string): string {
  const cleaned = value.replace(/[^0-9.]/g, '');
  const [integer, ...rest] = cleaned.split('.');
  return rest.length > 0 ? `${integer}.${rest.join('')}` : integer;
}

interface HouseholdHoldingFormProps {
  isEditMode?: boolean;
  initialKind?: HouseholdHoldingKind;
  initialOwner?: HouseholdPayer;
  initialName?: string;
  initialBroker?: string;
  initialPrincipal?: number;
  initialEvaluation?: number;
  initialPurchaseDate?: string;
  initialMemo?: string;
  initialMarket?: HouseholdHoldingMarket;
  initialSymbol?: string;
  initialQuantity?: number;
  initialAvgPrice?: number;
  // 수정 모드에서 "마지막 갱신" 안내용
  priceUpdatedAt?: string;
  onSubmit: (data: HouseholdHoldingPayload) => Promise<void>;
  onClose: () => void;
  onDelete?: () => void;
  onHistory?: () => void;
}

export default function HouseholdHoldingForm({
  isEditMode,
  initialKind,
  initialOwner,
  initialName,
  initialBroker,
  initialPrincipal,
  initialEvaluation,
  initialPurchaseDate,
  initialMemo,
  initialMarket,
  initialSymbol,
  initialQuantity,
  initialAvgPrice,
  priceUpdatedAt,
  onSubmit,
  onClose,
  onDelete,
  onHistory,
}: HouseholdHoldingFormProps) {
  const [kind, setKind] = useState<HouseholdHoldingKind>(initialKind ?? 'STOCK');
  const [owner, setOwner] = useState<HouseholdPayer>(initialOwner ?? 'JINWOO');
  const [name, setName] = useState(initialName || '');
  const [broker, setBroker] = useState(initialBroker || '');
  const principalInput = useCommaAmountInput(initialPrincipal);
  const evaluationInput = useCommaAmountInput(initialEvaluation);
  const [purchaseDate, setPurchaseDate] = useState(initialPurchaseDate?.slice(0, 10) || '');
  const [memo, setMemo] = useState(initialMemo || '');
  // 시세 자동 갱신 설정 — market이 비어 있으면 평가금액을 계속 직접 입력하는 수동 종목
  const [market, setMarket] = useState<HouseholdHoldingMarket | ''>(initialMarket ?? '');
  const [symbol, setSymbol] = useState(initialSymbol || '');
  const [quantity, setQuantity] = useState(initialQuantity != null ? String(initialQuantity) : '');
  const [avgPrice, setAvgPrice] = useState(initialAvgPrice != null ? String(initialAvgPrice) : '');
  const [quote, setQuote] = useState<HoldingQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | undefined>();
  const [isQuoting, setIsQuoting] = useState(false);
  // 투자원금은 수량 × 평균 매입단가로 자동 채우되, 사용자가 직접 고치면(수수료/환율 반영) 더 이상 덮어쓰지 않음.
  // 수정 모드에서 저장된 원금이 수량×단가와 다르면 이미 직접 고친 값이라 처음부터 "직접 수정함"으로 시작
  const [principalTouched, setPrincipalTouched] = useState(() => {
    if (initialPrincipal == null) return false;
    return !(initialQuantity != null && initialAvgPrice != null && Math.round(initialQuantity * initialAvgPrice) === initialPrincipal);
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  useEscapeKey(onClose);

  const isStock = kind === 'STOCK';
  // 0원도 유효한 값(예: 손실 전액/잔액 없음)이라 "비어있지 않은지"로 판단
  const hasEvaluation = evaluationInput.amount !== '';
  const hasPrincipal = principalInput.amount !== '';
  const quantityValue = Number(quantity);
  const avgPriceValue = Number(avgPrice);
  const isTracking = isStock && market !== '';
  // 새로 추가하는 종목은 시세 자동 갱신 정보(시장/코드/수량)가 필수 — 이미 등록된 수동 종목을 수정할 땐 "직접 입력"을 그대로 둘 수 있음
  const isTrackingRequired = isStock && !isEditMode;
  // 백엔드 요청 검증(HouseholdHoldingRequest.SYMBOL_PATTERN)과 같은 규칙 — 저장 버튼을 누른 뒤에야 에러가 뜨지 않게 미리 막음
  const isSymbolValid = /^[A-Za-z0-9.\-=]{1,20}$/.test(symbol.trim());
  const isTrackingValid = !isTracking || (isSymbolValid && quantityValue > 0);
  const isValid = isStock
    ? name.trim().length > 0 && hasPrincipal && hasEvaluation && isTrackingValid && (!isTrackingRequired || isTracking)
    : broker.trim().length > 0 && hasEvaluation;

  // 수량/매입단가가 바뀔 때 투자원금(직접 안 고쳤을 때만), 시세를 확인했다면 평가금액도 같이 다시 계산
  const recalc = (nextQuantity: string, nextAvgPrice: string) => {
    const q = Number(nextQuantity);
    const a = Number(nextAvgPrice);
    if (!principalTouched && q > 0 && a > 0) principalInput.setAmountValue(Math.round(q * a));
    if (quote && q > 0) evaluationInput.setAmountValue(Math.round(q * quote.priceKrw));
  };

  const handleQuantityChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = sanitizeDecimal(e.target.value);
    setQuantity(next);
    recalc(next, avgPrice);
  };

  const handleAvgPriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = sanitizeDecimal(e.target.value);
    setAvgPrice(next);
    recalc(quantity, next);
  };

  const handlePrincipalChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPrincipalTouched(true);
    principalInput.handleAmountChange(e);
  };

  const handleMarketChange = (next: HouseholdHoldingMarket | '') => {
    setMarket(next);
    // 시장이 바뀌면 이전 시장 기준으로 확인한 시세는 무효
    setQuote(null);
    setQuoteError(undefined);
  };

  const handleCheckQuote = async () => {
    if (market === '' || !isSymbolValid) return;
    setIsQuoting(true);
    setQuoteError(undefined);
    try {
      const result = await householdBudgetApi.quoteHolding(market, symbol.trim());
      setQuote(result);
      if (quantityValue > 0) evaluationInput.setAmountValue(Math.round(quantityValue * result.priceKrw));
    } catch (err) {
      setQuote(null);
      setQuoteError(err instanceof Error ? err.message : '시세를 가져오지 못했습니다');
    } finally {
      setIsQuoting(false);
    }
  };

  const profit = evaluationInput.amountValue - principalInput.amountValue;
  const rate = ratePercent(profit, principalInput.amountValue);
  const days = holdingDays(purchaseDate || undefined, todayString());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;
    setError(undefined);
    setIsSubmitting(true);
    try {
      await onSubmit({
        kind,
        owner,
        name: isStock ? name.trim() : undefined,
        broker: broker.trim() || undefined,
        principal: isStock ? principalInput.amountValue : undefined,
        evaluation: evaluationInput.amountValue,
        purchaseDate: isStock && purchaseDate ? purchaseDate : undefined,
        memo: memo.trim() || undefined,
        market: isTracking ? (market as HouseholdHoldingMarket) : undefined,
        symbol: isTracking ? symbol.trim().toUpperCase() : undefined,
        quantity: isTracking ? quantityValue : undefined,
        avgPrice: isTracking && avgPriceValue > 0 ? avgPriceValue : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '저장에 실패했습니다');
    } finally {
      setIsSubmitting(false);
    }
  };

  const pillClass = (selected: boolean) =>
    `flex-1 py-2 px-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
      selected ? 'bg-blue-500 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
    }`;
  const inputClass = 'w-full px-3 py-2 border rounded-lg text-base focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <FormModal title={isEditMode ? (isStock ? '투자 종목 수정' : '예수금 수정') : '투자 현황 추가'} onClose={onClose} onSubmit={handleSubmit}>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">구분 *</label>
        <div className="flex gap-2">
          {KIND_OPTIONS.map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={pillClass(kind === k)}>
              {HOUSEHOLD_HOLDING_KIND_LABELS[k]}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">대상자 *</label>
        <div className="flex gap-2">
          {OWNER_OPTIONS.map((o) => (
            <button key={o} type="button" onClick={() => setOwner(o)} className={pillClass(owner === o)}>
              {HOUSEHOLD_PAYER_LABELS[o]}
            </button>
          ))}
        </div>
      </div>

      {isStock && (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">종목명 *</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 삼성전자" className={inputClass} required />
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">증권사{isStock ? '' : ' *'}</label>
        <input type="text" value={broker} onChange={(e) => setBroker(e.target.value)} placeholder="예: 토스증권" className={inputClass} required={!isStock} />
      </div>

      {isStock && (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            시세 자동 갱신 {isTrackingRequired ? '*' : <span className="text-gray-400 font-normal">(선택)</span>}
          </label>
          <div className="flex gap-1.5 flex-wrap">
            {!isTrackingRequired && (
              <button type="button" onClick={() => handleMarketChange('')} className={pillClass(market === '')}>
                직접 입력
              </button>
            )}
            {HOUSEHOLD_HOLDING_MARKETS.map((m) => (
              <button key={m} type="button" onClick={() => handleMarketChange(m)} className={pillClass(market === m)}>
                {HOUSEHOLD_HOLDING_MARKET_LABELS[m]}
              </button>
            ))}
          </div>

          {market !== '' && (
            <div className="mt-2 space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={symbol}
                  onChange={(e) => {
                    setSymbol(e.target.value.toUpperCase());
                    setQuote(null);
                    setQuoteError(undefined);
                  }}
                  placeholder={HOUSEHOLD_HOLDING_SYMBOL_EXAMPLES[market]}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={handleCheckQuote}
                  disabled={!isSymbolValid || isQuoting}
                  className="px-3 rounded-lg bg-gray-900 text-white text-xs font-medium whitespace-nowrap hover:bg-gray-800 disabled:opacity-40 transition-colors"
                >
                  {isQuoting ? '확인 중...' : '시세 확인'}
                </button>
              </div>
              {quote && (
                <p className="text-xs text-green-600">
                  현재가 {Math.round(quote.priceKrw).toLocaleString('ko-KR')}원{quote.fxRate ? ` (환율 ${quote.fxRate.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원 적용)` : ''}
                </p>
              )}
              {symbol.trim() !== '' && !isSymbolValid && (
                <p className="text-xs text-red-500">종목 코드는 영문/숫자만 입력해 주세요 (예: 005930, CPNG, BTC)</p>
              )}
              {quoteError && <p className="text-xs text-red-500">{quoteError}</p>}
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="block text-xs text-gray-500 mb-1">보유 수량 *</label>
                  <input type="text" inputMode="decimal" value={quantity} onChange={handleQuantityChange} placeholder="예: 0.35" className={inputClass} />
                </div>
                <div className="flex-1">
                  <label className="block text-xs text-gray-500 mb-1">평균 매입단가(원)</label>
                  <input type="text" inputMode="decimal" value={avgPrice} onChange={handleAvgPriceChange} placeholder="1주당" className={inputClass} />
                </div>
              </div>
              {quantityValue > 0 && hasEvaluation && (
                <p className="text-xs text-gray-500">
                  현재가(평가금액 ÷ 수량) {Math.round(evaluationInput.amountValue / quantityValue).toLocaleString('ko-KR')}원
                </p>
              )}
              <p className="text-[11px] text-gray-400">저장 후 &ldquo;시세 갱신&rdquo;을 누르면 평가금액이 수량 × 현재가로 자동 계산돼요.</p>
            </div>
          )}
        </div>
      )}

      {isStock && (
        <>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">매수일 <span className="text-gray-400 font-normal">(처음 산 날)</span></label>
            <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} max={todayString()} className={inputClass} />
            {days !== null && <p className="text-xs text-gray-400 mt-1">보유 {days.toLocaleString('ko-KR')}일</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">투자원금 *</label>
            <input type="text" inputMode="numeric" value={principalInput.amount} onChange={handlePrincipalChange} placeholder="원" className={inputClass} required />
          </div>
        </>
      )}

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">{isStock ? '현재 평가금액 *' : '예수금 *'}</label>
        <input type="text" inputMode="numeric" value={evaluationInput.amount} onChange={evaluationInput.handleAmountChange} placeholder="원" className={inputClass} required />
      </div>

      {isStock && hasPrincipal && hasEvaluation && (
        <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs text-gray-500 leading-relaxed">
          손익 <b className={profitColorClass(profit)}>{formatSignedAmount(profit)}</b> · 수익률{' '}
          <b className={profitColorClass(profit)}>{formatRatePercent(rate)}</b> (자동 계산)
          {priceUpdatedAt && <><br />마지막 갱신 {priceUpdatedAt.slice(0, 16).replace('T', ' ').replace(/-/g, '.')}</>}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">비고</label>
        <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="선택" className={inputClass} />
      </div>

      {error && <p className="text-xs text-red-500">{error}</p>}

      <div className="flex gap-2">
        {isEditMode && onHistory && (
          <button type="button" onClick={onHistory} className="px-3 py-2.5 rounded-lg font-medium text-sm text-gray-600 hover:bg-gray-100 transition-colors">
            이력
          </button>
        )}
        {isEditMode && onDelete && (
          <button type="button" onClick={onDelete} className="px-3 py-2.5 rounded-lg font-medium text-sm text-red-600 hover:bg-red-50 transition-colors">
            삭제
          </button>
        )}
        <button
          type="submit"
          disabled={!isValid || isSubmitting}
          className="flex-1 py-2.5 bg-blue-500 text-white rounded-lg font-medium text-sm hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
        >
          {isSubmitting ? '저장 중...' : isEditMode ? '수정' : '저장'}
        </button>
      </div>
    </FormModal>
  );
}
