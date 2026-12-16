'use client';

import { useMemo, useState } from 'react';
import HouseholdIncomeForm from './HouseholdIncomeForm';
import HouseholdItemForm from './HouseholdItemForm';
import HouseholdHistoryModal from './HouseholdHistoryModal';
import HouseholdHoldingForm from './HouseholdHoldingForm';
import { RefreshIcon } from '@/components/icons';
import { Toast } from '@/hooks/useToast';
import { useCachedFetch } from '@/hooks/useCachedFetch';
import { householdBudgetApi } from '@/services/api';
import { HouseholdAssetKind, HouseholdBudgetItem, HouseholdBudgetItemPayload, HouseholdBudgetOverview, HouseholdHolding, HouseholdHoldingPayload, HouseholdIncome, HouseholdIncomePayload, HouseholdPayer, HouseholdSectionType } from '@/types';
import { HOLDING_BUCKET_LABELS, HOLDING_BUCKET_STYLES, HOUSEHOLD_ACCOUNT_LABELS, HOUSEHOLD_ASSET_KIND_LABELS, HOUSEHOLD_AUTO_DEBIT_LABELS, HOUSEHOLD_PAYER_LABELS, holdingAccountAssetLabel } from '@/constants/householdConfig';
import { formatAmount, formatAmountAsDeduction } from '@/utils/expenseFormat';
import { isSameHouseholdMeta, readHouseholdCache, writeHouseholdCache } from '@/utils/householdCache';
import { groupByFirstOccurrence, rankByFirstOccurrence } from '@/utils/groupByFirstOccurrence';
import {
  formatDotDate,
  formatMonthDayDot,
  formatRatePercent,
  formatSignedAmount,
  groupHoldingsByOwner,
  holdingDays,
  holdingDisplayName,
  holdingAttention,
  isPriceTracked,
  isRefreshDue,
  isStaleHolding,
  profitColorClass,
  stockProfit,
  stockRatePercent,
  totalHoldings,
} from '@/utils/holdingStats';
import { todayString } from '@/utils/weightDate';

interface HouseholdBudgetTabProps {
  showToast: (message: string, type?: Toast['type']) => void;
  showConfirm: (message: string, onConfirm: () => void, isDestructive?: boolean, confirmLabel?: string) => void;
}

type ItemFormState = { mode: 'new'; sectionType: HouseholdSectionType } | HouseholdBudgetItem;
type IncomeFormState = 'new' | HouseholdIncome;
type HistoryTarget = { kind: 'income' | 'item' | 'holding'; id: number; label: string };
type HoldingFormState = 'new' | HouseholdHolding;

// 자산 현황 표의 한 줄 — 직접 입력한 자산/부채 항목(item)과, 투자 현황에서 자동 합산해 만든 "증권 계좌" 줄(item 없음)을
// 같은 모양으로 다루기 위한 중간 표현. 자동 합산 줄은 DB에 저장되지 않고 화면에서만 계산됨
interface AssetRow {
  key: string;
  assetKind: HouseholdAssetKind;
  label: string;
  amount: number;
  payer?: HouseholdPayer;
  vendor?: string;
  memo?: string;
  item?: HouseholdBudgetItem;
  isAuto?: boolean;
}

// 고정비 계좌 소계 내부 정렬: 1차 자동이체(autoDebitBank) 값별로 묶고(그룹 등장 순서는 그 값이 처음
// 나타난 항목의 id 기준 — 데이터 등록순). 자동이체가 없는 그룹은 2차로 금액 내림차순, 있는 그룹은 2차로
// 이체일이 있는 항목이 먼저·없는 항목이 나중, 3차로 이체일이 있는 항목끼리는 1일에 가까운 순 오름차순,
// 이체일까지 같으면 금액 내림차순
function sortByAutoDebitAndDebitDay(groupItems: HouseholdBudgetItem[]): HouseholdBudgetItem[] {
  const bankOrder = rankByFirstOccurrence(groupItems, (i) => i.autoDebitBank || '', (i) => i.id);
  return [...groupItems].sort((a, b) => {
    const bankA = bankOrder.get(a.autoDebitBank || '') ?? 0;
    const bankB = bankOrder.get(b.autoDebitBank || '') ?? 0;
    if (bankA !== bankB) return bankA - bankB;
    if (!a.autoDebitBank && !b.autoDebitBank) return b.amount - a.amount || a.id - b.id;
    if (a.debitDay == null && b.debitDay == null) return b.amount - a.amount || a.id - b.id;
    if (a.debitDay == null) return 1;
    if (b.debitDay == null) return -1;
    return a.debitDay - b.debitDay || b.amount - a.amount || a.id - b.id;
  });
}

const EMPTY_HOLDINGS: HouseholdHolding[] = [];
const EMPTY_OVERVIEW: HouseholdBudgetOverview = { incomes: [], items: [], holdings: EMPTY_HOLDINGS };

