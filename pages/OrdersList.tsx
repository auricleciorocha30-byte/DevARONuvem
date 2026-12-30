
import React, { useState, useMemo, useEffect } from 'react';
import { Order, OrderStatus, Product, OrderType, OrderItem, StoreSettings } from '../types';
import { Clock, Printer, UserRound, CheckCircle2, DollarSign, AlertCircle, MapPin, Phone, MessageSquare, Ticket, Percent, Navigation, CreditCard, Wallet, Banknote, FileText, Loader2, Search, Trash2, User, ChevronLeft, ChevronRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getComboItems } from '../lib/formatters';

interface Props {
  orders: Order[];
  updateStatus: (id: string, status: OrderStatus) => void;
  products: Product[];
  addOrder: (order: Order) => void;
  settings: StoreSettings;
  updateOrder: (id: string, updates: Partial<Order>) => Promise<void>;
}

interface GroupedOrder {
  id: string;
  displayId?: string;
  originalOrderIds: string[];
  type: OrderType;
  tableNumber?: string;
  customerName?: string;
  customerPhone?: string;
  customerCpf?: string;
  items: OrderItem[];
  status: OrderStatus;
  total: number;
  serviceFee?: number;
  createdAt: number;
  paymentMethod?: string;
  deliveryAddress?: string;
  referencePoint?: string;
  notes: string[];
  waitstaffName?: string;
  changeFor?: number;
  couponApplied?: string;
  discountAmount?: number;
  deliveryFee?: number;
  cardFee?: number;
  installments?: number;
  nfceReference?: string;
  nfceStatus?: string;
  scheduledTime?: string;
  deliveryDriverId?: string;
}

