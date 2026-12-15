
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
    <div className={`space-y-8 pb-12 text-zinc-900 animate-fade-in ${isPrintingCommissionsOnly ? 'print-commissions-only' : ''}`}>
      {/* CABEÇALHO */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
        <div>
           <h1 className="text-3xl font-brand font-bold text-gray-800">Painel de Gestão</h1>
           <p className="text-gray-500 text-sm">Monitoramento em tempo real do faturamento.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => window.print()} className="flex items-center gap-2 px-6 py-3 bg-primary text-white rounded-xl font-bold shadow-lg hover:opacity-90 transition-all active:scale-95 text-xs">
            <Printer size={16} className="text-secondary" /> Imprimir Tudo
          </button>
        </div>
      </div>

      {/* BARRA DE FILTROS - SIMPLIFICADA (SÓ DIA) */}
      <div className="bg-white p-5 rounded-[2.5rem] shadow-sm border border-gray-100 flex flex-wrap items-center gap-6 no-print">
        <div className="flex items-center gap-3 text-primary">
            <Filter size={20} className="text-secondary" />
            <span className="text-xs font-black uppercase tracking-widest">Filtros:</span>
        </div>
        
        <div className="flex flex-col gap-1">
            <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Selecionar Dia</label>
            <select 
                value={filterDay} 
                onChange={(e) => setFilterDay(Number(e.target.value))}
                className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:ring-2 focus:ring-secondary/20 min-w-[150px] shadow-sm"
            >
                <option value={0}>Mês Inteiro (Todos)</option>
                {Array.from({ length: new Date(filterYear, filterMonth, 0).getDate() }, (_, i) => (
                    <option key={i + 1} value={i + 1}>Apenas Dia {i + 1}</option>
                ))}
            </select>
        </div>

        <div className="flex gap-4">
            <div className="flex flex-col gap-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Selecionar Mês</label>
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
                            setFilterDay(0); // reset day when changing month
                        }
                    }}
                    className="bg-gray-50 border border-gray-100 rounded-xl px-4 py-3 text-xs font-bold outline-none focus:ring-2 focus:ring-secondary/20 min-w-[150px] shadow-sm"
                >
                    <option value="both">
                        Ambos os meses
                    </option>
                    <option value={`${currentYearValue}-${currentMonthValue}`}>
                        {months[currentMonthValue - 1]} / {currentYearValue} (Atual)
                    </option>
                    <option value={`${previousYearValue}-${previousMonthValue}`}>
                        {months[previousMonthValue - 1]} / {previousYearValue} (Anterior)
                    </option>
                </select>
            </div>
        </div>

        <div className="ml-auto flex items-center gap-4">
            <div className="hidden lg:flex flex-col items-end">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-none mb-1">Total de Pedidos</p>
                <p className="text-sm font-bold text-primary">{filteredOrders.length}</p>
            </div>
            <div className="hidden lg:flex w-12 h-12 bg-orange-50 rounded-2xl items-center justify-center text-orange-500 shadow-sm border border-orange-100">
                <Calendar size={22} />
            </div>
        </div>
      </div>

      {/* CABEÇALHO DE IMPRESSÃO - OTIMIZADO */}
      <div className="hidden print:block mb-8 border-b-2 border-primary pb-6">
          <div className="flex justify-between items-end">
              <div>
                <h2 className="text-2xl font-brand font-bold text-primary">{settings.storeName}</h2>
                <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-1">Relatório Administrativo</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-black text-primary uppercase tracking-tighter">Período Selecionado:</p>
                <p className="text-lg font-bold">
                    {filterMonth === -1 ? 'Últimos 2 Meses' : (filterDay !== 0 ? `${filterDay} de ` : 'Mês de ') + months[filterMonth - 1] + ' de ' + filterYear}
                </p>
              </div>
          </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 print:block">
        <div className="lg:col-span-8 space-y-8 print:block print:w-full">
            {/* CARDS DE ATALHO (SUMIR NA IMPRESSÃO) */}
            <section className="space-y-3 no-print">
                <h2 className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-1">Painéis Operacionais</h2>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                    <OpPanelLink to={`/pdv${lojaParam}`} label="PDV / Caixa" icon={<ShoppingBag size={24} />} color="bg-green-50 text-green-600 border-green-100" />
                    <OpPanelLink to={`/atendimento${lojaParam}`} label="Atendimento" icon={<UserRound size={24} />} color="bg-orange-50 text-orange-600 border-orange-100" />
                    <OpPanelLink to={`/entregas${lojaParam}`} label="Entregas" icon={<Truck size={24} />} color="bg-blue-50 text-blue-600 border-blue-100" />
                    <OpPanelLink to={`/cozinha${lojaParam}`} label="Produção" icon={<ChefHat size={24} />} color="bg-blue-50 text-blue-600 border-blue-100" />
                    <OpPanelLink to={`/tv${lojaParam}`} label="Painel TV" icon={<Tv size={24} />} color="bg-purple-50 text-purple-600 border-purple-100" />
                    {onLogout && (
                        <button 
                            onClick={onLogout}
                            className="p-6 rounded-[2.5rem] flex flex-col items-center gap-3 border transition-all active:scale-95 bg-red-50 text-red-600 border-red-100 shadow-sm hover:shadow-xl group"
                        >
                            <div className="p-3 bg-white rounded-2xl shadow-sm transition-transform group-hover:scale-110">
                                <LogOut size={24} />
                            </div>
                            <span className="text-xs font-black uppercase tracking-widest">Sair</span>
                        </button>
                    )}
                </div>
            </section>

            {/* KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 no-print-commissions">
                <StatCard icon={<TrendingUp className="text-green-500" />} label="Faturamento" value={`R$ ${totalSales.toFixed(2)}`} color="bg-green-50" />
                <StatCard icon={<ShoppingBag className="text-blue-500" />} label="Vendas (Qtd)" value={totalOrdersCount.toString()} color="bg-blue-50" />
                <StatCard icon={<XCircle className="text-red-500" />} label="Cancelamentos" value={canceledOrdersCount.toString()} color="bg-red-50" />
                <StatCard icon={<TrendingUp className="text-red-500 rotate-180" />} label="Custo Total" value={`R$ ${profitData.costTotal.toFixed(2)}`} color="bg-red-50/50" />
                <StatCard icon={<TrendingUp className="text-emerald-500" />} label="Lucro Líquido" value={`R$ ${profitData.profitTotal.toFixed(2)} (${profitData.profitMarginTotal.toFixed(1)}%)`} color="bg-emerald-50" />
            </div>

            {/* GRÁFICO */}
            <section className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 no-print-commissions">
                <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                    <TrendingUp className="text-secondary" /> {filterDay !== 0 ? `Desempenho Dia ${filterDay}` : `Faturamento por Dia da Semana (${months[filterMonth-1]})`}
                </h2>
                <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={chartData}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fontSize: 10, fontWeight: 'bold'}} />
                            <YAxis axisLine={false} tickLine={false} tick={{fontSize: 10, fontWeight: 'bold'}} />
                            <Tooltip cursor={{fill: '#f9fafb'}} contentStyle={{borderRadius: '1rem', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)'}} />
                            <Bar dataKey="sales" radius={[10, 10, 10, 10]} barSize={20}>
                                {chartData.map((entry, index) => (
                                    <Cell key={`cell-${index}`} fill={index === 5 || index === 6 ? '#f68c3e' : '#001F3F'} />
                                ))}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
                <p className="text-[9px] text-gray-400 mt-4 text-center italic">Relatório gerado em {currentYearValue}. {filterDay === 0 ? "Exibindo média acumulada do mês." : `Exibindo dados do dia ${filterDay}.`}</p>
            </section>

            {/* RELATÓRIO DE LUCRATIVIDADE */}
            <section className="bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 no-print-commissions">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                        <TrendingUp className="text-emerald-500" /> Relatório de Lucratividade
                    </h2>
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
                            className="flex items-center gap-2 px-4 py-2 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-emerald-100 transition-all no-print"
                        >
                            <Printer size={14} /> Imprimir Relatório de Lucro
                        </button>
                    )}
                </div>
                <p className="text-xs text-gray-500 mb-4 no-print">Análise detalhada de custos, receitas e lucratividade real por produto.</p>
                
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 mb-6 no-print">
                    <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100 flex flex-col">
                        <span className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Faturamento Bruto</span>
                        <span className="text-lg font-black text-gray-700 mt-1">R$ {totalSales.toFixed(2)}</span>
                    </div>
                    <div className="bg-amber-50/40 p-4 rounded-2xl border border-amber-100/50 flex flex-col">
                        <span className="text-[10px] font-black uppercase text-amber-600 tracking-widest">Cashback Utilizado</span>
                        <span className="text-lg font-black text-amber-700 mt-1">R$ {profitData.cashbackTotal.toFixed(2)}</span>
                    </div>
                    <div className="bg-blue-50/50 p-4 rounded-2xl border border-blue-100 flex flex-col">
                        <span className="text-[10px] font-black uppercase text-blue-600 tracking-widest">Taxas de Cartão</span>
                        <span className="text-lg font-black text-blue-800 mt-1">R$ {profitData.totalCardFees.toFixed(2)}</span>
                    </div>
                    <div className="bg-gray-50 p-4 rounded-2xl border border-gray-100 flex flex-col">
                        <span className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Custo de Aquisição</span>
                        <span className="text-lg font-black text-gray-700 mt-1">R$ {profitData.costTotal.toFixed(2)}</span>
                    </div>
                    <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-100 flex flex-col">
                        <span className="text-[10px] font-black uppercase text-emerald-600 tracking-widest">Lucro Líquido Real</span>
                        <span className="text-lg font-black text-emerald-700 mt-1">
                            R$ {profitData.profitTotal.toFixed(2)} <span className="text-xs font-bold text-emerald-600">({profitData.profitMarginTotal.toFixed(1)}%)</span>
                        </span>
                    </div>
                </div>

                <div className="bg-amber-50/30 border border-amber-200/50 text-amber-800 text-xs p-4 rounded-2xl mb-6 flex flex-col gap-2 no-print leading-relaxed">
                    <div className="flex items-center gap-1.5 font-bold text-amber-900">
                        <span className="inline-block w-2 h-2 rounded-full bg-amber-500"></span>
                        Demonstrativo de Promoções e Fidelidade:
                    </div>
                    <p>
                        • <strong>Descontos de Promoções/Cupons e PDV</strong>: Totalizaram <strong>R$ {profitData.couponDiscountsTotal.toFixed(2)}</strong> no período filtrado. Como os descontos reduzem o valor líquido cobrado no pedido, eles já estão deduzidos automaticamente do faturamento bruto e do lucro.
                    </p>
                    {profitData.manualDiscountsTotal > 0 && (
                      <p>
                          • <strong>Descontos Manuais (PDV)</strong>: Totalizaram <strong>R$ {profitData.manualDiscountsTotal.toFixed(2)}</strong> em descontos concedidos manualmente no fechamento de vendas no PDV (já deduzidos do faturamento).
                      </p>
                    )}
                    <p>
                        • <strong>Cashback</strong>: Totalizou <strong>R$ {profitData.cashbackTotal.toFixed(2)}</strong> de saldo utilizado como pagamento pelos clientes. Ele funciona como um desconto de fidelidade oferecido pela loja, sendo por isso deduzido integralmente do faturamento líquido e do Lucro Líquido Real da loja.
                    </p>
                    {profitData.totalCardFees > 0 && (
                      <p>
                          • <strong>Taxas de Cartão (Débito e Crédito Parcelado)</strong>: Totalizaram <strong>R$ {profitData.totalCardFees.toFixed(2)}</strong> em taxas de maquininha repassadas aos clientes no PDV, Painel do Vendedor e Cardápios.
                      </p>
                    )}
                    {profitData.rouletteDiscountsTotal > 0 && (
                      <p>
                          • <strong>Descontos da Roleta</strong>: Totalizaram <strong>R$ {profitData.rouletteDiscountsTotal.toFixed(2)}</strong> em descontos concedidos aos clientes que giraram a roleta no cardápio externo. Estes descontos já estão deduzidos do faturamento bruto dos pedidos.
                      </p>
                    )}
                    {profitData.rouletteItemsCostTotal > 0 && (
                      <p>
                          • <strong>Custo de Prêmios da Roleta</strong>: Representou um custo real de <strong>R$ {profitData.rouletteItemsCostTotal.toFixed(2)}</strong> em produtos concedidos gratuitamente como brinde (reduzindo o lucro líquido real sem gerar receita).
                      </p>
                    )}
                </div>

                {/* DISTRIBUIÇÃO POR MEIO DE PAGAMENTO & TAXAS */}
                <div className="mb-6 no-print">
                    <h3 className="text-xs font-black uppercase tracking-wider text-gray-500 mb-3 flex items-center gap-1.5">
                        <span>💳</span> Meios de Pagamento & Taxas de Cartão
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                        <div className="bg-indigo-50/50 p-3.5 rounded-2xl border border-indigo-100 flex flex-col justify-between">
                            <div>
                                <span className="text-[10px] font-black uppercase text-indigo-700 tracking-wider block">Crédito</span>
                                <span className="text-base font-black text-indigo-950 mt-0.5 block">R$ {profitData.creditTotal.toFixed(2)}</span>
                            </div>
                            {profitData.creditFeesTotal > 0 && (
                                <span className="text-[10px] font-bold text-indigo-600 bg-indigo-100/60 px-2 py-0.5 rounded-lg mt-2 inline-block">
                                    Taxas: +R$ {profitData.creditFeesTotal.toFixed(2)}
                                </span>
                            )}
                        </div>

                        <div className="bg-teal-50/50 p-3.5 rounded-2xl border border-teal-100 flex flex-col justify-between">
                            <div>
                                <span className="text-[10px] font-black uppercase text-teal-700 tracking-wider block">Débito</span>
                                <span className="text-base font-black text-teal-950 mt-0.5 block">R$ {profitData.debitTotal.toFixed(2)}</span>
                            </div>
                            {profitData.debitFeesTotal > 0 && (
                                <span className="text-[10px] font-bold text-teal-600 bg-teal-100/60 px-2 py-0.5 rounded-lg mt-2 inline-block">
                                    Taxas: +R$ {profitData.debitFeesTotal.toFixed(2)}
                                </span>
                            )}
                        </div>

                        <div className="bg-cyan-50/50 p-3.5 rounded-2xl border border-cyan-100 flex flex-col justify-between">
                            <div>
                                <span className="text-[10px] font-black uppercase text-cyan-700 tracking-wider block">PIX</span>
                                <span className="text-base font-black text-cyan-950 mt-0.5 block">R$ {profitData.pixTotal.toFixed(2)}</span>
                            </div>
                            <span className="text-[10px] font-bold text-cyan-600 bg-cyan-100/60 px-2 py-0.5 rounded-lg mt-2 inline-block">
                                Instantâneo
                            </span>
                        </div>

                        <div className="bg-emerald-50/50 p-3.5 rounded-2xl border border-emerald-100 flex flex-col justify-between">
                            <div>
                                <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider block">Dinheiro</span>
                                <span className="text-base font-black text-emerald-950 mt-0.5 block">R$ {profitData.cashTotal.toFixed(2)}</span>
                            </div>
                            <span className="text-[10px] font-bold text-emerald-600 bg-emerald-100/60 px-2 py-0.5 rounded-lg mt-2 inline-block">
                                Em Espécie
                            </span>
                        </div>

                        <div className="bg-orange-50/50 p-3.5 rounded-2xl border border-orange-100 flex flex-col justify-between">
                            <div>
                                <span className="text-[10px] font-black uppercase text-orange-700 tracking-wider block">Vales / Outros</span>
                                <span className="text-base font-black text-orange-950 mt-0.5 block">R$ {profitData.valesTotal.toFixed(2)}</span>
                            </div>
                            <span className="text-[10px] font-bold text-orange-600 bg-orange-100/60 px-2 py-0.5 rounded-lg mt-2 inline-block">
                                Convênios / Tickets
                            </span>
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto max-h-[400px] overflow-y-auto custom-scrollbar print:h-auto print:max-h-none print:overflow-visible">
                    <table className="w-full text-left border-collapse relative print:static">
                        <thead className="sticky top-0 z-10 bg-white print:static">
                            <tr className="border-b border-gray-100">
                                <th className="pb-4 pt-2 text-[10px] font-black uppercase tracking-widest text-gray-400 bg-white">Produto</th>
                                <th className="pb-4 pt-2 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right bg-white">Qtd Vendida</th>
                                <th className="pb-4 pt-2 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right bg-white">Receita</th>
                                <th className="pb-4 pt-2 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right bg-white">Custo Total</th>
                                <th className="pb-4 pt-2 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right bg-white">Lucro Líquido</th>
                                <th className="pb-4 pt-2 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right bg-white">Margem</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {profitData.productsProfitDetails.map((item, index) => (
                                <tr key={index} className="hover:bg-gray-50/50 transition-colors">
                                    <td className="py-4 text-sm font-bold text-gray-800">
                                        {item.name}
                                        <div className="text-[10px] text-gray-400 font-normal">{item.category}</div>
                                    </td>
                                    <td className="py-4 text-sm font-semibold text-gray-600 text-right">{item.quantity}</td>
                                    <td className="py-4 text-sm font-semibold text-gray-700 text-right">R$ {item.revenue.toFixed(2)}</td>
                                    <td className="py-4 text-sm font-semibold text-gray-500 text-right">R$ {item.cost.toFixed(2)}</td>
                                    <td className="py-4 text-sm font-black text-emerald-600 text-right">R$ {item.profit.toFixed(2)}</td>
                                    <td className="py-4 text-sm text-right">
                                        <span className="inline-block px-2.5 py-1 bg-emerald-50 text-emerald-700 rounded-lg text-xs font-bold">
                                            {item.margin.toFixed(1)}%
                                        </span>
                                    </td>
                                </tr>
                            ))}
                            {profitData.productsProfitDetails.length === 0 && (
                                <tr>
                                    <td colSpan={6} className="py-8 text-center text-sm font-bold text-gray-400">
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
            <section className={`bg-white p-8 rounded-[3rem] shadow-sm border border-gray-100 ${commissions.length > 0 ? '' : 'no-print'}`}>
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-xl font-bold text-gray-800 flex items-center gap-2">
                        <UserRound className="text-secondary" /> Comissões de Atendentes
                    </h2>
                    {commissions.length > 0 && (
                        <button 
                            onClick={() => {
                                setIsPrintingCommissionsOnly(true);
                                setTimeout(() => {
                                    window.print();
                                    setIsPrintingCommissionsOnly(false);
                                }, 100);
                            }} 
                            className="flex items-center gap-2 px-4 py-2 bg-secondary/10 text-secondary rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-secondary/20 transition-all no-print"
                        >
                            <Printer size={14} /> Imprimir Comissões
                        </button>
                    )}
                </div>
                <p className="text-xs text-gray-500 mb-4 no-print">Baseado em todos os pedidos lançados pelo atendente no período selecionado.</p>
                <div className="overflow-x-auto print:overflow-visible">
                    <table className="w-full text-left border-collapse print:static">
                        <thead>
                            <tr className="border-b border-gray-100">
                                <th className="pb-4 text-[10px] font-black uppercase tracking-widest text-gray-400">Atendente</th>
                                <th className="pb-4 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right">Taxa (%)</th>
                                <th className="pb-4 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right">Total Vendas</th>
                                <th className="pb-4 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right">Comissão</th>
                                <th className="pb-4 text-[10px] font-black uppercase tracking-widest text-gray-400 text-right no-print">Ações</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {commissions.map((item, index) => (
                                <tr key={index} className="hover:bg-gray-50/50 transition-colors">
                                    <td className="py-4 text-sm font-bold text-gray-800">{item.name}</td>
                                    <td className="py-4 text-sm font-bold text-gray-500 text-right">{item.rate > 0 ? `${item.rate}%` : 'Taxa Fixa'}</td>
                                    <td className="py-4 text-sm font-black text-primary text-right">
                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.totalSales)}
                                    </td>
                                    <td className="py-4 text-sm font-black text-green-600 text-right">
                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(item.commissionValue)}
                                    </td>
                                    <td className="py-4 text-right no-print">
                                      {item.commissionValue > 0 && onSave && (
                                        <button 
                                          onClick={() => handlePayCommission(item.staffId, item.name)}
                                          className="px-3 py-1.5 bg-green-100 text-green-700 hover:bg-green-200 font-bold text-xs rounded-xl transition-colors"
                                        >
                                          PAGAR
                                        </button>
                                      )}
                                    </td>
                                </tr>
                            ))}
                            {commissions.length === 0 && (
                                <tr>
                                    <td colSpan={5} className="py-8 text-center text-sm font-bold text-gray-400">
                                        Nenhuma comissão registrada para este período.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>

        <div className="lg:col-span-4 space-y-8 no-print">
            {/* DIVULGAÇÃO (SUMIR NA IMPRESSÃO) */}
            <section className="bg-primary text-white p-8 rounded-[3rem] shadow-xl relative overflow-hidden print:hidden">
                <div className="absolute -top-10 -right-10 w-32 h-32 bg-secondary opacity-20 rounded-full blur-3xl"></div>
                <h2 className="text-xl font-brand font-bold mb-2 flex items-center gap-2">
                    <Smartphone className="text-secondary" /> Seu App na Mão
                </h2>
                <p className="text-white/60 text-xs mb-6 font-medium leading-relaxed">
                    Divulgue seu cardápio para os clientes instalarem o WebApp da sua unidade.
                </p>

                <div className="bg-white p-6 rounded-[2.5rem] flex flex-col items-center mb-6 shadow-2xl relative">
                    <div className="flex gap-2 w-full mb-4">
                       <button onClick={() => setQrMode('geral')} className={`flex-1 text-[9px] font-bold py-2 rounded-xl transition-all ${qrMode === 'geral' ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-500'}`}>Geral</button>
                       {(settings.isTableOrderActive !== false || settings.isCommandOrderActive !== false) && (
                         <button onClick={() => setQrMode('local')} className={`flex-1 text-[9px] font-bold py-2 rounded-xl transition-all ${qrMode === 'local' ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-500'}`}>Interno</button>
                       )}
                       <button onClick={() => setQrMode('externo')} className={`flex-1 text-[9px] font-bold py-2 rounded-xl transition-all ${qrMode === 'externo' ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-500'}`}>Externo</button>
                    </div>

                    <div className="bg-slate-50 p-4 rounded-3xl border border-slate-100 mb-4" id="print-qr-target">
                        <img 
                          src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(`${window.location.origin}/#/cardapio${lojaParam}${qrMode === 'local' ? '&modo=local' : qrMode === 'externo' ? '&modo=externo' : ''}`)}`} 
                          alt={`QR Code ${qrMode}`}
                          className="w-36 h-36"
                        />
                    </div>
                    <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest text-center mb-4">
                        QR Code {qrMode === 'geral' ? 'Completo' : qrMode === 'local' ? 'Atendimento Local' : 'para Delivery/Retirada'}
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
                        className="flex items-center justify-center gap-2 w-full py-3 bg-secondary/10 text-secondary rounded-xl font-bold hover:bg-secondary/20 transition-colors"
                    >
                        <Printer size={16} /> Imprimir QR Code
                    </button>
                </div>

                <div className="space-y-3">
                    <button 
                        onClick={() => handleCopyLink('geral')}
                        className="w-full flex items-center justify-between p-4 bg-white/10 hover:bg-white/20 rounded-2xl border border-white/10 transition-all group"
                    >
                        <div className="flex items-center gap-3">
                            {copiedLink === 'geral' ? <Check size={18} className="text-green-400" /> : <Copy size={18} className="text-secondary" />}
                            <span className="text-xs font-bold">{copiedLink === 'geral' ? 'Copiado!' : 'Copiar Link Geral (Todos os tipos)'}</span>
                        </div>
                        {copiedLink !== 'geral' && <ChevronDown size={16} className="-rotate-90 opacity-20" />}
                    </button>
                    {(settings.isTableOrderActive !== false || settings.isCommandOrderActive !== false) && (
                      <button 
                          onClick={() => handleCopyLink('local', '&modo=local')}
                          className="w-full flex items-center justify-between p-4 bg-white/10 hover:bg-white/20 rounded-2xl border border-white/10 transition-all group"
                      >
                          <div className="flex items-center gap-3">
                              {copiedLink === 'local' ? <Check size={18} className="text-green-400" /> : <Copy size={18} className="text-secondary" />}
                              <span className="text-xs font-bold">
                                {copiedLink === 'local'
                                  ? 'Copiado!'
                                  : settings.isTableOrderActive !== false && settings.isCommandOrderActive !== false
                                    ? 'Copiar Link Atendimento Local (Mesas/Comandas)'
                                    : settings.isTableOrderActive !== false
                                      ? 'Copiar Link Atendimento Local (Mesas)'
                                      : 'Copiar Link Atendimento Local (Comandas)'}
                              </span>
                          </div>
                          {copiedLink !== 'local' && <ChevronDown size={16} className="-rotate-90 opacity-20" />}
                      </button>
                    )}
                    <button 
                        onClick={() => handleCopyLink('externo', '&modo=externo')}
                        className="w-full flex items-center justify-between p-4 bg-white/10 hover:bg-white/20 rounded-2xl border border-white/10 transition-all group"
                    >
                        <div className="flex items-center gap-3">
                            {copiedLink === 'externo' ? <Check size={18} className="text-green-400" /> : <Copy size={18} className="text-secondary" />}
                            <span className="text-xs font-bold">{copiedLink === 'externo' ? 'Copiado!' : 'Copiar Link Externo (Entrega/Retirada)'}</span>
                        </div>
                        {copiedLink !== 'externo' && <ChevronDown size={16} className="-rotate-90 opacity-20" />}
                    </button>
                    <a 
                      href={`/#/cardapio${lojaParam}`} 
                      target="_blank" 
                      rel="noreferrer" 
                      className="w-full flex items-center justify-between p-4 bg-secondary text-primary rounded-2xl font-bold transition-all shadow-lg active:scale-95"
                    >
                        <div className="flex items-center gap-3">
                            <ExternalLink size={18} />
                            <span className="text-xs uppercase tracking-wider font-black">Ver Cardápio Online</span>
                        </div>
                    </a>
                </div>
            </section>
        </div>
      </div>
    </div>
  );
};

const StatCard = ({ icon, label, value, color }: any) => (
    <div className={`${color} p-6 rounded-[2.5rem] flex items-center gap-5 border border-white/50 shadow-sm hover:shadow-lg transition-all print:border-gray-200 print:shadow-none print:bg-transparent`}>
        <div className="p-4 bg-white rounded-3xl shadow-sm border border-gray-50">{icon}</div>
        <div>
            <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest leading-none mb-1">{label}</p>
            <p className="text-xl font-black text-gray-800">{value}</p>
        </div>
    </div>
);

const OpPanelLink = ({ to, label, icon, color }: any) => {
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
        <a href={`${searchPrefix}#${to}`} target="_blank" rel="noreferrer" className={`p-6 rounded-[2.5rem] flex flex-col items-center gap-3 border transition-all active:scale-95 ${color} shadow-sm hover:shadow-xl group`}>
            <div className="p-3 bg-white rounded-2xl shadow-sm transition-transform group-hover:scale-110">{icon}</div>
            <span className="text-xs font-black uppercase tracking-widest">{label}</span>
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
