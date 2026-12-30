
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Order, Product, StoreSettings } from '../types';
import { supabase } from '../lib/supabase';
import { getComboItems } from '../lib/formatters';
import { 
  TrendingUp, 
  ShoppingBag, 
  XCircle, 
  Printer, 
  Filter, 
  ChevronDown, 
  ChefHat, 
  UserRound, 
  Tv, 
  Smartphone, 
  Copy, 
  Check, 
  ExternalLink,
  CalendarDays,
  Calendar,
  LogOut,
  Truck
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';

interface Props {
  orders: Order[];
  products: Product[];
  settings: StoreSettings;
  storeId?: string;
  onLogout?: () => void;
  onSave?: (newSettings: StoreSettings) => Promise<void>;
}

const AdminDashboard: React.FC<Props> = ({ orders, products, settings, storeId, onLogout, onSave }) => {
  const [searchParams] = useSearchParams();
  const [waitstaff, setWaitstaff] = useState<any[]>([]);
  const [isPrintingCommissionsOnly, setIsPrintingCommissionsOnly] = useState(false);
  const [qrMode, setQrMode] = useState<'geral' | 'local' | 'externo'>('geral');
  
  const storeSlug = useMemo(() => {
    const slug = searchParams.get('loja');
    if (slug) return slug;
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get('loja');
  }, [searchParams]);

  const targetStoreId = storeId || orders[0]?.store_id;

  React.useEffect(() => {
    if (!targetStoreId) return;
    let isMounted = true;
    const fetchWaitstaff = async () => {
      const { data } = await supabase
        .from('waitstaff')
        .select('id, name, role')
        .eq('store_id', targetStoreId);

      if (isMounted && data) setWaitstaff(data);
    };
    fetchWaitstaff();
    return () => { isMounted = false; };
  }, [targetStoreId]);
  
  const now = new Date();
  const currentMonthValue = now.getMonth() + 1;
  const currentYearValue = now.getFullYear();

  const previousMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonthValue = previousMonthDate.getMonth() + 1;
  const previousYearValue = previousMonthDate.getFullYear();

  const [filterMonth, setFilterMonth] = useState<number>(currentMonthValue);
  const [filterYear, setFilterYear] = useState<number>(currentYearValue);
  const [filterDay, setFilterDay] = useState<number>(0); // 0 = Todos os dias do mês

  const months = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
  ];

  const filteredOrders = useMemo(() => {
    return orders.filter(order => {
      const orderDate = new Date(order.createdAt);
      
      if (filterMonth === -1) {
        const isCurrent = orderDate.getFullYear() === currentYearValue && (orderDate.getMonth() + 1) === currentMonthValue;
        const isPrevious = orderDate.getFullYear() === previousYearValue && (orderDate.getMonth() + 1) === previousMonthValue;
        return isCurrent || isPrevious;
      }

      const matchesYear = orderDate.getFullYear() === filterYear;
      const matchesMonth = (orderDate.getMonth() + 1) === filterMonth;
      const matchesDay = filterDay === 0 || orderDate.getDate() === filterDay;
      return matchesYear && matchesMonth && matchesDay;
    });
  }, [orders, filterDay, filterYear, filterMonth, currentMonthValue, currentYearValue, previousMonthValue, previousYearValue]);

  const totalSales = useMemo(() => filteredOrders
    .filter(o => o.status !== 'CANCELADO' && o.status !== 'PREPARANDO')
    .reduce((acc, o) => acc + (Number(o.total) || 0), 0), [filteredOrders]);
    
  const totalOrdersCount = filteredOrders.filter(o => o.status !== 'CANCELADO').length;
  const canceledOrdersCount = filteredOrders.filter(o => o.status === 'CANCELADO').length;

  const commissions = useMemo(() => {
    const comms = new Map<string, { staffId: string, name: string, totalSales: number, commissionValue: number, rate: number }>();
    
    filteredOrders.filter(o => o.status !== 'CANCELADO' && o.status !== 'PREPARANDO').forEach(order => {
      if (order.waitstaffName) {
        const staffName = order.waitstaffName.trim();
        const staffMember = waitstaff.find(w => w.name.trim().toLowerCase() === staffName.toLowerCase());
        
        let rate = 0;
        if (staffMember) {
          const idStr = String(staffMember.id);
          rate = settings.waitstaffCommissions?.[idStr] || 0;
          if (rate === 0 && settings.waitstaffCommissions) {
            const foundKey = Object.keys(settings.waitstaffCommissions).find(k => String(k) === idStr);
            if (foundKey) rate = settings.waitstaffCommissions[foundKey];
          }
        }
        
        const staffId = staffMember ? staffMember.id : `deleted-${staffName.toLowerCase().replace(/\s+/g, '-')}`;
        
        // Skip orders from before last payout
        const lastPaidAt = settings.waitstaffLastPaidAt?.[staffId] || 0;
        if (new Date(order.createdAt).getTime() < lastPaidAt) {
            return; // Skip this one for commission, already paid
        }

        const existing = comms.get(staffId);
        const orderTotal = Number(order.total) || 0;
        const baseSales = orderTotal - (order.serviceFee || 0) - (order.deliveryFee || 0);
        
        const commValue = (order.serviceFee && Number(order.serviceFee) > 0) 
          ? Number(order.serviceFee) 
          : baseSales * (rate / 100);
        
        if (existing) {
          existing.totalSales += baseSales;
          existing.commissionValue += commValue;
        } else {
          comms.set(staffId, {
            staffId: staffId,
            name: staffMember?.name || staffName,
            totalSales: baseSales,
            commissionValue: commValue,
            rate: rate
          });
        }
      }

      if (order.deliveryDriverId) {
        const driver = waitstaff.find(w => w.id === order.deliveryDriverId);
        if (driver) {
          const idStr = String(driver.id);
          // Check last payout for driver too
          const lastPaidAt = settings.waitstaffLastPaidAt?.[idStr] || 0;
          if (new Date(order.createdAt).getTime() < lastPaidAt) {
              return; // Already paid
          }

          const driverCommValue = settings.waitstaffCommissions?.[idStr] || 0;
          let deliveryFee = Number(order.deliveryFee) || 0;
          if (order.hasReturn && settings.returnFeePercent) {
            deliveryFee = deliveryFee * (1 + Number(settings.returnFeePercent) / 100);
          }
          const driverTotalPay = driverCommValue + deliveryFee;
          
          if (driverTotalPay > 0) {
            const existing = comms.get(idStr);
            if (existing) {
              existing.commissionValue += driverTotalPay;
              existing.totalSales += deliveryFee;
            } else {
              comms.set(idStr, {
                staffId: idStr,
                name: driver.name + ' (Entregador)',
                totalSales: deliveryFee,
                commissionValue: driverTotalPay,
                rate: 0 // fixed rate, not %
              });
            }
          }
        }
      }
    });
    
    return Array.from(comms.values()).sort((a, b) => b.commissionValue - a.commissionValue);
  }, [filteredOrders, waitstaff, settings.waitstaffCommissions, settings.waitstaffLastPaidAt]);

  const profitData = useMemo(() => {
    let costTotal = 0;
    const itemMap = new Map<string, { 
      name: string, 
      category: string, 
      quantity: number, 
      revenue: number, 
      cost: number, 
      profit: number,
      margin: number 
    }>();

    const getProductCost = (p: Product): number => {
      if (p.costPrice && p.costPrice > 0) {
        return p.costPrice;
      }
      const parsedComboItems = getComboItems(p.comboItems || (p as any).comboitems || (p as any).combo_items);
      const isComboProduct = p.isCombo || (p as any).iscombo || (p as any).is_combo;
      if (isComboProduct && parsedComboItems.length > 0) {
        let comboCost = 0;
        for (const cOf of parsedComboItems) {
          const subProduct = products.find(sub => sub.id === cOf.productId);
          if (subProduct) {
            comboCost += getProductCost(subProduct) * (Number(cOf.quantity) || 1);
          }
        }
        return comboCost;
      }
      return p.costPrice || 0;
    };

    filteredOrders
      .filter(o => o.status !== 'CANCELADO' && o.status !== 'PREPARANDO')
      .forEach(order => {
        (order.items || []).forEach(item => {
          const targetProductId = item.originalProductId || item.productId || 'unknown';
          const qty = Number(item.quantity) || 0;
          const subtotal = (Number(item.price) || 0) * qty;

          // Find product cost
          const productInfo = products.find(p => p.id === targetProductId);
          let unitCost = productInfo ? getProductCost(productInfo) : 0;

          // Add complements cost
          let complementsCost = 0;
          if (item.complements && item.complements.length > 0) {
            item.complements.forEach((cp: any) => {
              const cpProduct = products.find(p => 
                p.id === cp.itemId || 
                p.name.trim().toLowerCase() === cp.name.trim().toLowerCase()
              );
              if (cpProduct) {
                complementsCost += getProductCost(cpProduct) * (Number(cp.quantity) || 1);
              }
            });
          }

          const totalItemCost = (unitCost + complementsCost) * qty;
          costTotal += totalItemCost;

          const existing = itemMap.get(targetProductId);
          if (existing) {
            existing.quantity += qty;
            existing.revenue += subtotal;
            existing.cost += totalItemCost;
            existing.profit = existing.revenue - existing.cost;
            existing.margin = existing.revenue > 0 ? (existing.profit / existing.revenue) * 100 : 0;
          } else {
            const itemProfit = subtotal - totalItemCost;
            itemMap.set(targetProductId, {
              name: productInfo?.name || item.name || 'Produto sem nome',
              category: productInfo?.category || 'Geral',
              quantity: qty,
              revenue: subtotal,
              cost: totalItemCost,
              profit: itemProfit,
              margin: subtotal > 0 ? (itemProfit / subtotal) * 100 : 0
            });
          }

          // If the product is a combo, also add its sub-products quantity sold to their respective rows
          const isCombo = item.isCombo || productInfo?.isCombo || (productInfo as any)?.iscombo || (productInfo as any)?.is_combo;
          const comboItems = getComboItems(item.comboItems || productInfo?.comboItems || (productInfo as any)?.comboitems || (productInfo as any)?.combo_items);

          if (isCombo && comboItems.length > 0) {
            comboItems.forEach((cItem: any) => {
              const subProductId = cItem.productId;
              const subQty = (Number(cItem.quantity) || 1) * qty;

              const existingSub = itemMap.get(subProductId);
              if (existingSub) {
                existingSub.quantity += subQty;
              } else {
                const subProductInfo = products.find(p => p.id === subProductId);
                itemMap.set(subProductId, {
                  name: subProductInfo?.name || cItem.name || 'Produto sem nome',
                  category: subProductInfo?.category || 'Geral',
                  quantity: subQty,
                  revenue: 0,
                  cost: 0,
                  profit: 0,
                  margin: 0
                });
              }
            });
          }
        });
      });

    let cashbackTotal = 0;
    let couponDiscountsTotal = 0;
    let manualDiscountsTotal = 0;
    let rouletteDiscountsTotal = 0;
    let rouletteItemsCostTotal = 0;
    let totalCardFees = 0;
    let creditTotal = 0;
    let creditFeesTotal = 0;
    let debitTotal = 0;
    let debitFeesTotal = 0;
    let pixTotal = 0;
    let cashTotal = 0;
    let valesTotal = 0;

    filteredOrders
      .filter(o => o.status !== 'CANCELADO' && o.status !== 'PREPARANDO')
      .forEach(order => {
        const orderDiscountAmt = Number(order.discountAmount || 0);
        couponDiscountsTotal += orderDiscountAmt;
        if (order.couponApplied?.startsWith('Roleta')) {
          rouletteDiscountsTotal += orderDiscountAmt;
        }
        if (order.couponApplied?.includes('Desconto Manual')) {
          manualDiscountsTotal += orderDiscountAmt;
        }

        let orderDebitFees = 0;
        let orderCreditFees = 0;

        if (order.paymentDetails) {
          try {
            const payments = JSON.parse(order.paymentDetails);
            if (Array.isArray(payments)) {
              payments.forEach((p: any) => {
                const amt = Number(p.amount) || 0;
                const fAmt = Number(p.feeAmount) || 0;
                if (p.method === 'CARTAO') {
                  creditTotal += amt;
                  creditFeesTotal += fAmt;
                  orderCreditFees += fAmt;
                } else if (p.method === 'DEBITO') {
                  debitTotal += amt;
                  debitFeesTotal += fAmt;
                  orderDebitFees += fAmt;
                } else if (p.method === 'PIX') {
                  pixTotal += amt;
                } else if (p.method === 'DINHEIRO') {
                  cashTotal += amt;
                } else if (p.method === 'VALES') {
                  valesTotal += amt;
                } else if (p.method === 'CASHBACK') {
                  cashbackTotal += amt;
                }
              });
            }
          } catch (e) {
            console.error("Error parsing paymentDetails:", e);
          }
        } else if (order.paymentMethod) {
          const amt = Number(order.total) || 0;
          const fee = Number(order.cardFee) || 0;
          if (order.paymentMethod === 'CARTAO') {
            creditTotal += amt;
            creditFeesTotal += fee;
            orderCreditFees += fee;
          } else if (order.paymentMethod === 'DEBITO') {
            debitTotal += amt;
            debitFeesTotal += fee;
            orderDebitFees += fee;
          } else if (order.paymentMethod === 'PIX') {
            pixTotal += amt;
          } else if (order.paymentMethod === 'DINHEIRO') {
            cashTotal += amt;
          } else if (order.paymentMethod === 'VALES') {
            valesTotal += amt;
          } else if (order.paymentMethod === 'CASHBACK') {
            cashbackTotal += amt;
          }
        }

        const calculatedFees = orderCreditFees + orderDebitFees;
        if (calculatedFees > 0) {
          totalCardFees += calculatedFees;
        } else if (order.cardFee && Number(order.cardFee) > 0) {
          totalCardFees += Number(order.cardFee);
        }

        // Calcular custo de itens ganhos na roleta
        (order.items || []).forEach(item => {
          if ((item as any).isRoulettePrize) {
            const targetProductId = item.originalProductId || item.productId || 'unknown';
            const qty = Number(item.quantity) || 0;
            const productInfo = products.find(p => p.id === targetProductId);
            let unitCost = productInfo ? getProductCost(productInfo) : 0;
            rouletteItemsCostTotal += unitCost * qty;
          }
        });
      });

    const productsProfitDetails = Array.from(itemMap.values()).sort((a, b) => b.profit - a.profit);
    const faturamentoLiquido = totalSales - cashbackTotal;
    const profitTotal = faturamentoLiquido - costTotal;
    const profitMarginTotal = faturamentoLiquido > 0 ? (profitTotal / faturamentoLiquido) * 100 : 0;

    return {
      costTotal,
      profitTotal,
      profitMarginTotal,
      productsProfitDetails,
      cashbackTotal,
      couponDiscountsTotal,
      manualDiscountsTotal,
      rouletteDiscountsTotal,
      rouletteItemsCostTotal,
      totalCardFees,
      creditTotal,
      creditFeesTotal,
      debitTotal,
      debitFeesTotal,
      pixTotal,
      cashTotal,
      valesTotal,
      faturamentoLiquido
    };
  }, [filteredOrders, products, totalSales]);

  const chartData = useMemo(() => generateChartData(filteredOrders), [filteredOrders]);

  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const lojaParam = storeSlug ? `?loja=${storeSlug}` : '';

  const handleCopyLink = (type: string, urlSuffix: string = '') => {
    const separator = lojaParam ? '&' : '?';
    const finalSuffix = urlSuffix ? `${separator}${urlSuffix.replace('&', '')}` : '';
    const url = `${window.location.origin}/#/cardapio${lojaParam}${finalSuffix}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(type);
    setTimeout(() => setCopiedLink(null), 2000);
  };

  const handlePayCommission = async (staffId: string, staffName: string) => {
    if (!onSave) return;
    const confirm = window.confirm(`Confirmar pagamento da comissão de ${staffName}? O saldo atual será zerado.`);
    if (!confirm) return;

    const currentWaitstaffLastPaidAt = settings.waitstaffLastPaidAt || {};
    const updatedSettings = {
       ...settings,
       waitstaffLastPaidAt: {
           ...currentWaitstaffLastPaidAt,
           [staffId]: Date.now()
       }
    };
    await onSave(updatedSettings);
  };

  return (
    <div className={`space-y-6 pb-10 text-slate-900 ${isPrintingCommissionsOnly ? 'print-commissions-only' : ''}`}>
      {/* CABEÇALHO */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Painel de Gestão</h1>
          <p className="text-slate-500 text-sm mt-0.5">Acompanhamento de vendas, custos e lucro em tempo real.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => window.print()}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium transition-colors text-sm"
          >
            <Printer size={16} /> Imprimir relatório
          </button>
        </div>
      </div>

      {/* BARRA DE FILTROS */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-end gap-3 sm:gap-4 no-print">
        <div className="flex flex-col gap-1 flex-1 min-w-[140px] sm:flex-none">
          <label className="text-xs font-medium text-slate-600">Dia</label>
          <select
            value={filterDay}
            onChange={(e) => setFilterDay(Number(e.target.value))}
            className="min-h-[42px] bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 min-w-[150px]"
          >
            <option value={0}>Mês inteiro</option>
            {Array.from({ length: new Date(filterYear, filterMonth, 0).getDate() }, (_, i) => (
              <option key={i + 1} value={i + 1}>Dia {i + 1}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 flex-1 min-w-[160px] sm:flex-none">
          <label className="text-xs font-medium text-slate-600">Mês</label>
          <select
            value={filterMonth === -1 ? 'both' : `${filterYear}-${filterMonth}`}
            onChange={(e) => {
              if (e.target.value === 'both') {
                setFilterMonth(-1);
                setFilterYear(currentYearValue);
                setFilterDay(0);
              } else {
                const [y, m] = e.target.value.split('-');
                setFilterYear(Number(y));
                setFilterMonth(Number(m));
                setFilterDay(0);
              }
            }}
            className="min-h-[42px] bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 min-w-[170px]"
          >
            <option value="both">Últimos 2 meses</option>
            <option value={`${currentYearValue}-${currentMonthValue}`}>
              {months[currentMonthValue - 1]} / {currentYearValue}
            </option>
            <option value={`${previousYearValue}-${previousMonthValue}`}>
              {months[previousMonthValue - 1]} / {previousYearValue}
            </option>
          </select>
        </div>

        <div className="ml-auto flex items-center gap-2 text-right pb-1">
          <div>
            <p className="text-xs text-slate-500 leading-none">Pedidos no período</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums leading-tight mt-0.5">{filteredOrders.length}</p>
          </div>
        </div>
      </div>

      {/* CABEÇALHO DE IMPRESSÃO */}
      <div className="hidden print:block mb-8 border-b-2 border-slate-900 pb-6">
        <div className="flex justify-between items-end">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">{settings.storeName}</h2>
            <p className="text-xs font-medium text-slate-500 mt-1">Relatório Administrativo</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">Período selecionado</p>
            <p className="text-lg font-bold text-slate-900">
              {filterMonth === -1 ? 'Últimos 2 Meses' : (filterDay !== 0 ? `${filterDay} de ` : 'Mês de ') + months[filterMonth - 1] + ' de ' + filterYear}
            </p>
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 divide-x divide-slate-200 overflow-hidden no-print-commissions">
        <StatCard label="Faturamento" value={`R$ ${totalSales.toFixed(2)}`} accent="text-slate-900" />
        <StatCard label="Vendas" value={totalOrdersCount.toString()} accent="text-slate-900" />
        <StatCard label="Cancelamentos" value={canceledOrdersCount.toString()} accent={canceledOrdersCount > 0 ? 'text-red-600' : 'text-slate-900'} />
        <StatCard label="Custo total" value={`R$ ${profitData.costTotal.toFixed(2)}`} accent="text-slate-700" />
        <StatCard label="Lucro líquido" value={`R$ ${profitData.profitTotal.toFixed(2)}`} sub={`${profitData.profitMarginTotal.toFixed(1)}% margem`} accent="text-emerald-700" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 print:block">
        <div className="lg:col-span-8 space-y-6 print:block print:w-full">
          {/* ATALHOS OPERACIONAIS */}
          <section className="space-y-2.5 no-print">
            <h2 className="text-xs font-semibold text-slate-500">Módulos operacionais</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
              <OpPanelLink to={`/pdv${lojaParam}`} label="PDV / Caixa" icon={<ShoppingBag size={18} />} />
              <OpPanelLink to={`/atendimento${lojaParam}`} label="Atendimento" icon={<UserRound size={18} />} />
              <OpPanelLink to={`/entregas${lojaParam}`} label="Entregas" icon={<Truck size={18} />} />
              <OpPanelLink to={`/cozinha${lojaParam}`} label="Produção" icon={<ChefHat size={18} />} />
              <OpPanelLink to={`/tv${lojaParam}`} label="Painel TV" icon={<Tv size={18} />} />
              {onLogout && (
                <button
                  onClick={onLogout}
                  className="min-h-[72px] p-3 rounded-xl flex flex-col items-center justify-center gap-1.5 border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-600 hover:text-red-700 transition-colors"
                >
                  <LogOut size={18} />
                  <span className="text-xs font-medium">Sair</span>
                </button>
              )}
            </div>
          </section>

          {/* GRÁFICO */}
          <section className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 no-print-commissions">
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="text-base font-semibold text-slate-900">
                {filterDay !== 0 ? `Desempenho — Dia ${filterDay}` : `Faturamento por dia da semana (${months[filterMonth - 1]})`}
              </h2>
            </div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip
                    cursor={{ fill: '#F8FAFC' }}
                    formatter={(val: any) => [`R$ ${Number(val || 0).toFixed(2)}`, 'Vendas']}
                    contentStyle={{ borderRadius: '0.5rem', border: '1px solid #E2E8F0', boxShadow: '0 4px 12px rgb(15 23 42 / 0.08)', fontSize: '12px' }}
                  />
                  <Bar dataKey="sales" radius={[6, 6, 0, 0]} barSize={28}>
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={index === 5 || index === 6 ? '#F59E0B' : '#0F172A'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-xs text-slate-500 mt-3">
              {filterDay === 0 ? 'Acumulado por dia da semana no mês selecionado. Finais de semana em destaque.' : `Exibindo apenas o dia ${filterDay}.`}
            </p>
          </section>

          {/* RELATÓRIO DE LUCRATIVIDADE */}
          <section className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 no-print-commissions">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Lucratividade por produto</h2>
                <p className="text-xs text-slate-500 mt-0.5 no-print">Custos, receitas e margem real no período selecionado.</p>
              </div>
              {profitData.productsProfitDetails.length > 0 && (
                        <button 
                            onClick={() => {
                                const printWindow = window.open('', '', 'width=800,height=1000');
                                if (printWindow) {
                                    printWindow.document.write(`
                                        <html>
                                            <head>
                                                <title>Relatório de Lucratividade - ${settings.storeName}</title>
                                                <style>
                                                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; color: #111; }
                                                    h1 { font-size: 24px; margin-bottom: 5px; }
                                                    p { font-size: 14px; color: #666; margin-bottom: 30px; }
                                                    .summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; margin-bottom: 20px; }
                                                    .summary-card { background: #f9fafb; padding: 12px; border-radius: 8px; border: 1px solid #eee; }
                                                    .summary-label { font-size: 10px; color: #666; font-weight: bold; text-transform: uppercase; }
                                                    .summary-value { font-size: 16px; font-weight: bold; margin-top: 4px; }
                                                    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                                                    th, td { text-align: left; padding: 12px; border-bottom: 1px solid #eee; font-size: 13px; }
                                                    th { background: #f3f4f6; font-weight: bold; text-transform: uppercase; font-size: 10px; color: #666; }
                                                    .text-right { text-align: right; }
                                                    .text-green { color: #10b981; font-weight: bold; }
                                                    .text-red { color: #ef4444; }
                                                    .margin-badge { background: #e6fbf4; color: #10b981; padding: 3px 8px; border-radius: 5px; font-weight: bold; font-size: 11px; }
                                                    .explanation-box { background: #fef3c7; color: #92400e; padding: 12px; border-radius: 8px; font-size: 11px; margin-bottom: 25px; border: 1px dashed #f59e0b; line-height: 1.4; }
                                                </style>
                                            </head>
                                            <body>
                                                <h1>Relatório de Lucratividade</h1>
                                                <p>Gerado em ${new Date().toLocaleDateString('pt-BR')} | Período: ${filterMonth === -1 ? 'Últimos 2 Meses' : (filterDay !== 0 ? `${filterDay} de ` : 'Mês de ') + months[filterMonth - 1] + ' de ' + filterYear}</p>
                                                
                                                <div class="summary-grid">
                                                    <div class="summary-card">
                                                        <div class="summary-label">Faturamento Bruto</div>
                                                        <div class="summary-value">R$ ${totalSales.toFixed(2)}</div>
                                                    </div>
                                                    <div class="summary-card border-amber-200 bg-amber-50/20">
                                                        <div class="summary-label">Cashback Utilizado</div>
                                                        <div class="summary-value text-red">R$ ${profitData.cashbackTotal.toFixed(2)}</div>
                                                    </div>
                                                    <div class="summary-card">
                                                        <div class="summary-label">Custo de Aquisição</div>
                                                        <div class="summary-value">R$ ${profitData.costTotal.toFixed(2)}</div>
                                                    </div>
                                                    <div class="summary-card border-blue-200 bg-blue-50/20">
                                                        <div class="summary-label">Taxas Cartão Repassadas</div>
                                                        <div class="summary-value text-blue">R$ ${profitData.totalCardFees.toFixed(2)}</div>
                                                    </div>
                                                    <div class="summary-card">
                                                        <div class="summary-label">Lucro Líquido Real</div>
                                                        <div class="summary-value text-green">R$ ${profitData.profitTotal.toFixed(2)}</div>
                                                    </div>
                                                </div>

                                                <div class="explanation-box">
                                                    * Os descontos totais (cupons, promoções e descontos manuais no PDV) totalizaram <strong>R$ ${profitData.couponDiscountsTotal.toFixed(2)}</strong> neste período e já foram deduzidos diretamente do faturamento de cada pedido. O Cashback utilizado funcionou como meio de pagamento e foi deduzido no Faturamento Líquido e Lucro Líquido Real.
                                                     ${profitData.manualDiscountsTotal > 0 ? `<br />* Os descontos manuais concedidos no PDV totalizaram <strong>R$ ${profitData.manualDiscountsTotal.toFixed(2)}</strong>.` : ''}
                                                     ${profitData.rouletteDiscountsTotal > 0 ? `<br />* Os descontos concedidos pela Roleta de Sorteios totalizaram <strong>R$ ${profitData.rouletteDiscountsTotal.toFixed(2)}</strong>.` : ''}
                                                     ${profitData.rouletteItemsCostTotal > 0 ? `<br />* O custo de brindes entregues pela Roleta de Sorteios totalizou <strong>R$ ${profitData.rouletteItemsCostTotal.toFixed(2)}</strong>.` : ''}
                                                </div>

                                                <table>
                                                    <thead>
                                                        <tr>
                                                            <th>Produto</th>
                                                            <th>Categoria</th>
                                                            <th class="text-right">Qtd Vendida</th>
                                                            <th class="text-right">Receita Total</th>
                                                            <th class="text-right">Custo Total</th>
                                                            <th class="text-right">Lucro Total</th>
                                                            <th class="text-right">Margem</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        ${profitData.productsProfitDetails.map(p => `
                                                            <tr>
                                                                <td style="font-weight: bold;">${p.name}</td>
                                                                <td>${p.category}</td>
                                                                <td class="text-right">${p.quantity}</td>
                                                                <td class="text-right">R$ ${p.revenue.toFixed(2)}</td>
                                                                <td class="text-right">R$ ${p.cost.toFixed(2)}</td>
                                                                <td class="text-right text-green">R$ ${p.profit.toFixed(2)}</td>
                                                                <td class="text-right"><span class="margin-badge">${p.margin.toFixed(1)}%</span></td>
                                                            </tr>
                                                        `).join('')}
                                                    </tbody>
                                                </table>
                                                <script>window.print();window.close();</script>
                                            </body>
                                        </html>
                                    `);
                                    printWindow.document.close();
                                }
                            }}
                            className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-medium text-xs transition-colors no-print self-start sm:self-auto"
                        >
                            <Printer size={14} /> Imprimir lucratividade
                        </button>
                    )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-5 no-print">
                  <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                    <span className="text-xs text-slate-500 block">Faturamento bruto</span>
                    <span className="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {totalSales.toFixed(2)}</span>
                  </div>
                  <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                    <span className="text-xs text-slate-500 block">Cashback usado</span>
                    <span className="text-base font-bold text-amber-700 tabular-nums mt-0.5 block">R$ {profitData.cashbackTotal.toFixed(2)}</span>
                  </div>
                  <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                    <span className="text-xs text-slate-500 block">Taxas de cartão</span>
                    <span className="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.totalCardFees.toFixed(2)}</span>
                  </div>
                  <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                    <span className="text-xs text-slate-500 block">Custo aquisição</span>
                    <span className="text-base font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.costTotal.toFixed(2)}</span>
                  </div>
                  <div className="bg-emerald-50/70 p-3.5 rounded-lg border border-emerald-200">
                    <span className="text-xs text-emerald-800 block">Lucro líquido real</span>
                    <span className="text-base font-bold text-emerald-800 tabular-nums mt-0.5 block">
                      R$ {profitData.profitTotal.toFixed(2)} <span className="text-xs font-medium">({profitData.profitMarginTotal.toFixed(1)}%)</span>
                    </span>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 text-slate-700 text-xs p-3.5 rounded-lg mb-5 space-y-1.5 no-print leading-relaxed">
                  <p className="font-semibold text-slate-900">Notas sobre deduções e fidelidade</p>
                  <p>
                    Descontos de promoções, cupons e PDV totalizaram <strong className="tabular-nums text-slate-900">R$ {profitData.couponDiscountsTotal.toFixed(2)}</strong> e já foram deduzidos do faturamento bruto.
                  </p>
                  {profitData.manualDiscountsTotal > 0 && (
                    <p>
                      Descontos manuais no PDV: <strong className="tabular-nums text-slate-900">R$ {profitData.manualDiscountsTotal.toFixed(2)}</strong>.
                    </p>
                  )}
                  <p>
                    Cashback utilizado: <strong className="tabular-nums text-slate-900">R$ {profitData.cashbackTotal.toFixed(2)}</strong> (deduzido do lucro líquido real).
                  </p>
                  {profitData.totalCardFees > 0 && (
                    <p>
                      Taxas de cartão repassadas aos clientes: <strong className="tabular-nums text-slate-900">R$ {profitData.totalCardFees.toFixed(2)}</strong>.
                    </p>
                  )}
                  {profitData.rouletteDiscountsTotal > 0 && (
                    <p>
                      Descontos da roleta: <strong className="tabular-nums text-slate-900">R$ {profitData.rouletteDiscountsTotal.toFixed(2)}</strong>.
                    </p>
                  )}
                  {profitData.rouletteItemsCostTotal > 0 && (
                    <p>
                      Custo de brindes da roleta: <strong className="tabular-nums text-slate-900">R$ {profitData.rouletteItemsCostTotal.toFixed(2)}</strong>.
                    </p>
                  )}
                </div>

                {/* DISTRIBUIÇÃO POR MEIO DE PAGAMENTO & TAXAS */}
                <div className="mb-5 no-print">
                  <h3 className="text-xs font-semibold text-slate-600 mb-2.5">Meios de pagamento e taxas</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 divide-x divide-slate-200 overflow-hidden">
                    <div className="p-3">
                      <span className="text-xs text-slate-500 block">Crédito</span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.creditTotal.toFixed(2)}</span>
                      {profitData.creditFeesTotal > 0 && (
                        <span className="text-xs text-slate-500 tabular-nums block mt-0.5">Taxas +R$ {profitData.creditFeesTotal.toFixed(2)}</span>
                      )}
                    </div>
                    <div className="p-3">
                      <span className="text-xs text-slate-500 block">Débito</span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.debitTotal.toFixed(2)}</span>
                      {profitData.debitFeesTotal > 0 && (
                        <span className="text-xs text-slate-500 tabular-nums block mt-0.5">Taxas +R$ {profitData.debitFeesTotal.toFixed(2)}</span>
                      )}
                    </div>
                    <div className="p-3">
                      <span className="text-xs text-slate-500 block">PIX</span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.pixTotal.toFixed(2)}</span>
                      <span className="text-xs text-slate-400 block mt-0.5">Instantâneo</span>
                    </div>
                    <div className="p-3">
                      <span className="text-xs text-slate-500 block">Dinheiro</span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.cashTotal.toFixed(2)}</span>
                      <span className="text-xs text-slate-400 block mt-0.5">Em espécie</span>
                    </div>
                    <div className="p-3">
                      <span className="text-xs text-slate-500 block">Vales / Outros</span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums mt-0.5 block">R$ {profitData.valesTotal.toFixed(2)}</span>
                      <span className="text-xs text-slate-400 block mt-0.5">Convênios</span>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[400px] overflow-y-auto custom-scrollbar print:h-auto print:max-h-none print:overflow-visible -mx-5 px-5 sm:mx-0 sm:px-0">
                  <table className="w-full text-left border-collapse relative print:static min-w-[560px]">
                    <thead className="sticky top-0 z-10 bg-white print:static">
                      <tr className="border-b border-slate-200">
                        <th className="pb-3 pt-1 text-xs font-medium text-slate-500 bg-white">Produto</th>
                        <th className="pb-3 pt-1 text-xs font-medium text-slate-500 text-right bg-white">Qtd</th>
                        <th className="pb-3 pt-1 text-xs font-medium text-slate-500 text-right bg-white">Receita</th>
                        <th className="pb-3 pt-1 text-xs font-medium text-slate-500 text-right bg-white">Custo</th>
                        <th className="pb-3 pt-1 text-xs font-medium text-slate-500 text-right bg-white">Lucro</th>
                        <th className="pb-3 pt-1 text-xs font-medium text-slate-500 text-right bg-white">Margem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {profitData.productsProfitDetails.map((item, index) => (
                        <tr key={index} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 pr-3 text-sm font-medium text-slate-900">
                            {item.name}
                            <div className="text-xs text-slate-500 font-normal">{item.category}</div>
                          </td>
                          <td className="py-3 px-2 text-sm text-slate-700 text-right tabular-nums">{item.quantity}</td>
                          <td className="py-3 px-2 text-sm text-slate-700 text-right tabular-nums">R$ {item.revenue.toFixed(2)}</td>
                          <td className="py-3 px-2 text-sm text-slate-500 text-right tabular-nums">R$ {item.cost.toFixed(2)}</td>
                          <td className="py-3 px-2 text-sm font-semibold text-emerald-700 text-right tabular-nums">R$ {item.profit.toFixed(2)}</td>
                          <td className="py-3 pl-2 text-sm font-medium text-emerald-700 text-right tabular-nums">
                            {item.margin.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                      {profitData.productsProfitDetails.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                            Nenhuma venda com precificação disponível neste período.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
            </section>

            {/* RELATÓRIO DE COMISSÕES */}
            <style>
              {`
                @media print {
                  .no-print { display: none !important; }
                  .print-commissions-only .no-print-commissions { display: none !important; }
                  body { background: white !important; margin: 0 !important; padding: 20px !important; }
                  .bg-white { border: none !important; box-shadow: none !important; padding: 0 !important; }
                  section { border: none !important; box-shadow: none !important; padding: 0 !important; margin-bottom: 20px !important; }
                  table { width: 100% !important; border-collapse: collapse !important; page-break-inside: auto; }
                  tr { page-break-inside: avoid; page-break-after: auto; }
                  th, td { border-bottom: 1px solid #eee !important; padding: 8px !important; }
                  .max-h-\[400px\] { max-height: none !important; overflow: visible !important; }
                  .overflow-y-auto { overflow: visible !important; }
                  .overflow-x-auto { overflow: visible !important; }
                }
              `}
            </style>
            <section className={`bg-white p-5 sm:p-6 rounded-xl border border-slate-200 ${commissions.length > 0 ? '' : 'no-print'}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Comissões da equipe</h2>
                  <p className="text-xs text-slate-500 mt-0.5 no-print">Valores acumulados desde o último pagamento.</p>
                </div>
                {commissions.length > 0 && (
                  <button
                    onClick={() => {
                      setIsPrintingCommissionsOnly(true);
                      setTimeout(() => {
                        window.print();
                        setIsPrintingCommissionsOnly(false);
                      }, 100);
                    }}
                    className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg font-medium text-xs transition-colors no-print self-start sm:self-auto"
                  >
                    <Printer size={14} /> Imprimir comissões
                  </button>
                )}
              </div>
              <div className="overflow-x-auto print:overflow-visible -mx-5 px-5 sm:mx-0 sm:px-0">
                <table className="w-full text-left border-collapse print:static min-w-[480px]">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="pb-3 text-xs font-medium text-slate-500">Colaborador</th>
                      <th className="pb-3 text-xs font-medium text-slate-500 text-right">Regra</th>
                      <th className="pb-3 text-xs font-medium text-slate-500 text-right">Base</th>
                      <th className="pb-3 text-xs font-medium text-slate-500 text-right">Comissão</th>
                      <th className="pb-3 text-xs font-medium text-slate-500 text-right no-print">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {commissions.map((item, index) => (
                      <tr key={index} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 text-sm font-medium text-slate-900">{item.name}</td>
                        <td className="py-3 text-sm text-slate-500 text-right tabular-nums">{item.rate > 0 ? `${item.rate}%` : 'Taxa fixa'}</td>
                        <td className="py-3 text-sm text-slate-700 text-right tabular-nums">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.totalSales)}
                        </td>
                        <td className="py-3 text-sm font-semibold text-emerald-700 text-right tabular-nums">
                          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.commissionValue)}
                        </td>
                        <td className="py-3 text-right no-print">
                          {item.commissionValue > 0 && onSave && (
                            <button
                              onClick={() => handlePayCommission(item.staffId, item.name)}
                              className="min-h-[34px] px-3 py-1 bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-medium text-xs rounded-lg transition-colors"
                            >
                              Pagar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {commissions.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                          Nenhuma comissão registrada neste período.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
        </div>

        <div className="lg:col-span-4 space-y-6 no-print">
          {/* DIVULGAÇÃO & QR CODE */}
          <section className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 print:hidden">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                <Smartphone size={18} />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Cardápio digital</h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Compartilhe links ou imprima o QR Code da sua loja.
                </p>
              </div>
            </div>

            <div className="flex flex-col items-center mb-4">
              <div className="inline-flex w-full bg-slate-100 p-1 rounded-lg border border-slate-200 mb-4">
                <button
                  onClick={() => setQrMode('geral')}
                  className={`flex-1 min-h-[34px] text-xs font-medium py-1.5 rounded-md transition-colors ${qrMode === 'geral' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  Geral
                </button>
                {(settings.isTableOrderActive !== false || settings.isCommandOrderActive !== false) && (
                  <button
                    onClick={() => setQrMode('local')}
                    className={`flex-1 min-h-[34px] text-xs font-medium py-1.5 rounded-md transition-colors ${qrMode === 'local' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    Interno
                  </button>
                )}
                <button
                  onClick={() => setQrMode('externo')}
                  className={`flex-1 min-h-[34px] text-xs font-medium py-1.5 rounded-md transition-colors ${qrMode === 'externo' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  Externo
                </button>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 mb-3" id="print-qr-target">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(`${window.location.origin}/#/cardapio${lojaParam}${qrMode === 'local' ? '&modo=local' : qrMode === 'externo' ? '&modo=externo' : ''}`)}`}
                  alt={`QR Code ${qrMode}`}
                  className="w-36 h-36"
                />
              </div>
              <p className="text-xs text-slate-500 text-center mb-3">
                QR Code · {qrMode === 'geral' ? 'Completo' : qrMode === 'local' ? 'Atendimento local' : 'Delivery e retirada'}
              </p>

              <button
                onClick={() => {
                            const params = qrMode === 'local' ? '&modo=local' : qrMode === 'externo' ? '&modo=externo' : '';
                            const finalUrl = `${window.location.origin}/#/cardapio${lojaParam}${params.replace('&', '%26')}`;
                            const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=${encodeURIComponent(finalUrl)}`;
                            const printWindow = window.open('', '', 'width=600,height=800');
                            if(printWindow) {
                                printWindow.document.write(`
                                    <html>
                                        <head>
                                            <title>Imprimir QR Code</title>
                                            <style>
                                                body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; flex-direction: column; align-items: center; justify-center: center; text-align: center; height: 100vh; padding: 20px; }
                                                h1 { font-size: 28px; margin-bottom: 5px; color: #111; }
                                                p { font-size: 16px; color: #666; margin-bottom: 30px; }
                                                img { width: 300px; height: 300px; }
                                                .footer { margin-top: 30px; font-weight: bold; font-size: 18px; }
                                            </style>
                                        </head>
                                        <body>
                                            <h1>Escaneie para Acessar</h1>
                                            <p>Acesse nosso ${qrMode === 'local' ? 'Cardápio Local' : qrMode === 'externo' ? 'Cardápio de Delivery' : 'Cardápio Digital'}</p>
                                            <img src="${qrUrl}" onload="window.print();window.close()" />
                                            <div class="footer">${settings?.storeName || 'Nossa Loja'}</div>
                                        </body>
                                    </html>
                                `);
                                printWindow.document.close();
                            }
                        }}
                        className="w-full min-h-[40px] flex items-center justify-center gap-2 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-lg font-medium text-xs transition-colors"
                    >
                        <Printer size={15} /> Imprimir QR Code
                    </button>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <button
                    onClick={() => handleCopyLink('geral')}
                    className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors text-left"
                  >
                    <span className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                      {copiedLink === 'geral' ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} className="text-slate-500" />}
                      {copiedLink === 'geral' ? 'Link geral copiado' : 'Copiar link geral'}
                    </span>
                    <ChevronDown size={14} className="-rotate-90 text-slate-400" />
                  </button>
                  {(settings.isTableOrderActive !== false || settings.isCommandOrderActive !== false) && (
                    <button
                      onClick={() => handleCopyLink('local', '&modo=local')}
                      className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors text-left"
                    >
                      <span className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                        {copiedLink === 'local' ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} className="text-slate-500" />}
                        {copiedLink === 'local'
                          ? 'Link local copiado'
                          : settings.isTableOrderActive !== false && settings.isCommandOrderActive !== false
                            ? 'Copiar link local (mesas/comandas)'
                            : settings.isTableOrderActive !== false
                              ? 'Copiar link local (mesas)'
                              : 'Copiar link local (comandas)'}
                      </span>
                      <ChevronDown size={14} className="-rotate-90 text-slate-400" />
                    </button>
                  )}
                  <button
                    onClick={() => handleCopyLink('externo', '&modo=externo')}
                    className="w-full min-h-[42px] flex items-center justify-between px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100 rounded-lg border border-slate-200 transition-colors text-left"
                  >
                    <span className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                      {copiedLink === 'externo' ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} className="text-slate-500" />}
                      {copiedLink === 'externo' ? 'Link externo copiado' : 'Copiar link delivery/retirada'}
                    </span>
                    <ChevronDown size={14} className="-rotate-90 text-slate-400" />
                  </button>
                  <a
                    href={`/#/cardapio${lojaParam}`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium text-xs transition-colors mt-1"
                  >
                    <ExternalLink size={15} />
                    <span>Abrir cardápio online</span>
                  </a>
                </div>
            </section>
        </div>
      </div>
    </div>
  );
};

const StatCard = ({ label, value, sub, accent = 'text-slate-900' }: { label: string; value: string; sub?: string; accent?: string }) => (
  <div className="p-4 sm:p-5 flex flex-col justify-between">
    <p className="text-xs text-slate-500 font-medium">{label}</p>
    <p className={`text-lg sm:text-xl font-bold tabular-nums tracking-tight mt-1 ${accent}`}>{value}</p>
    {sub && <p className="text-xs text-slate-500 tabular-nums mt-0.5">{sub}</p>}
  </div>
);

const OpPanelLink = ({ to, label, icon }: { to: string; label: string; icon: React.ReactNode }) => {
  let type = '';
  if (to.startsWith('/pdv')) type = 'pdv';
  else if (to.startsWith('/atendimento')) type = 'atendente';
  else if (to.startsWith('/entregas')) type = 'entregador';
  else if (to.startsWith('/cozinha')) type = 'cozinha';
  else if (to.startsWith('/tv')) type = 'tv';
  else if (to.startsWith('/cardapio')) type = 'cardapio';

  const qIdx = to.indexOf('?');
  const queryStr = qIdx !== -1 ? to.slice(qIdx + 1) : '';
  const searchPrefix = type ? `/?type=${type}${queryStr ? `&${queryStr}` : ''}` : '';

  return (
    <a
      href={`${searchPrefix}#${to}`}
      target="_blank"
      rel="noreferrer"
      className="min-h-[72px] p-3 rounded-xl flex flex-col items-center justify-center gap-1.5 border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 hover:text-slate-900 transition-colors text-center"
    >
      <span className="text-slate-600">{icon}</span>
      <span className="text-xs font-medium leading-tight">{label}</span>
    </a>
  );
};

const generateChartData = (orders: Order[]) => {
    const days = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const data = days.map(d => ({ name: d, sales: 0 }));
    orders.filter(o => o.status !== 'CANCELADO' && o.status !== 'PREPARANDO').forEach(o => {
        const day = new Date(o.createdAt).getDay();
        data[day].sales += Number(o.total) || 0;
    });
    // Reordenar para começar da Segunda-feira
    return [...data.slice(1), data[0]];
};

export default AdminDashboard;
