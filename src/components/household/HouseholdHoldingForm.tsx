'use client';

import { useState } from 'react';
import FormModal from '@/components/FormModal';
import { useCommaAmountInput } from '@/hooks/useCommaAmountInput';
import { useEscapeKey } from '@/hooks/useEscapeKey';
import { HouseholdHoldingKind, HouseholdHoldingPayload, HouseholdPayer } from '@/types';
import { HOUSEHOLD_HOLDING_KIND_LABELS, HOUSEHOLD_PAYER_LABELS } from '@/constants/householdConfig';
import { formatSignedAmount, formatRatePercent, holdingDays, profitColorClass, ratePercent } from '@/utils/holdingStats';
import { todayString } from '@/utils/weightDate';

// 투자 현황은 부부 개인 계좌 기준이라 가족(FAMILY)은 선택지에서 뺌 — 백엔드 요청 검증도 같은 규칙
const OWNER_OPTIONS: HouseholdPayer[] = ['JINWOO', 'CHOYOUNG'];
const KIND_OPTIONS: HouseholdHoldingKind[] = ['STOCK', 'CASH'];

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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  useEscapeKey(onClose);

  const isStock = kind === 'STOCK';
  // 0원도 유효한 값(예: 손실 전액/잔액 없음)이라 "비어있지 않은지"로 판단
  const hasEvaluation = evaluationInput.amount !== '';
  const hasPrincipal = principalInput.amount !== '';
  const isValid = isStock ? name.trim().length > 0 && hasPrincipal && hasEvaluation : broker.trim().length > 0 && hasEvaluation;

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
        <>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">매수일 <span className="text-gray-400 font-normal">(처음 산 날)</span></label>
            <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} max={todayString()} className={inputClass} />
            {days !== null && <p className="text-xs text-gray-400 mt-1">보유 {days.toLocaleString('ko-KR')}일</p>}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">투자원금 *</label>
            <input type="text" inputMode="numeric" value={principalInput.amount} onChange={principalInput.handleAmountChange} placeholder="원" className={inputClass} required />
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