const OrdersList: React.FC<Props> = ({ orders, updateStatus, products, addOrder, settings, updateOrder }) => {
  const isTablesEnabled = settings.isTableOrderActive !== false;
  const isCommandsEnabled = settings.isCommandOrderActive !== false;
  const [filterType, setFilterType] = useState<'TODOS' | OrderType | 'FINALIZADOS'>('TODOS');
  const [printOrder, setPrintOrder] = useState<GroupedOrder | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isEmittingNfce, setIsEmittingNfce] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    if ((filterType === 'MESA' && !isTablesEnabled) || (filterType === 'COMANDA' && !isCommandsEnabled)) {
      setFilterType('TODOS');
    }
  }, [filterType, isTablesEnabled, isCommandsEnabled]);

  const displayGroups = useMemo(() => {
    let filteredOrders = orders;
    
    // Sort orders by created date descending (newest first)
    filteredOrders = [...filteredOrders].sort((a, b) => b.createdAt - a.createdAt);

    if (filterType === 'FINALIZADOS') {
      filteredOrders = filteredOrders.filter(o => o.status === 'ENTREGUE');
    } else {
      filteredOrders = filteredOrders.filter(o => o.status !== 'ENTREGUE' && o.status !== 'CANCELADO');
      if (filterType !== 'TODOS') {
        filteredOrders = filteredOrders.filter(o => o.type === filterType);
      }
    }
    
    // Apply search filter if one exists
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      filteredOrders = filteredOrders.filter(o => 
        (o.customerName?.toLowerCase().includes(term)) ||
        (o.customerPhone?.toLowerCase().includes(term)) ||
        (o.displayId?.toLowerCase().includes(term)) ||
        (o.tableNumber?.toLowerCase().includes(term)) ||
        (o.id.toLowerCase().includes(term))
      );
    }
    
    const groupsMap = new Map<string, GroupedOrder>();
    
    filteredOrders.forEach(order => {
        const key = (order.type === 'MESA' || order.type === 'COMANDA') && order.status !== 'ENTREGUE'
            ? `${order.type}-${order.tableNumber}` 
            : `${order.type}-${order.customerName}-${order.customerPhone}-${order.id}`;
            
        if (groupsMap.has(key)) {
            const existing = groupsMap.get(key)!;
            order.items.forEach(newItem => {
                const isNewPrize = Boolean(newItem.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(newItem.name || ''));
                const existingItem = existing.items.find(i => {
                    const isExistingPrize = Boolean(i.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(i.name || ''));
                    return i.productId === newItem.productId && isExistingPrize === isNewPrize;
                });
                if (existingItem) {
                    existingItem.quantity += newItem.quantity;
                } else {
                    existing.items.push({ ...newItem });
                }
            });
            existing.total += order.total;
            existing.serviceFee = (existing.serviceFee || 0) + (order.serviceFee || 0);
            existing.cardFee = (existing.cardFee || 0) + (order.cardFee || 0);
            existing.originalOrderIds.push(order.id);
            if (order.notes && order.notes.trim() !== "") existing.notes.push(order.notes);
            if (order.customerCpf && !existing.customerCpf) existing.customerCpf = order.customerCpf;
            if (order.deliveryFee && !existing.deliveryFee) existing.deliveryFee = order.deliveryFee;
        } else {
            groupsMap.set(key, {
                id: order.id,
                displayId: order.displayId,
                originalOrderIds: [order.id],
                type: order.type,
                tableNumber: order.tableNumber,
                customerName: order.customerName,
                customerPhone: order.customerPhone,
                customerCpf: order.customerCpf,
                items: [...order.items],
                status: order.status,
                total: order.total,
                serviceFee: order.serviceFee,
                createdAt: order.createdAt,
                paymentMethod: order.paymentMethod,
                deliveryAddress: order.deliveryAddress,
                referencePoint: order.referencePoint,
                notes: order.notes && order.notes.trim() !== "" ? [order.notes] : [],
                waitstaffName: order.waitstaffName,
                changeFor: order.changeFor,
                couponApplied: order.couponApplied,
                discountAmount: order.discountAmount,
                deliveryFee: order.deliveryFee,
                cardFee: order.cardFee,
                installments: order.installments,
                nfceReference: order.nfce_reference,
                nfceStatus: order.nfce_status,
                scheduledTime: order.scheduledTime,
                deliveryDriverId: order.deliveryDriverId
            });
        }
    });

    return Array.from(groupsMap.values()).sort((a, b) => b.createdAt - a.createdAt);
  }, [orders, filterType, searchTerm]);

  const itemsPerPage = 20;
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterType, searchTerm]);

  const totalPages = Math.ceil(displayGroups.length / itemsPerPage);
  const currentGroups = displayGroups.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  const handleEmitNfce = async (group: GroupedOrder) => {
    if (settings?.lockedFeatures?.includes('NFE')) {
      alert("Módulo bloqueado. Fale com seu consultor para desbloquear a emissão de notas fiscais.");
      return;
    }
    if (!settings.focusNfeToken) {
      alert("Token da Focus NFe não configurado nas Integrações.");
      return;
    }
    if (!settings.cnpj) {
      alert("CNPJ da loja não configurado nas Configurações.");
      return;
    }

    const newWindow = window.open('about:blank', '_blank');
    if (!newWindow) {
      alert("Seu navegador bloqueou o pop-up para o PDF. Emitindo mesmo assim...");
    }
    setIsEmittingNfce(group.id);
    const reference = `order_${group.id}_${Date.now()}`;
    try {
      let customerCpf = group.customerCpf || '';
      
      const nfceData: any = {
        cnpj_emitente: settings.cnpj.replace(/\D/g, ''),
        data_emissao: new Date().toISOString(),
        indicador_inscricao_estadual_destinatario: 9,
        modalidade_frete: 9,
        local_destino: 1,
        presenca_comprador: 1,
        items: (() => {
          const itemsSubtotalNfce = group.items.reduce((s, it) => s + (Number(it.price || 0) * Number(it.quantity || 0)), 0);
          const totalDiscountNfce = Math.min(itemsSubtotalNfce, Math.max(0, Number(group.discountAmount || 0)));
          let distributedDiscount = 0;

          return group.items.map((item, index) => {
            const product = products.find(p => p.id === (item.originalProductId || item.productId));
            const itemBruto = +(Number(item.price || 0) * Number(item.quantity || 0)).toFixed(2);
            let itemDiscount = 0;
            if (totalDiscountNfce > 0 && itemsSubtotalNfce > 0) {
              if (index === group.items.length - 1) {
                itemDiscount = Math.min(itemBruto, Math.max(0, +(totalDiscountNfce - distributedDiscount).toFixed(2)));
              } else {
                itemDiscount = Math.min(itemBruto, +((itemBruto / itemsSubtotalNfce) * totalDiscountNfce).toFixed(2));
                distributedDiscount += itemDiscount;
              }
            }
            const baseCalculo = Math.max(0, +(itemBruto - itemDiscount).toFixed(2));

            return {
              numero_item: index + 1,
              codigo_produto: String(item.productId).substring(0, 60),
              descricao: item.name,
              quantidade_comercial: item.quantity,
              quantidade_tributavel: item.quantity,
              unidade_comercial: item.isByWeight ? 'KG' : 'UN',
              unidade_tributavel: item.isByWeight ? 'KG' : 'UN',
              valor_unitario_comercial: item.price,
              valor_unitario_tributavel: item.price,
              valor_bruto: itemBruto,
              ...(itemDiscount > 0 ? { valor_desconto: itemDiscount } : {}),
              codigo_barras_comercial: product?.barcode || 'SEM GTIN',
              codigo_barras_tributavel: product?.barcode || 'SEM GTIN',
              codigo_ncm: (product?.ncm || '21069090').replace(/\D/g, ''), 
              cfop: product?.cfop || (group.type === 'ENTREGA' ? '5102' : '5102'),
              icms_origem: 0,
              icms_situacao_tributaria: product?.icms_situacao_tributaria || '102',
              ...(settings.focusNfeTaxReformActive ? {
                ibs_cbs_base_calculo: baseCalculo,
                cbs_aliquota: Number(settings.focusNfeCbsAliquot ?? 0.90),
                ibs_aliquota: Number(settings.focusNfeIbsAliquot ?? 0.10)
              } : {})
            };
          });
        })(),
        formas_pagamento: [
          {
            forma_pagamento: group.paymentMethod === 'DINHEIRO' ? '01' : 
                            group.paymentMethod === 'CARTAO' ? '03' : 
                            group.paymentMethod === 'DEBITO' ? '04' : 
                            group.paymentMethod === 'PIX' ? '17' : '99',
            valor_pagamento: group.total
          }
        ]
      };

      if (customerCpf || group.customerName) {
        nfceData.destinatario = {
          nome: group.customerName || 'Consumidor',
          cpf: customerCpf.replace(/\D/g, '') || undefined,
        };
      }

      const response = await fetch('/api/focus-nfe/emit-nfce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: settings.focusNfeToken,
          environment: settings.focusNfeEnvironment,
          nfceData,
          reference: reference
        })
      });

      const result = await response.json();

      let finalResult = result;
      if (response.ok) {
        if (newWindow) {
            newWindow.document.write('<h2>Aguardando autorização da SEFAZ...</h2><p>Isso geralmente leva alguns segundos.</p>');
        }

        let retries = 0;
        while ((finalResult.status === 'processando_autorizacao' || finalResult.status === 'processando') && retries < 10) {
            await new Promise(r => setTimeout(r, 2000));
            const queryParams = new URLSearchParams({
                token: settings.focusNfeToken,
                environment: settings.focusNfeEnvironment || 'homologation',
                reference: reference
            });
            try {
                const checkRes = await fetch(`/api/focus-nfe/consult-nfce?${queryParams.toString()}`);
                if (checkRes.ok) finalResult = await checkRes.json();
            } catch (e) {
                console.error("Polling error", e);
            }
            retries++;
        }

        const isError = finalResult.status === 'erro_autorizacao' || finalResult.status === 'denegado' || finalResult.status === 'rejeitado';
        if (!isError) {
            await Promise.all(
                Array.from(new Set(group.originalOrderIds)).map(orderId =>
                    updateOrder(orderId, {
                        nfce_reference: reference,
                        nfce_status: finalResult.status === 'autorizado' ? 'AUTHORIZED' : 'PROCESSING'
                    })
                )
            );
        }
        
        let danfeUrl = finalResult.caminho_danfe;
        if (!danfeUrl && finalResult.caminho_xml_nota_fiscal) {
             danfeUrl = finalResult.caminho_xml_nota_fiscal.replace('.xml', '.html');
        }
        if (danfeUrl && newWindow) {
           const url = `https://${settings.focusNfeEnvironment === 'production' ? 'api' : 'homologacao'}.focusnfe.com.br${danfeUrl}`;
           try {
             newWindow.location.href = url;
             newWindow.focus();
           } catch(e) {
             window.open(url, '_blank')?.focus();
             newWindow.close();
           }
        } else if (danfeUrl) {
           const url = `https://${settings.focusNfeEnvironment === 'production' ? 'api' : 'homologacao'}.focusnfe.com.br${danfeUrl}`;
           window.open(url, '_blank')?.focus();
        } else {
           if (newWindow) newWindow.close();
           if (finalResult.status === 'processando_autorizacao' || finalResult.status === 'processando') {
             alert('A nota fiscal ainda está sendo processada pela SEFAZ. Você pode usar a opção "Consultar/Imprimir" em alguns instantes para imprimi-la.');
           } else if (finalResult.status === 'autorizado') {
              alert('Nota fiscal autorizada, mas sem link de impressão retornado pela API. Consulte o painel da SEFAZ ou Focus.');
           } else if (finalResult.status === 'erro_autorizacao') {
              const erros = finalResult.erros ? finalResult.erros.map((e: any) => `- ${e.codigo || ''}: ${e.mensagem}`).join('\n') : finalResult.mensagem_sefaz;
              alert(`Erro na autorização da SEFAZ:\n${erros || 'Erro desconhecido'}`);
           } else {
              alert(`NFC-e enviada, status: ${finalResult.status || 'desconhecido'}`);
           }
        }
      } else {
        if (typeof newWindow !== 'undefined' && newWindow) newWindow.close();
        console.error("Erro Focus NFe:", result);
        let errorMessage = result.error || result.mensagem || JSON.stringify(result);
        if (result.erros && Array.isArray(result.erros)) {
            const detalhamento = result.erros.map((e: any) => `- ${e.codigo}: ${e.mensagem}`).join('\n');
            errorMessage = `${result.mensagem || 'Erros de validação:'}\n\n${detalhamento}`;
        }
        alert(`Erro ao emitir NFC-e:\n${errorMessage}`);
      }
    } catch (error) {
      if (typeof newWindow !== 'undefined' && newWindow) newWindow.close();
      console.error("Erro ao emitir NFC-e:", error);
      alert(`Erro de conexão ao emitir NFC-e: ${error instanceof Error ? error.message : JSON.stringify(error)}`);
    } finally {
      setIsEmittingNfce(null);
    }
  };

  const handleConsultNfce = async (group: GroupedOrder) => {
    if (!group.nfceReference || !settings.focusNfeToken) return;

    const newWindow = window.open('about:blank', '_blank');
    if (!newWindow) {
      alert("Seu navegador bloqueou o pop-up para o PDF. Emitindo mesmo assim...");
    }
    setIsEmittingNfce(group.id);
    try {
        const queryParams = new URLSearchParams({
            token: settings.focusNfeToken,
            environment: settings.focusNfeEnvironment || 'homologation',
            reference: group.nfceReference
        });
        const response = await fetch(`/api/focus-nfe/consult-nfce?${queryParams.toString()}`);
        const result = await response.json();

        if (response.ok) {
            let danfeUrl = result.caminho_danfe;
            if (!danfeUrl && result.caminho_xml_nota_fiscal) {
                 danfeUrl = result.caminho_xml_nota_fiscal.replace('.xml', '.html');
            }
        if (danfeUrl && newWindow) {
           const url = `https://${settings.focusNfeEnvironment === 'production' ? 'api' : 'homologacao'}.focusnfe.com.br${danfeUrl}`;
           try {
             newWindow.location.href = url;
             newWindow.focus();
           } catch(e) {
             window.open(url, '_blank')?.focus();
             newWindow.close();
           }
        } else if (danfeUrl) {
           const url = `https://${settings.focusNfeEnvironment === 'production' ? 'api' : 'homologacao'}.focusnfe.com.br${danfeUrl}`;
           window.open(url, '_blank')?.focus();
        } else if(newWindow) {
           newWindow.close();
        }
        if (!danfeUrl) {
            alert(`NFC-e Status: ${result.status}\nMensagem: ${result.mensagem_sefaz || 'Sem mensagem'}`);
        }
        } else {
            alert(`Erro ao consultar NFC-e: ${result.mensagem || JSON.stringify(result)}`);
        }
    } catch (err) {
      if (typeof newWindow !== 'undefined' && newWindow) newWindow.close();
      console.error("Erro Consultar NFC-e:", err);
    } finally {
        setIsEmittingNfce(null);
    }
  };

  const handleCancelNfce = async (group: GroupedOrder) => {
    if (!group.nfceReference || !settings.focusNfeToken) return;

    if (!window.confirm("Este pedido tem uma NFC-e emitida. Deseja cancelar a nota fiscal na SEFAZ também?")) {
        return;
    }

    const justificativa = prompt("Informe o motivo do cancelamento (mínimo 15 caracteres):", "Erro na digitacao dos itens do pedido");
    if (!justificativa || (justificativa && justificativa.length < 15)) {
        alert("A justificativa é obrigatória e deve ter pelo menos 15 caracteres.");
        return;
    }

    const newWindow = window.open('about:blank', '_blank');
    if (!newWindow) {
      alert("Seu navegador bloqueou o pop-up. O cancelamento prosseguirá.");
    }
    setIsEmittingNfce(group.id);
    try {
        const response = await fetch('/api/focus-nfe/cancel-nfce', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                token: settings.focusNfeToken,
                environment: settings.focusNfeEnvironment,
                reference: group.nfceReference,
                justificativa: justificativa
            })
        });
        const result = await response.json();

        if (response.ok) {
            alert("NFC-e cancelada com sucesso!");
            await Promise.all(
                Array.from(new Set(group.originalOrderIds)).map(orderId =>
                    updateOrder(orderId, {
                        nfce_status: 'CANCELLED'
                    })
                )
            );
        } else {
            alert(`Erro ao cancelar NFC-e: ${result.mensagem || JSON.stringify(result)}`);
        }
    } catch (err) {
      if (typeof newWindow !== 'undefined' && newWindow) newWindow.close();
      console.error("Erro Cancelar NFC-e:", err);
    } finally {
        setIsEmittingNfce(null);
    }
  };

  const handlePrint = (group: GroupedOrder) => {
    setPrintOrder(group);
    setTimeout(() => { 
      window.print(); 
      setPrintOrder(null); 
    }, 200);
  };

  const handleStatusUpdate = async (group: GroupedOrder, newStatus: OrderStatus) => {
    if (isProcessing) return;

    if (newStatus === 'CANCELADO' && group.nfceReference && group.nfceStatus === 'AUTHORIZED') {
        const proceed = await handleCancelNfce(group);
    }

    setIsProcessing(true);
    try {
        const uniqueIds = Array.from(new Set(group.originalOrderIds));
        await Promise.all(uniqueIds.map(id => updateStatus(id, newStatus)));
    } finally {
        setIsProcessing(false);
    }
  };

  const getPaymentIcon = (method?: string) => {
    if (method === 'PIX') return <CreditCard size={14} className="text-blue-500" />;
    if (method === 'CARTAO') return <Wallet size={14} className="text-purple-500" />;
    if (method === 'DINHEIRO') return <Banknote size={14} className="text-green-500" />;
    if (method === 'ONLINE') return <CreditCard size={14} className="text-indigo-500" />;
    return <DollarSign size={14} className="text-gray-400" />;
  };

  return (
    <div className="space-y-5 text-slate-900">
      <style>{`
        @media print {
          @page { size: portrait; margin: 0; }
          html, body { margin: 0; padding: 0; background: #fff !important; }
          body * { visibility: hidden; }
          #thermal-receipt, #thermal-receipt * { visibility: visible; }
          #thermal-receipt { 
            display: block !important;
            position: absolute;
            left: 0;
            top: 0;
            width: ${settings.thermalPrinterWidth || '80mm'}; 
            padding: 5mm;
            background: #fff; 
            font-family: 'Courier New', monospace; 
            font-size: 10pt; 
            color: #000;
          }
        }
      `}</style>

      {/* Header & Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 overflow-x-auto no-scrollbar max-w-full">
          {[
            'TODOS',
            ...(isTablesEnabled ? ['MESA'] : []),
            ...(isCommandsEnabled ? ['COMANDA'] : []),
            'BALCAO',
            'ENTREGA',
            'FINALIZADOS'
          ].map(f => {
            const label =
              f === 'TODOS' ? 'Todos' :
              f === 'MESA' ? 'Mesas' :
              f === 'COMANDA' ? 'Comandas' :
              f === 'BALCAO' ? 'Retirada' :
              f === 'ENTREGA' ? 'Entrega' : 'Finalizados';
            return (
              <button
                key={f}
                onClick={() => setFilterType(f as any)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg font-medium text-sm whitespace-nowrap transition-colors ${
                  filterType === f
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-80">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
            <Search size={17} />
          </div>
          <input
            type="text"
            placeholder={isTablesEnabled ? "Buscar pedido, cliente ou mesa..." : "Buscar pedido ou cliente..."}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition-colors"
          />
        </div>
      </div>

      {/* Empty State */}
      {currentGroups.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center">
          <p className="text-sm font-medium text-slate-700">Nenhum pedido encontrado</p>
          <p className="text-xs text-slate-500 mt-1">Tente alterar o filtro ou termo de busca.</p>
        </div>
      )}

      {/* Orders Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 pb-6">
        {currentGroups.map(group => {
          const typeLabel = group.type === 'BALCAO' ? 'Retirada' : group.type === 'ENTREGA' ? 'Entrega' : group.type === 'MESA' ? 'Mesa' : 'Comanda';
          const typeColor = group.type === 'ENTREGA' ? 'text-emerald-700' : group.type === 'MESA' ? 'text-blue-700' : 'text-amber-700';
          const displayCode = group.displayId || String(group.id).slice(-4);
          const timeStr = new Date(group.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const dateStr = new Date(group.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
          const shouldDispatch = group.type === 'ENTREGA' && group.status !== 'ENVIADO_PARA_ENTREGA' && group.deliveryDriverId !== 'OUTROS_MEIOS' && !['SAIU_PARA_ENTREGA', 'CHEGUEI_NA_ORIGEM'].includes(group.status);

          return (
            <div key={group.id} className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200 flex flex-col hover:border-slate-300 transition-colors">
              {/* Top Meta & Print */}
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs mb-1">
                    <span className={`font-semibold ${typeColor}`}>
                      {typeLabel}{group.tableNumber ? ` ${group.tableNumber}` : ''}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-slate-500 tabular-nums">{dateStr} {timeStr}</span>
                    {group.waitstaffName && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-slate-600 truncate max-w-[140px]">{group.waitstaffName}</span>
                      </>
                    )}
                    {group.deliveryDriverId === 'OUTROS_MEIOS' && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="text-indigo-700 font-medium">Fora do app</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 truncate">
                    {group.customerName ? group.customerName : `Pedido`}
                    <span className="ml-1.5 font-mono text-xs font-medium text-slate-500">#{displayCode}</span>
                  </h3>
                </div>
                <button
                  onClick={() => handlePrint(group)}
                  title="Imprimir pedido"
                  className="w-10 h-10 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors shrink-0"
                >
                  <Printer size={17} />
                </button>
              </div>

              {/* Customer Details */}
              {(group.customerPhone || group.deliveryAddress || group.customerCpf || group.scheduledTime) && (
                <div className="mb-3 p-3 bg-slate-50 rounded-lg border border-slate-100 space-y-2 text-xs">
                  {group.scheduledTime && (
                    <div className="flex items-center gap-2 text-indigo-700 font-medium">
                      <Clock size={14} className="shrink-0" />
                      <span>Agendado para {group.scheduledTime}</span>
                    </div>
                  )}
                  {(group.customerPhone || group.customerCpf) && (
                    <div className="flex items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        {group.customerPhone && (
                          <div className="flex items-center gap-1.5 text-slate-700 font-medium tabular-nums">
                            <Phone size={13} className="text-slate-400 shrink-0" />
                            <span>{group.customerPhone}</span>
                          </div>
                        )}
                        {group.customerCpf && (
                          <div className="flex items-center gap-1.5 text-slate-500 tabular-nums">
                            <User size={13} className="text-slate-400 shrink-0" />
                            <span>CPF {group.customerCpf}</span>
                          </div>
                        )}
                      </div>
                      {group.customerPhone && (
                        <a
                          href={`https://wa.me/55${group.customerPhone.replace(/\D/g, '')}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Chamar no WhatsApp"
                          className="w-8 h-8 flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shrink-0 transition-colors"
                        >
                          <MessageSquare size={14} />
                        </a>
                      )}
                    </div>
                  )}
                  {group.deliveryAddress && (
                    <div className="flex items-start gap-1.5 pt-1.5 border-t border-slate-200/70 text-slate-600">
                      <MapPin size={13} className="text-slate-400 shrink-0 mt-0.5" />
                      <span className="leading-snug">{group.deliveryAddress}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Items List */}
              <div className="flex-1 space-y-2 mb-4 border-t border-slate-100 pt-3 max-h-48 overflow-y-auto custom-scrollbar">
                {group.items.map((item, idx) => (
                  <div key={idx} className="flex flex-col text-sm">
                    <div className="flex justify-between items-baseline gap-2">
                      <span className="text-slate-800 leading-snug">
                        <span className="font-mono text-xs font-semibold text-slate-900 mr-1.5 tabular-nums">
                          {item.isByWeight ? `${item.quantity.toFixed(3)}kg` : `${item.quantity}x`}
                        </span>
                        {item.name}
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                        R$ {(item.price * item.quantity).toFixed(2)}
                      </span>
                    </div>
                    {item.isCombo && getComboItems(item.comboItems).length > 0 && (
                      <div className="mt-1 pl-3 flex flex-col gap-0.5 border-l border-slate-200">
                        {getComboItems(item.comboItems).map((comp, cIdx) => (
                          <p key={cIdx} className="text-xs text-slate-500">
                            {comp.quantity * item.quantity}x {comp.name}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {group.deliveryFee && group.deliveryFee > 0 ? (
                  <div className="flex justify-between items-baseline text-xs pt-2 border-t border-slate-100 text-slate-500">
                    <span>Taxa de entrega</span>
                    <span className="font-mono tabular-nums">R$ {group.deliveryFee.toFixed(2)}</span>
                  </div>
                ) : null}
              </div>

              {group.notes.length > 0 && (
                <div className="mb-3 px-3 py-2 bg-amber-50 rounded-lg border border-amber-200/70">
                  <p className="text-xs font-medium text-amber-800 mb-0.5">Observações</p>
                  {group.notes.map((n, i) => (
                    <p key={i} className="text-xs text-amber-900 leading-snug">{n}</p>
                  ))}
                </div>
              )}

              {/* Payment & Total */}
              <div className="border-t border-slate-100 pt-3 space-y-3">
                <div className="flex justify-between items-end gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                      {getPaymentIcon(group.paymentMethod)}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 truncate">
                        {group.paymentMethod === 'CARTAO' && group.installments
                          ? `Crédito ${group.installments}x`
                          : group.paymentMethod || 'A definir'}
                      </p>
                      {group.cardFee && group.cardFee > 0 ? (
                        <p className="text-xs text-slate-500 tabular-nums">
                          Taxa +R$ {group.cardFee.toFixed(2)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {group.discountAmount ? (
                      <p className="text-xs text-emerald-700 tabular-nums" title={group.couponApplied || 'Desconto'}>
                        {group.couponApplied?.includes('Desconto Manual') ? 'Desc. PDV' : 'Desc.'} -R$ {group.discountAmount.toFixed(2)}
                      </p>
                    ) : null}
                    {group.serviceFee ? (
                      <p className="text-xs text-slate-500 tabular-nums">Comissão R$ {group.serviceFee.toFixed(2)}</p>
                    ) : null}
                    <p className="text-lg font-bold text-slate-900 tabular-nums leading-tight">
                      R$ {group.total.toFixed(2)}
                    </p>
                  </div>
                </div>

                {group.changeFor ? (
                  <div className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-lg border border-slate-200 text-xs">
                    <span className="flex items-center gap-1.5 text-slate-600 font-medium">
                      <Banknote size={14} className="text-slate-500" />
                      <span>Troco para R$ {group.changeFor.toFixed(2)}</span>
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      R$ {(group.changeFor - group.total).toFixed(2)}
                    </span>
                  </div>
                ) : null}

                {/* Actions */}
                <div className="flex flex-wrap gap-2">
                  {['AGUARDANDO', 'PAGO', 'NOVO', 'AGUARDANDO_PAGAMENTO', 'PENDENTE'].includes(group.status || 'NOVO') && (
                    <button
                      disabled={isProcessing}
                      onClick={() => handleStatusUpdate(group, 'PREPARANDO')}
                      className={`flex-1 min-h-[42px] px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      Aceitar e preparar
                    </button>
                  )}
                  {group.status === 'PREPARANDO' && (
                    <button
                      disabled={isProcessing}
                      onClick={() => handleStatusUpdate(group, 'PRONTO')}
                      className={`flex-1 min-h-[42px] px-3 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-xs font-semibold transition-colors ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      Marcar pronto
                    </button>
                  )}
                  {group.status !== 'ENTREGUE' && (
                    <button
                      disabled={isProcessing}
                      onClick={() => handleStatusUpdate(group, shouldDispatch ? 'ENVIADO_PARA_ENTREGA' : 'ENTREGUE')}
                      className={`flex-1 min-h-[42px] px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      {shouldDispatch ? 'Enviar para entrega' : 'Finalizar'}
                    </button>
                  )}

                  {settings.focusNfeToken && (
                    <div className="flex-1 flex gap-2 min-w-full">
                      {(!group.nfceReference || group.nfceStatus === 'CANCELLED') ? (
                        <button
                          onClick={() => handleEmitNfce(group)}
                          disabled={!!isEmittingNfce}
                          className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-medium transition-colors"
                        >
                          {isEmittingNfce === group.id ? <Loader2 className="animate-spin" size={14} /> : <FileText size={14} />}
                          Emitir NFC-e
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => handleConsultNfce(group)}
                            disabled={!!isEmittingNfce}
                            className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 rounded-lg text-xs font-medium transition-colors"
                          >
                            {isEmittingNfce === group.id ? <Loader2 className="animate-spin" size={14} /> : <Search size={14} />}
                            Consultar NFC-e
                          </button>
                          {group.nfceStatus === 'AUTHORIZED' && (
                            <button
                              onClick={() => handleCancelNfce(group)}
                              disabled={!!isEmittingNfce}
                              className="flex-1 min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-red-200 hover:bg-red-50 text-red-700 rounded-lg text-xs font-medium transition-colors"
                            >
                              {isEmittingNfce === group.id ? <Loader2 className="animate-spin" size={14} /> : <Trash2 size={14} />}
                              Cancelar NFC-e
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {group.status !== 'ENTREGUE' && (
                    <button
                      disabled={isProcessing}
                      onClick={() => { if (window.confirm('Tem certeza que deseja cancelar este pedido? O estoque será restaurado.')) handleStatusUpdate(group, 'CANCELADO'); }}
                      className={`min-h-[40px] px-3 py-2 bg-white border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-600 hover:text-red-700 rounded-lg text-xs font-medium transition-colors ${isProcessing ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row gap-3 justify-between items-center bg-white px-4 py-3 rounded-xl border border-slate-200">
          <p className="text-xs text-slate-500 tabular-nums">
            Mostrando <span className="font-semibold text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span> a <span className="font-semibold text-slate-900">{Math.min(currentPage * itemsPerPage, displayGroups.length)}</span> de <span className="font-semibold text-slate-900">{displayGroups.length}</span> pedidos
          </p>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="w-9 h-9 flex items-center justify-center bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition-colors"
            >
              <ChevronLeft size={16} />
            </button>

            <div className="flex gap-1">
              {Array.from({ length: totalPages }).map((_, i) => {
                const page = i + 1;
                const distance = Math.abs(page - currentPage);

                if (totalPages > 7) {
                  if (page !== 1 && page !== totalPages && distance > 1) {
                    if (distance === 2) return <span key={page} className="px-1.5 text-slate-400 text-xs">...</span>;
                    return null;
                  }
                }

                return (
                  <button
                    key={page}
                    onClick={() => setCurrentPage(page)}
                    className={`w-9 h-9 rounded-lg font-medium text-xs flex items-center justify-center transition-colors tabular-nums ${
                      currentPage === page
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {page}
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="w-9 h-9 flex items-center justify-center bg-white border border-slate-200 text-slate-600 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition-colors"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      {printOrder && (
          <div id="thermal-receipt">
              <div style={{ textAlign: 'center', marginBottom: '4mm' }}>
                  <p style={{ fontSize: '14pt', fontWeight: 'bold', marginBottom: '1mm' }}>{settings.storeName.toUpperCase()}</p>
                  {settings.address && <p style={{ fontSize: '7pt', lineHeight: '1.2', margin: '1mm 0' }}>{settings.address}</p>}
                  {settings.whatsapp && <p style={{ fontSize: '7pt' }}>WhatsApp: {settings.whatsapp}</p>}
                  <div style={{ borderTop: '1px solid #000', margin: '3mm 0' }}></div>
                  <p style={{ fontSize: '7pt' }}>EMISSÃO: {new Date().toLocaleString('pt-BR')}</p>
              </div>
              
              <div style={{ paddingBottom: '2mm' }}>
                  <p style={{ fontWeight: 'bold', fontSize: '10pt', textAlign: 'center', marginBottom: '2mm' }}>
                    {printOrder.tableNumber ? `MESA: ${printOrder.tableNumber}` : `PEDIDO: #${printOrder.displayId || String(printOrder.id).slice(-4)}`}
                  </p>
                  <p style={{ fontSize: '9pt' }}>CLIENTE: {printOrder.customerName?.toUpperCase() || 'BALCÃO'}</p>
                  {printOrder.customerPhone && <p style={{ fontSize: '9pt' }}>TEL: {printOrder.customerPhone}</p>}
                  
                  {printOrder.deliveryAddress && (
                    <div style={{ marginTop: '2mm', padding: '2mm', background: '#f0f0f0', border: '1px solid #000' }}>
                        <p style={{ fontSize: '8pt', fontWeight: 'bold' }}>ENTREGA EM:</p>
                        <p style={{ fontSize: '8pt' }}>{printOrder.deliveryAddress.toUpperCase()}</p>
                        {printOrder.referencePoint && <p style={{ fontSize: '8pt' }}>REF: {printOrder.referencePoint}</p>}
                    </div>
                  )}
              </div>

              <div style={{ borderTop: '1px dashed #000', padding: '2mm 0' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {printOrder.items.map((it, i) => {
                        const isPrize = Boolean(it.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(it.name || ''));
                        const cleanName = isPrize ? String(it.name || '').replace(/\s*\((?:Pr[eê]mio|Brinde)\s+Roleta\)\s*/gi, '').trim() : it.name;
                        return (
                        <React.Fragment key={i}>
                            <tr>
                              <td style={{ fontSize: '9pt', padding: '1.5mm 0 0 0' }}>
                                {it.isByWeight ? `${it.quantity.toFixed(3)}kg` : `${it.quantity}x`} {cleanName.toUpperCase()}
                              </td>
                              <td style={{ textAlign: 'right', fontSize: '9pt', padding: '1.5mm 0 0 0' }}>
                                {isPrize && Number(it.price || 0) === 0 ? 'GRÁTIS' : (it.price * it.quantity).toFixed(2)}
                              </td>
                            </tr>
                            {isPrize && (
                              <tr>
                                <td colSpan={2} style={{ fontSize: '8pt', fontWeight: 'bold', paddingLeft: '2mm', paddingBottom: '1mm' }}>
                                  ★ BRINDE DA ROLETA (GRÁTIS)
                                </td>
                              </tr>
                            )}
                        </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
              </div>

              {printOrder.notes.length > 0 && (
                <div style={{ borderTop: '1px dashed #000', padding: '2mm 0' }}>
                   <p style={{ fontSize: '8pt', fontWeight: 'bold' }}>OBSERVAÇÕES:</p>
                   {printOrder.notes.map((n, i) => <p key={i} style={{ fontSize: '8pt', fontStyle: 'italic' }}>- {n}</p>)}
                </div>
              )}

              <div style={{ borderTop: '1px solid #000', padding: '3mm 0', textAlign: 'right' }}>
                  <p style={{ fontSize: '9pt' }}>SUBTOTAL: R$ {(printOrder.total + (printOrder.discountAmount || 0) - (printOrder.deliveryFee || 0) - (printOrder.serviceFee || 0) - (printOrder.cardFee || 0)).toFixed(2)}</p>
                  {printOrder.discountAmount ? (
                    <p style={{ fontSize: '9pt', color: '#000' }}>DESCONTO ({printOrder.couponApplied || 'CUPOM'}): -R$ {printOrder.discountAmount.toFixed(2)}</p>
                  ) : printOrder.couponApplied ? (
                    <p style={{ fontSize: '8pt', color: '#000' }}>{printOrder.couponApplied}</p>
                  ) : null}
                  {(() => {
                    const prizeItems = printOrder.items.filter(it => Boolean(it.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(it.name || '')));
                    if (prizeItems.length === 0) return null;
                    return (
                      <p style={{ fontSize: '8pt', fontWeight: 'bold', color: '#000', marginTop: '1mm' }}>
                        ★ BRINDE ROLETA: {prizeItems.map(pi => `${pi.quantity}x ${String(pi.name || '').replace(/\s*\((?:Pr[eê]mio|Brinde)\s+Roleta\)\s*/gi, '').trim()}`).join(', ')}
                      </p>
                    );
                  })()}
                  {printOrder.serviceFee ? (
                    <p style={{ fontSize: '9pt', color: '#000' }}>COMISSÃO: R$ {printOrder.serviceFee.toFixed(2)}</p>
                  ) : null}
                  {printOrder.deliveryFee ? (
                    <p style={{ fontSize: '9pt', color: '#000' }}>TAXA DE ENTREGA: R$ {printOrder.deliveryFee.toFixed(2)}</p>
                  ) : null}
                  {printOrder.cardFee ? (
                    <p style={{ fontSize: '9pt', color: '#000' }}>TAXA CARTÃO {printOrder.installments ? `(${printOrder.installments}x)` : ''}: +R$ {printOrder.cardFee.toFixed(2)}</p>
                  ) : null}
                  <p style={{ fontSize: '12pt', fontWeight: 'bold', marginTop: '1mm' }}>TOTAL: R$ {printOrder.total.toFixed(2)}</p>
                  <p style={{ fontSize: '8pt', marginTop: '1mm' }}>PAGAMENTO: {printOrder.paymentMethod || 'A DEFINIR'}</p>
                  
                  {printOrder.changeFor ? (
                    <div style={{ marginTop: '2mm' }}>
                        <p style={{ fontSize: '9pt' }}>PAGO EM DINHEIRO: R$ {printOrder.changeFor.toFixed(2)}</p>
                        <p style={{ fontSize: '10pt', fontWeight: 'bold' }}>TROCO: R$ {(printOrder.changeFor - printOrder.total).toFixed(2)}</p>
                    </div>
                  ) : null}
              </div>
              
              <div style={{ borderTop: '1px dashed #000', marginTop: '4mm', paddingTop: '4mm', textAlign: 'center' }}>
                  <p style={{ fontSize: '8pt' }}>AGRADECEMOS A PREFERÊNCIA!</p>
                  <p style={{ fontSize: '6pt' }}>SISTEMA DevARO</p>
              </div>
          </div>
      )}
    </div>
  );
};

export default OrdersList;