// "Our Budget" 4번째 탭 "가계 현황" — 원본 스프레드시트("하민이 가족 가계부")의 표 양식과 섹션 순서를 그대로 재현:
// 요약 → 고정비 → 자산 현황 → 지출예정액 → 구독료. 각 표는 LogHistoryTab의 표 스타일(overflow-x-auto +
// min-w-full text-xs)을 그대로 재사용 — 컬럼이 많아서 모바일에서는 가로 스크롤로 봄
export default function HouseholdBudgetTab({ showToast, showConfirm }: HouseholdBudgetTabProps) {
  // 마운트 시점 + visibilitychange 재검증 + CRUD 성공 후 재조회를 useCachedFetch 하나로 통일
  // (체중 관리 페이지와 거의 동일하게 복붙돼 있던 코드 — 캐시 유효성 검증/레이스 가드 로직은 그쪽 hook 참고)
  const { data: overview, isLoading, refetch: fetchAll } = useCachedFetch({
    initialData: EMPTY_OVERVIEW,
    readCache: () => {
      const cache = readHouseholdCache();
      return cache ? { meta: cache.meta, data: cache.overview } : null;
    },
    writeCache: ({ meta, data }) => writeHouseholdCache({ meta, overview: data }),
    isSameMeta: isSameHouseholdMeta,
    fetchMeta: () => householdBudgetApi.getMeta(),
    fetchData: () => householdBudgetApi.getOverview(),
    onError: (message) => showToast(message, 'error'),
  });
  const { incomes, items } = overview;
  // 투자 현황 도입 전 localStorage 캐시에는 holdings가 없을 수 있음
  const holdings = overview.holdings ?? EMPTY_HOLDINGS;

  const [incomeForm, setIncomeForm] = useState<IncomeFormState | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);
  const [historyTarget, setHistoryTarget] = useState<HistoryTarget | null>(null);
  const [holdingForm, setHoldingForm] = useState<HoldingFormState | null>(null);
  const [isSendingSummary, setIsSendingSummary] = useState(false);
  // 시세 갱신 진행 상황(done/total) — null이면 진행 중 아님
  // 행 옆 새로고침 아이콘으로 개별 갱신 중인 종목 id
  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [refreshProgress, setRefreshProgress] = useState<{ done: number; total: number } | null>(null);

  // ===== 계산 ===== 폼 열기/닫기 등 items/incomes와 무관한 리렌더에서는 다시 계산하지 않도록 useMemo로 묶음
  const {
    fixedCostGroups,
    totalFixedCost,
    balance,
    assetGroups,
    netWorth,
    holdingGroups,
    holdingTotals,
    plannedItems,
    subscriptionItems,
  } = useMemo(() => {
    const totalIncome = incomes.reduce((sum, i) => sum + i.amount, 0);

    // 계좌(account)별로 그룹핑 — 어떤 항목이 어느 계좌 소계에 속하는지는 항목 이름을 하드코딩하지 않고
    // 항상 item.account 데이터로만 판단. 계좌 순서는 그 계좌에 속한 항목 중 가장 먼저 등록된(id가 가장 작은)
    // 항목 기준으로 정해서, 원본 스프레드시트의 계좌 블록 순서(공과금통장 → 진우통장 → 생활비통장)와 자연히 일치함
    const fixedCostGrouped = groupByFirstOccurrence(
      items.filter((i) => i.sectionType === 'FIXED_COST'),
      (i) => (i.account ? HOUSEHOLD_ACCOUNT_LABELS[i.account] : '미분류'),
      (i) => i.id
    );
    const fixedCostGroups = [...fixedCostGrouped.entries()].map(([account, groupItemsRaw]) => {
      const groupItems = sortByAutoDebitAndDebitDay(groupItemsRaw);
      const total = groupItems.reduce((sum, i) => sum + i.amount, 0);
      // 공과금통장처럼 한 계좌에 일단 다 모였다가, 초영 대상분만 초영통장으로 다시 이체되는 구조를 표현하기 위한 서브 집계
      const choyoungTotal = groupItems.filter((i) => i.payer === 'CHOYOUNG').reduce((sum, i) => sum + i.amount, 0);
      return { account, items: groupItems, total, choyoungTotal };
    });
    const totalFixedCost = fixedCostGroups.reduce((sum, g) => sum + g.total, 0);
    const balance = totalIncome - totalFixedCost;

    // 투자 현황(종목+예수금)을 대상자별로 묶음 — 아래 자산 현황의 "증권 계좌" 자동 합산 줄과 투자 현황 표가 같이 씀
    const holdingGroups = groupHoldingsByOwner(holdings);
    const holdingTotals = totalHoldings(holdings);

    // 자산 현황의 대상자별 "증권 계좌" 줄 = 투자 현황의 계좌 총액(종목 평가금액 + 예수금) 자동 합산 — 같은 돈을 자산 현황과
    // 투자 현황에 따로 입력하면 이중 집계되므로, 투자 현황이 유일한 입력처고 이 줄은 계산 결과만 보여줌
    const holdingAssetRows: AssetRow[] = holdingGroups.map((g) => ({
      key: `holding-${g.owner}`,
      assetKind: 'ASSET',
      label: holdingAccountAssetLabel(HOUSEHOLD_PAYER_LABELS[g.owner]),
      amount: g.totals.accountTotal,
      payer: g.owner,
      vendor: [...new Set([...g.buckets.flatMap((b) => b.stocks), ...g.cash].map((h) => h.broker).filter((b): b is string => !!b))].join(', ') || undefined,
      isAuto: true,
    }));

    // 자산도 동일한 패턴 — assetKind(ASSET/LIABILITY)로 그룹핑. 자본/부채 각각 금액 큰 순(같으면 등록순, 자동 합산 줄은 뒤)
    const assetGroups = (['ASSET', 'LIABILITY'] as const).map((kind) => {
      const manualRows: AssetRow[] = items
        .filter((i) => i.sectionType === 'ASSET' && i.assetKind === kind)
        .map((item) => ({ key: `item-${item.id}`, assetKind: kind, label: item.label, amount: item.amount, payer: item.payer, vendor: item.vendor, memo: item.memo, item }));
      const rows = [...manualRows, ...(kind === 'ASSET' ? holdingAssetRows : [])].sort(
        (a, b) => b.amount - a.amount || (a.item?.id ?? Number.MAX_SAFE_INTEGER) - (b.item?.id ?? Number.MAX_SAFE_INTEGER)
      );
      const total = rows.reduce((sum, r) => sum + r.amount, 0);
      return { kind, rows, total };
    });
    const totalAssets = assetGroups.find((g) => g.kind === 'ASSET')?.total ?? 0;
    const totalLiabilities = assetGroups.find((g) => g.kind === 'LIABILITY')?.total ?? 0;
    const netWorth = totalAssets - totalLiabilities;

    const plannedItems = [...items.filter((i) => i.sectionType === 'PLANNED_EXPENSE')]
      .sort((a, b) => (a.plannedMonth || '').localeCompare(b.plannedMonth || ''));

    // 1차: 대상자별로 묶기(그룹 등장 순서는 그 대상자가 처음 등장한 항목의 id 기준 — 데이터 등록순).
    // 2차(같은 대상자 안에서): 이체일이 있는 항목이 먼저(1일에 가까운 순 오름차순), 없는 항목은 뒤에 금액 내림차순
    const subscriptionRaw = items.filter((i) => i.sectionType === 'SUBSCRIPTION');
    const payerOrder = rankByFirstOccurrence(subscriptionRaw, (i) => i.payer || '', (i) => i.id);
    const subscriptionItems = [...subscriptionRaw].sort((a, b) => {
      const payerA = payerOrder.get(a.payer || '') ?? 0;
      const payerB = payerOrder.get(b.payer || '') ?? 0;
      if (payerA !== payerB) return payerA - payerB;
      if (a.debitDay != null && b.debitDay != null) return a.debitDay - b.debitDay || a.id - b.id;
      if (a.debitDay != null) return -1;
      if (b.debitDay != null) return 1;
      return b.amount - a.amount || a.id - b.id;
    });

    return { fixedCostGroups, totalFixedCost, balance, assetGroups, netWorth, holdingGroups, holdingTotals, plannedItems, subscriptionItems };
  }, [incomes, items, holdings]);

  // ===== 수입 CRUD ===== (저장/삭제 성공 후엔 로컬 patch 대신 fetchAll()로 서버에서 통째로 다시 받아옴)
  const handleCreateIncome = async (data: HouseholdIncomePayload) => {
    await householdBudgetApi.createIncome(data);
    fetchAll();
    showToast('등록했습니다', 'success');
  };

  const handleUpdateIncome = async (data: HouseholdIncomePayload) => {
    if (!incomeForm || incomeForm === 'new') return;
    await householdBudgetApi.updateIncome(incomeForm.id, data);
    fetchAll();
    showToast('수정했습니다', 'success');
  };

  const handleDeleteIncome = (income: HouseholdIncome) => {
    showConfirm(`"${income.label}"을(를) 삭제하시겠습니까?`, async () => {
      try {
        await householdBudgetApi.deleteIncome(income.id);
        fetchAll();
        setIncomeForm(null);
        showToast('삭제했습니다', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '삭제에 실패했습니다', 'error');
      }
    }, true);
  };

  // ===== 예산 항목 CRUD =====
  const handleCreateItem = async (data: HouseholdBudgetItemPayload) => {
    await householdBudgetApi.createItem(data);
    fetchAll();
    showToast('등록했습니다', 'success');
  };

  const handleUpdateItem = async (data: HouseholdBudgetItemPayload) => {
    if (!itemForm || 'mode' in itemForm) return;
    await householdBudgetApi.updateItem(itemForm.id, data);
    fetchAll();
    showToast('수정했습니다', 'success');
  };

  const handleDeleteItem = (item: HouseholdBudgetItem) => {
    showConfirm(`"${item.label}"을(를) 삭제하시겠습니까?`, async () => {
      try {
        await householdBudgetApi.deleteItem(item.id);
        fetchAll();
        setItemForm(null);
        showToast('삭제했습니다', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '삭제에 실패했습니다', 'error');
      }
    }, true);
  };

  // ===== 투자 현황 CRUD =====
  const handleCreateHolding = async (data: HouseholdHoldingPayload) => {
    await householdBudgetApi.createHolding(data);
    fetchAll();
    showToast('등록했습니다', 'success');
  };

  const handleUpdateHolding = async (data: HouseholdHoldingPayload) => {
    if (!holdingForm || holdingForm === 'new') return;
    await householdBudgetApi.updateHolding(holdingForm.id, data);
    fetchAll();
    showToast('수정했습니다', 'success');
  };

  const handleDeleteHolding = (holding: HouseholdHolding) => {
    showConfirm(`"${holdingDisplayName(holding)}"을(를) 삭제하시겠습니까?`, async () => {
      try {
        await householdBudgetApi.deleteHolding(holding.id);
        fetchAll();
        setHoldingForm(null);
        showToast('삭제했습니다', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '삭제에 실패했습니다', 'error');
      }
    }, true);
  };

  // 시세 자동 갱신 종목 중 마지막 갱신 후 24시간 이상 지난 것만 종목마다 순서대로 갱신하면서 진행률(3/9)을 보여줌.
  // 실패한 종목은 갱신 시각이 안 바뀌어서 다음에 누르면 자동으로 다시 대상이 됨.
  // 대상이 하나도 없으면(전부 24시간 안에 갱신됨) 확인 창을 띄우고, 확인하면 이번 한 번은 자동 갱신 종목 전체를 갱신
  const handleRefreshPrices = () => {
    const due = holdings.filter((h) => isRefreshDue(h, Date.now()));
    if (due.length > 0) {
      void runRefresh(due);
      return;
    }
    const tracked = holdings.filter((h) => h.kind === 'STOCK' && isPriceTracked(h));
    if (tracked.length === 0) {
      showToast('시세 자동 갱신이 설정된 종목이 없어요', 'info');
      return;
    }
    showConfirm('모든 종목이 24시간 안에 갱신됐어요.\n그래도 다시 갱신할까요?', () => void runRefresh(tracked), false, '갱신');
  };

  const runRefresh = async (targets: HouseholdHolding[]) => {
    setRefreshProgress({ done: 0, total: targets.length });
    const failedNames: string[] = [];
    let fxRate: number | undefined;
    for (const [index, target] of targets.entries()) {
      try {
        const result = await householdBudgetApi.refreshHoldingPrice(target.id);
        if (result.fxRate) fxRate = result.fxRate;
      } catch {
        failedNames.push(target.name);
      }
      setRefreshProgress({ done: index + 1, total: targets.length });
    }
    setRefreshProgress(null);
    await fetchAll();

    const updated = targets.length - failedNames.length;
    if (failedNames.length > 0) {
      showToast(`${targets.length}개 중 ${updated}개 갱신, 실패: ${failedNames.join(', ')}`, 'error');
    } else {
      const fx = fxRate ? ` (환율 ${fxRate.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원)` : '';
      showToast(`${updated}개 종목 시세를 갱신했습니다${fx}`, 'success');
    }
  };

  // 행 옆 새로고침 아이콘 — 24시간 규칙과 상관없이 이 종목 하나만 바로 갱신
  const handleRefreshOne = async (holding: HouseholdHolding) => {
    setRefreshingId(holding.id);
    try {
      const result = await householdBudgetApi.refreshHoldingPrice(holding.id);
      await fetchAll();
      showToast(`${holding.name} 시세를 갱신했습니다${result.changed ? '' : ' (변동 없음)'}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '시세 갱신에 실패했습니다', 'error');
    } finally {
      setRefreshingId(null);
    }
  };

  // 가계부 "정산 보내기"처럼 업데이트를 다 끝낸 뒤 한 번만 누르는 수동 전송(수정할 때마다 자동으로 보내지 않음)
  const handleSendSummary = async () => {
    if (holdings.length === 0) {
      showToast('보낼 투자 현황이 없습니다', 'error');
      return;
    }
    setIsSendingSummary(true);
    try {
      await householdBudgetApi.sendHoldingSummary();
      showToast('텔레그램으로 전송했습니다', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '전송에 실패했습니다', 'error');
    } finally {
      setIsSendingSummary(false);
    }
  };

  if (isLoading) return <p className="text-sm text-gray-400 text-center py-10">불러오는 중...</p>;

  // 보유일/갱신일 경과 계산 기준(렌더마다 한 번)
  const today = todayString();
  // 이번에 갱신할 종목 수(24시간 이상 지난 자동 갱신 종목) — 버튼 라벨/활성 여부용
  const refreshDueCount = holdings.filter((h) => isRefreshDue(h, Date.now())).length;

  // TS가 'mode' in 체크로 알아서 HouseholdBudgetItem으로 좁혀줘서 'as HouseholdBudgetItem' 캐스팅 없이 씀
  const editItem = itemForm && !('mode' in itemForm) ? itemForm : null;

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-5">
      <SectionHeader title="요약" onAdd={() => setIncomeForm('new')} addLabel="+ 수입 추가" />
      <Table headers={['구분', '금액', '비고']}>
        {incomes.map((income) => (
          <ItemRow
            key={income.id}
            cells={[income.label, <span key="amount" className="block text-right">{formatAmount(income.amount)}</span>]}
            memo={income.memo}
            onClick={() => setIncomeForm(income)}
          />
        ))}
        <tr className="bg-gray-50 font-medium">
          <Td>고정비</Td>
          <Td className="text-right text-gray-500">{formatAmountAsDeduction(totalFixedCost)}</Td>
          <Td></Td>
        </tr>
        <tr className="bg-blue-50 font-medium">
          <Td>잔액</Td>
          <Td className={`text-right ${balance >= 0 ? 'text-blue-600' : 'text-red-600'}`}>{formatAmount(balance)}</Td>
          <Td>카카오뱅크 비상금 통장으로 이체</Td>
        </tr>
      </Table>

      <SectionHeader
        title="고정비"
        onAdd={() => setItemForm({ mode: 'new', sectionType: 'FIXED_COST' })}
        addLabel="+ 고정비 추가"
      />
      <Table headers={['항목명', '업체명', '금액', '대상자', '자동이체', '이체일', '비고']}>
        <tr className="bg-gray-50 font-medium">
          <Td colSpan={2}>고정비 총계</Td>
          <Td className="text-right">{formatAmount(totalFixedCost)}</Td>
          <Td colSpan={4}></Td>
        </tr>
        {fixedCostGroups.flatMap(({ account, items: groupItems, total, choyoungTotal }) => {
          const renderItem = (item: HouseholdBudgetItem) => (
            <ItemRow
              key={item.id}
              cells={[
                item.label,
                item.vendor || '',
                <span key="amount" className="block text-right">{formatAmount(item.amount)}</span>,
                item.payer ? HOUSEHOLD_PAYER_LABELS[item.payer] : '',
                item.autoDebitBank ? HOUSEHOLD_AUTO_DEBIT_LABELS[item.autoDebitBank] : '',
                item.debitDay != null ? `${item.debitDay}일` : '',
              ]}
              memo={item.memo}
              onClick={() => setItemForm(item)}
            />
          );
          // 초영통장 서브라인은 초영 대상 항목들 바로 아래, 나머지 항목들 위에 위치 — 그 서브라인이
          // 어떤 항목들의 합인지 시각적으로 바로 이어지게 하기 위함
          const choyoungItems = groupItems.filter((item) => item.payer === 'CHOYOUNG');
          const otherItems = groupItems.filter((item) => item.payer !== 'CHOYOUNG');
          return [
            <tr key={`${account}-header`} className="bg-gray-100 font-medium border-t-2 border-gray-200">
              <Td colSpan={2}>{account} 소계</Td>
              <Td className="text-right">{formatAmount(total)}</Td>
              <Td colSpan={4}></Td>
            </tr>,
            ...choyoungItems.map(renderItem),
            ...(choyoungTotal > 0
              ? [
                  <tr key={`${account}-choyoung`} className="bg-gray-50 text-gray-500">
                    <Td colSpan={2} className="pl-4">└ 초영통장 소계</Td>
                    <Td className="text-right">{formatAmount(choyoungTotal)}</Td>
                    <Td colSpan={4}></Td>
                  </tr>,
                ]
              : []),
            ...otherItems.map(renderItem),
          ];
        })}
      </Table>

      <SectionHeader
        title="자산 현황"
        onAdd={() => setItemForm({ mode: 'new', sectionType: 'ASSET' })}
        addLabel="+ 자산/부채 추가"
      />
      <Table headers={['자산구분', '항목명', '금액', '대상자', '업체명', '비고']}>
        <tr className="bg-blue-50 font-medium">
          <Td colSpan={2}>순자산 계</Td>
          <Td className={`text-right ${netWorth >= 0 ? 'text-blue-600' : 'text-red-600'}`}>{formatAmount(netWorth)}</Td>
          <Td colSpan={3}></Td>
        </tr>
        {assetGroups.flatMap(({ kind, rows, total }) => [
          <tr key={`${kind}-header`} className="bg-gray-100 font-medium border-t-2 border-gray-200">
            <Td colSpan={2}>{kind === 'ASSET' ? '자본 계' : '부채 계'}</Td>
            <Td className={`text-right ${kind === 'LIABILITY' ? 'text-gray-500' : ''}`}>
              {kind === 'LIABILITY' ? formatAmountAsDeduction(total) : formatAmount(total)}
            </Td>
            <Td colSpan={3}></Td>
          </tr>,
          ...rows.map((row) => (
            <ItemRow
              key={row.key}
              cells={[
                HOUSEHOLD_ASSET_KIND_LABELS[row.assetKind],
                row.isAuto ? (
                  <span key="label">
                    {row.label}
                    <span className="ml-1 text-[9px] text-gray-500 bg-gray-100 rounded-full px-1.5 py-0.5">투자 현황 합산</span>
                  </span>
                ) : (
                  row.label
                ),
                <span key="amount" className="block text-right">{formatAmount(row.amount)}</span>,
                row.payer ? HOUSEHOLD_PAYER_LABELS[row.payer] : '',
                row.vendor || '',
              ]}
              memo={row.memo}
              onClick={row.item ? () => setItemForm(row.item!) : undefined}
            />
          )),
        ])}
      </Table>

      <SectionHeader
        title="투자 현황"
        onAdd={() => setHoldingForm('new')}
        addLabel="+ 종목/예수금 추가"
        extra={
          <span className="flex items-center gap-1.5">
            <button
              onClick={handleRefreshPrices}
              disabled={refreshProgress !== null}
              className={`px-2.5 py-1 rounded-lg text-white text-[11px] font-medium whitespace-nowrap disabled:opacity-50 transition-colors ${
                refreshDueCount > 0 ? 'bg-blue-500 hover:bg-blue-600' : 'bg-blue-300 hover:bg-blue-400'
              }`}
            >
              {refreshProgress
                ? `갱신 중 ${refreshProgress.done}/${refreshProgress.total}`
                : refreshDueCount > 0
                  ? `시세 갱신 (${refreshDueCount})`
                  : '시세 갱신'}
            </button>
          <button
            onClick={handleSendSummary}
            disabled={isSendingSummary}
            className="px-2.5 py-1 rounded-lg bg-gray-900 text-white text-[11px] font-medium whitespace-nowrap hover:bg-gray-800 disabled:opacity-50 transition-colors"
          >
            {isSendingSummary ? '전송 중...' : '텔레그램 보내기'}
          </button>
          </span>
        }
      />
      <Table headers={['종목', '투자원금', '평가금액', '손익', '수익률', '증권사', '매수일', '보유일', '갱신일', '비고']}>
        {holdingGroups.length === 0 ? (
          <tr>
            <Td colSpan={10} className="text-center text-gray-400 py-4">종목이나 예수금을 추가해 주세요</Td>
          </tr>
        ) : (
          <>
            <tr className="bg-blue-50 font-medium">
              <Td>전체 계좌 총액</Td>
              <Td></Td>
              <Td className="text-right">{formatAmount(holdingTotals.accountTotal)}</Td>
              <Td colSpan={7}></Td>
            </tr>
            <tr className="bg-gray-50 text-gray-500">
              <Td className="pl-4">└ 투자 합계 (종목)</Td>
              <Td className="text-right">{formatAmount(holdingTotals.principal)}</Td>
              <Td className="text-right">{formatAmount(holdingTotals.stockEvaluation)}</Td>
              <Td className={`text-right ${profitColorClass(holdingTotals.profit)}`}>{formatSignedAmount(holdingTotals.profit)}</Td>
              <Td className={`text-right ${profitColorClass(holdingTotals.profit)}`}>{formatRatePercent(holdingTotals.ratePercent)}</Td>
              <Td colSpan={5}></Td>
            </tr>
            <tr className="bg-gray-50 text-gray-500">
              <Td className="pl-4">└ 예수금 합계</Td>
              <Td></Td>
              <Td className="text-right">{formatAmount(holdingTotals.cashTotal)}</Td>
              <Td colSpan={7}></Td>
            </tr>
            {holdingGroups.flatMap((group) => [
              <tr key={`${group.owner}-header`} className="bg-gray-100 font-medium border-t-2 border-gray-200">
                <Td>{HOUSEHOLD_PAYER_LABELS[group.owner]} 계좌 총액</Td>
                <Td></Td>
                <Td className="text-right">{formatAmount(group.totals.accountTotal)}</Td>
                <Td colSpan={7}></Td>
              </tr>,
              // 투자 소계는 계좌 총액 바로 아래(종목들 위)에 둠 — 계좌 총액을 보고 바로 투자 성적(원금/평가/손익/수익률)을 읽도록
              ...(group.buckets.length > 0
                ? [
                    <tr key={`${group.owner}-stock-subtotal`} className="bg-gray-50 text-gray-500">
                      <Td className="pl-4">└ 투자 소계</Td>
                      <Td className="text-right">{formatAmount(group.totals.principal)}</Td>
                      <Td className="text-right">{formatAmount(group.totals.stockEvaluation)}</Td>
                      <Td className={`text-right ${profitColorClass(group.totals.profit)}`}>{formatSignedAmount(group.totals.profit)}</Td>
                      <Td className={`text-right ${profitColorClass(group.totals.profit)}`}>{formatRatePercent(group.totals.ratePercent)}</Td>
                      <Td colSpan={5}></Td>
                    </tr>,
                  ]
                : []),
              // 시장별 묶음 — 소계 줄(진한 색 띠 + 연한 배경) 아래에 그 묶음 종목들(옅은 색 띠)
              ...group.buckets.flatMap((bucket) => {
                const style = HOLDING_BUCKET_STYLES[bucket.bucket];
                return [
                  <tr key={`${group.owner}-${bucket.bucket}-subtotal`} className={`font-medium ${style.header}`}>
                    <Td className={`${style.text} ${style.headerEdge}`}>{HOLDING_BUCKET_LABELS[bucket.bucket]} 소계</Td>
                    <Td className={`text-right ${style.text}`}>{formatAmount(bucket.totals.principal)}</Td>
                    <Td className={`text-right ${style.text}`}>{formatAmount(bucket.totals.stockEvaluation)}</Td>
                    <Td className={`text-right ${profitColorClass(bucket.totals.profit)}`}>{formatSignedAmount(bucket.totals.profit)}</Td>
                    <Td className={`text-right ${profitColorClass(bucket.totals.profit)}`}>{formatRatePercent(bucket.totals.ratePercent)}</Td>
                    <Td colSpan={5}></Td>
                  </tr>,
                ...bucket.stocks.map((stock) => {
                const profit = stockProfit(stock);
                const days = holdingDays(stock.purchaseDate, today);
                return (
                  <ItemRow
                    key={stock.id}
                    cells={[
                      <StockNameCell key="name" stock={stock} today={today} />,
                      <span key="principal" className="block text-right">{formatAmount(stock.principal ?? 0)}</span>,
                      <span key="evaluation" className="block text-right">{formatAmount(stock.evaluation)}</span>,
                      <span key="profit" className={`block text-right ${profitColorClass(profit)}`}>{formatSignedAmount(profit)}</span>,
                      <span key="rate" className={`block text-right ${profitColorClass(profit)}`}>{formatRatePercent(stockRatePercent(stock))}</span>,
                      stock.broker || '',
                      stock.purchaseDate ? formatDotDate(stock.purchaseDate) : '-',
                      <span key="days" className="block text-right">{days !== null ? `${days.toLocaleString('ko-KR')}일` : '-'}</span>,
                      <UpdatedAtCell
                        key="updated"
                        priceUpdatedAt={stock.priceUpdatedAt}
                        today={today}
                        onRefresh={isPriceTracked(stock) ? () => handleRefreshOne(stock) : undefined}
                        isRefreshing={refreshingId === stock.id || refreshProgress !== null}
                      />,
                    ]}
                    memo={stock.memo}
                    onClick={() => setHoldingForm(stock)}
                    firstCellClassName={`pl-3 ${HOLDING_BUCKET_STYLES[bucket.bucket].itemEdge}`}
                  />
                );
              })
                ];
              }),
              ...group.cash.map((cash) => (
                <ItemRow
                  key={cash.id}
                  rowClassName="bg-amber-50"
                  cells={[
                    <span key="label">
                      {holdingDisplayName(cash)}
                      <span className="ml-1 text-[9px] text-amber-800 bg-amber-100 rounded-full px-1.5 py-0.5">대기자금</span>
                    </span>,
                    '',
                    <span key="evaluation" className="block text-right">{formatAmount(cash.evaluation)}</span>,
                    '',
                    '',
                    cash.broker || '',
                    '',
                    '',
                    <UpdatedAtCell key="updated" priceUpdatedAt={cash.priceUpdatedAt} today={today} />,
                  ]}
                  memo={cash.memo}
                  onClick={() => setHoldingForm(cash)}
                />
              )),
            ])}
          </>
        )}
      </Table>
      <p className="text-[11px] text-gray-400 -mt-3 px-0.5 leading-relaxed">
        손익·수익률은 종목만 계산하고 예수금은 계좌 총액에만 포함돼요. 자산 현황의 &ldquo;증권 계좌&rdquo; 줄은 이 표의 계좌 총액이 자동으로 들어가요.
      </p>

      <SectionHeader
        title="지출예정액"
        onAdd={() => setItemForm({ mode: 'new', sectionType: 'PLANNED_EXPENSE' })}
        addLabel="+ 지출예정 추가"
      />
      <Table headers={['지출 월', '항목명', '금액', '비고']}>
        {plannedItems.map((item) => (
          <ItemRow
            key={item.id}
            cells={[item.plannedMonth || '', item.label, <span key="amount" className="block text-right">{formatAmount(item.amount)}</span>]}
            memo={item.memo}
            onClick={() => setItemForm(item)}
          />
        ))}
      </Table>

      <SectionHeader
        title="구독료"
        onAdd={() => setItemForm({ mode: 'new', sectionType: 'SUBSCRIPTION' })}
        addLabel="+ 구독료 추가"
      />
      <Table headers={['대상자', '항목명', '금액', '이체일', '비고']}>
        {subscriptionItems.map((item) => (
          <ItemRow
            key={item.id}
            cells={[
              item.payer ? HOUSEHOLD_PAYER_LABELS[item.payer] : '',
              item.label,
              <span key="amount" className="block text-right">{formatAmount(item.amount)}</span>,
              item.debitDay != null ? `${item.debitDay}일` : '',
            ]}
            memo={item.memo}
            onClick={() => setItemForm(item)}
          />
        ))}
      </Table>

      {incomeForm && (
        <HouseholdIncomeForm
          isEditMode={incomeForm !== 'new'}
          initialLabel={incomeForm !== 'new' ? incomeForm.label : undefined}
          initialAmount={incomeForm !== 'new' ? incomeForm.amount : undefined}
          initialMemo={incomeForm !== 'new' ? incomeForm.memo : undefined}
          onSubmit={incomeForm === 'new' ? handleCreateIncome : handleUpdateIncome}
          onClose={() => setIncomeForm(null)}
          onDelete={incomeForm !== 'new' ? () => handleDeleteIncome(incomeForm) : undefined}
          onHistory={
            incomeForm !== 'new'
              ? () => setHistoryTarget({ kind: 'income', id: incomeForm.id, label: incomeForm.label })
              : undefined
          }
        />
      )}

      {itemForm && (
        <HouseholdItemForm
          isEditMode={editItem !== null}
          initialSectionType={itemForm.sectionType}
          initialAssetKind={editItem?.assetKind}
          initialLabel={editItem?.label}
          initialVendor={editItem?.vendor}
          initialAmount={editItem?.amount}
          initialPayer={editItem?.payer}
          initialAutoDebitBank={editItem?.autoDebitBank}
          initialDebitDay={editItem?.debitDay}
          initialAccount={editItem?.account}
          initialPlannedMonth={editItem?.plannedMonth}
          initialMemo={editItem?.memo}
          onSubmit={editItem ? handleUpdateItem : handleCreateItem}
          onClose={() => setItemForm(null)}
          onDelete={editItem ? () => handleDeleteItem(editItem) : undefined}
          onHistory={editItem ? () => setHistoryTarget({ kind: 'item', id: editItem.id, label: editItem.label }) : undefined}
        />
      )}

      {holdingForm && (
        <HouseholdHoldingForm
          isEditMode={holdingForm !== 'new'}
          initialKind={holdingForm !== 'new' ? holdingForm.kind : undefined}
          initialOwner={holdingForm !== 'new' ? holdingForm.owner : undefined}
          initialName={holdingForm !== 'new' && holdingForm.kind === 'STOCK' ? holdingForm.name : undefined}
          initialBroker={holdingForm !== 'new' ? holdingForm.broker : undefined}
          initialPrincipal={holdingForm !== 'new' ? holdingForm.principal : undefined}
          initialEvaluation={holdingForm !== 'new' ? holdingForm.evaluation : undefined}
          initialPurchaseDate={holdingForm !== 'new' ? holdingForm.purchaseDate : undefined}
          initialMemo={holdingForm !== 'new' ? holdingForm.memo : undefined}
          initialMarket={holdingForm !== 'new' ? holdingForm.market : undefined}
          initialSymbol={holdingForm !== 'new' ? holdingForm.symbol : undefined}
          initialQuantity={holdingForm !== 'new' ? holdingForm.quantity : undefined}
          initialAvgPrice={holdingForm !== 'new' ? holdingForm.avgPrice : undefined}
          priceUpdatedAt={holdingForm !== 'new' ? holdingForm.priceUpdatedAt : undefined}
          onSubmit={holdingForm === 'new' ? handleCreateHolding : handleUpdateHolding}
          onClose={() => setHoldingForm(null)}
          onDelete={holdingForm !== 'new' ? () => handleDeleteHolding(holdingForm) : undefined}
          onHistory={
            holdingForm !== 'new'
              ? () => setHistoryTarget({ kind: 'holding', id: holdingForm.id, label: holdingDisplayName(holdingForm) })
              : undefined
          }
        />
      )}

      {historyTarget && (
        <HouseholdHistoryModal
          kind={historyTarget.kind}
          id={historyTarget.id}
          label={historyTarget.label}
          onClose={() => setHistoryTarget(null)}
        />
      )}
    </div>
  );
}

function SectionHeader({ title, onAdd, addLabel, extra }: { title: string; onAdd: () => void; addLabel: string; extra?: React.ReactNode }) {
  return (
    // 모바일에서 버튼이 많으면(투자 현황: 시세 갱신/텔레그램/추가) 글자가 세로로 꺾이지 않고 다음 줄로 내려가게 wrap + nowrap
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
      <h3 className="text-sm font-bold whitespace-nowrap">{title}</h3>
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
        {extra}
        <button onClick={onAdd} className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap">
          {addLabel}
        </button>
      </div>
    </div>
  );
}

// 숫자가 들어가는 열의 헤더는 값과 같은 세로선에 맞게 우측 정렬
const RIGHT_ALIGNED_HEADERS = new Set(['금액', '투자원금', '평가금액', '손익', '수익률', '보유일']);

function Table({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto border rounded-lg -mt-2">
      <table className="min-w-full text-xs">
        <thead className="bg-gray-50">
          <tr>
            {headers.map((h, i) => (
              <th
                key={i}
                className={`px-2 py-1.5 font-medium text-gray-500 whitespace-nowrap ${RIGHT_ALIGNED_HEADERS.has(h) ? 'text-right' : 'text-left'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">{children}</tbody>
      </table>
    </div>
  );
}

function Td({
  children,
  className = '',
  title,
  colSpan,
}: {
  children?: React.ReactNode;
  className?: string;
  title?: string;
  colSpan?: number;
}) {
  return (
    <td title={title} colSpan={colSpan} className={`px-2 py-1.5 text-gray-700 whitespace-nowrap ${className}`}>
      {children}
    </td>
  );
}

function ItemRow({
  cells,
  memo,
  onClick,
  rowClassName = '',
  firstCellClassName = '',
}: {
  cells: React.ReactNode[];
  memo?: string;
  // 첫 칸(종목명)에만 붙는 클래스 — 투자 현황 표의 시장 묶음 색 띠
  firstCellClassName?: string;
  // 없으면 클릭할 수 없는 줄(자산 현황의 투자 현황 자동 합산 줄)
  onClick?: () => void;
  rowClassName?: string;
}) {
  return (
    <tr onClick={onClick} className={`${onClick ? 'cursor-pointer hover:bg-gray-50 transition-colors' : ''} ${rowClassName}`}>
      {cells.map((cell, i) => (
        <Td key={i} className={i === 0 ? firstCellClassName : ''}>{cell}</Td>
      ))}
      <Td>{memo || ''}</Td>
    </tr>
  );
}

// 종목명 — 갱신이 7일 이상 안 됐거나 시세 자동 갱신이 설정 안 된 종목은 이름 옆에 주황 ⚠를 붙여서,
// 가로 스크롤 없이도 갱신을 놓친/자동화가 안 된 종목이 보이게 함
function StockNameCell({ stock, today }: { stock: HouseholdHolding; today: string }) {
  const attention = holdingAttention(stock, today);
  if (!attention) return <>{stock.name}</>;
  return (
    <span>
      {stock.name}{' '}
      <span className="text-amber-600" title={attention === 'stale' ? '시세를 7일 이상 갱신하지 않았어요' : '시세 자동 갱신이 설정되지 않았어요(수동 입력 종목)'}>
        ⚠
      </span>
    </span>
  );
}

// 시세를 마지막으로 저장(확인)한 날 — 7일 이상 지났으면 주황색 ⚠로 "최신 시세가 아닐 수 있음"을 알림
function UpdatedAtCell({
  priceUpdatedAt,
  today,
  onRefresh,
  isRefreshing,
}: {
  priceUpdatedAt: string;
  today: string;
  // 있으면(시세 자동 갱신 종목) 날짜 오른쪽에 개별 갱신 아이콘 표시
  onRefresh?: () => void;
  isRefreshing?: boolean;
}) {
  const stale = isStaleHolding(priceUpdatedAt, today);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={stale ? 'text-amber-600' : ''} title={stale ? '시세를 7일 이상 갱신하지 않았어요' : undefined}>
        {formatMonthDayDot(priceUpdatedAt)}{stale ? ' ⚠' : ''}
      </span>
      {onRefresh && (
        <button
          type="button"
          onClick={(e) => {
            // 행 전체가 수정 폼을 여는 클릭 영역이라 아이콘 클릭이 같이 전달되지 않게 막음
            e.stopPropagation();
            onRefresh();
          }}
          disabled={isRefreshing}
          title="이 종목 시세 갱신"
          aria-label="이 종목 시세 갱신"
          className="p-0.5 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40 transition-colors"
        >
          <RefreshIcon className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      )}
    </span>
  );
}
