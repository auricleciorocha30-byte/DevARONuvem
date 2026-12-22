
import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { 
  Hash, 
  UserRound, 
  Clock, 
  X, 
  PlusCircle, 
  CheckCircle,
  LogOut,
  Printer,
  CheckCircle2,
  XCircle,
  ShoppingBag,
  Truck,
  Loader2,
  RefreshCw,
  Lock,
  Tag,
  MoreVertical,
  MessageCircle,
  WifiOff,
  QrCode,
  AlertTriangle,
  MapPin,
  Check,
  Edit2,
  Trash2,
  Plus,
  Minus,
  Search,
  Save
} from 'lucide-react';
import { Order, OrderStatus, Waitstaff, StoreSettings, Product, OrderItem, CartComplementItem, ComplementCategory } from '../types';
import { getCardFeeRate } from '../lib/formatters';
import { calculateDistanceDeliveryFee, lookupCep } from '../lib/deliveryFee';
import InstallPrompt from '../components/InstallPrompt';
import ManagerPasswordModal from '../components/ManagerPasswordModal';
import { ComplementsModal } from '../components/ComplementsModal';

interface Props {
  adminUser: Waitstaff | null;
  onSelectTable: (table: string | null) => void;
  orders: Order[];
  products: Product[];
  settings: StoreSettings;
  updateStatus: (id: string, status: OrderStatus, paymentMethod?: string, paymentDetails?: string) => Promise<void>;
  updateOrder: (id: string, updates: Partial<Order>) => Promise<void>;
  deleteOrder: (id: string) => Promise<void>;
  onLogout: () => void;
  isOffline?: boolean;
}

const AttendantPanel: React.FC<Props> = ({ adminUser, onSelectTable, orders, products, settings, updateStatus, updateOrder, deleteOrder, onLogout, isOffline }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [managerModal, setManagerModal] = useState<{
    isOpen: boolean;
    title: string;
    actionDescription?: string;
    onSuccess: () => void;
  }>({
    isOpen: false,
    title: '',
    onSuccess: () => {}
  });
  const isTablesEnabled = settings.isTableOrderActive !== false;
  const isCommandsEnabled = settings.isCommandOrderActive !== false;
  const isSaloonModuleEnabled = isTablesEnabled || isCommandsEnabled;

  const [selectedTableModal, setSelectedTableModal] = useState<{id: string, type: 'MESA' | 'COMANDA'} | null>(null);
  const [activeTab, setActiveTab] = useState<'MAPA' | 'PEDIDOS'>(() =>
    (settings.isTableOrderActive === false && settings.isCommandOrderActive === false) ? 'PEDIDOS' : 'MAPA'
  );
  const [printOrder, setPrintOrder] = useState<any | null>(null);
  const [isUpdating, setIsUpdating] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [generatedPix, setGeneratedPix] = useState<{ qr_code: string; qr_code_base64: string; id: string, amount: number, tableNum: string } | null>(null);
  const [isGeneratingPix, setIsGeneratingPix] = useState(false);
  const [isPixCopied, setIsPixCopied] = useState(false);
  const [isPixApproved, setIsPixApproved] = useState(false);
  const [paymentModalData, setPaymentModalData] = useState<{
    orderIds: string[];
    totalAmount: number;
    tableNum?: string;
    onSuccess: (method: string, details: string) => Promise<void>;
  } | null>(null);
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [splitPayments, setSplitPayments] = useState<{ method: string; amount: string }[]>([]);
  const [pendingPaymentConfirm, setPendingPaymentConfirm] = useState<{ methodId: string; detailsStr: string; label: string } | null>(null);
  const [attendantInstallments, setAttendantInstallments] = useState(1);
  const [attendantApplyFee, setAttendantApplyFee] = useState(true);

  const [showDeliveryCalcModal, setShowDeliveryCalcModal] = useState(false);
  const [calcCep, setCalcCep] = useState('');
  const [calcStreet, setCalcStreet] = useState('');
  const [calcNumber, setCalcNumber] = useState('');
  const [calcNeighborhood, setCalcNeighborhood] = useState('');
  const [calcCity, setCalcCity] = useState('');
  const [calcHasReturn, setCalcHasReturn] = useState(false);
  const [isCalcCepLoading, setIsCalcCepLoading] = useState(false);
  const [isCalcFeeLoading, setIsCalcFeeLoading] = useState(false);
  const [calcFeeResult, setCalcFeeResult] = useState<{ fee: number; distanceKm?: number; isFreeByTolerance?: boolean } | null>(null);
  const [calcFeeError, setCalcFeeError] = useState<string | null>(null);

  // Edição e Exclusão de Pedidos
  const [editTargetSelectionModal, setEditTargetSelectionModal] = useState<{
    title: string;
    orders: Order[];
    mode: 'EDIT' | 'DELETE';
    managerAuthorized?: boolean;
  } | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editingManagerAuthorized, setEditingManagerAuthorized] = useState(false);
  const [editItems, setEditItems] = useState<OrderItem[]>([]);
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editCustomerPhone, setEditCustomerPhone] = useState('');
  const [editTableNumber, setEditTableNumber] = useState('');
  const [editDeliveryAddress, setEditDeliveryAddress] = useState('');
  const [editReferencePoint, setEditReferencePoint] = useState('');
  const [editDeliveryFee, setEditDeliveryFee] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [showEditProductPicker, setShowEditProductPicker] = useState(false);
  const [editProductSearch, setEditProductSearch] = useState('');
  const [isSavingOrderEdit, setIsSavingOrderEdit] = useState(false);
  const [editComplementsProduct, setEditComplementsProduct] = useState<{
    product: Product;
    quantity: number;
    selectedComplements: CartComplementItem[];
  } | null>(null);

  useEffect(() => {
    if (!paymentModalData) {
      setIsSplitMode(false);
      setSplitPayments([]);
      setPendingPaymentConfirm(null);
      setAttendantInstallments(1);
      setAttendantApplyFee(true);
    }
  }, [paymentModalData]);

  useEffect(() => {
    if (!isSaloonModuleEnabled && activeTab === 'MAPA') {
      setActiveTab('PEDIDOS');
    }
  }, [isSaloonModuleEnabled, activeTab]);
  
  const tables = Array.from({ length: settings.tableCount || 30 }, (_, i) => (i + 1).toString());

  const handleCalcCepChange = async (value: string) => {
    setCalcCep(value);
    setCalcFeeResult(null);
    setCalcFeeError(null);
    const cleanCep = value.replace(/\D/g, '');
    if (cleanCep.length === 8) {
      setIsCalcCepLoading(true);
      try {
        const res = await lookupCep(cleanCep);
        if (res) {
          setCalcStreet(res.street || '');
          setCalcNeighborhood(res.neighborhood || '');
          setCalcCity(res.city || '');
        }
      } finally {
        setIsCalcCepLoading(false);
      }
    }
  };

  const handleCalculateAttendantFee = async () => {
    const destParts = [calcStreet, calcNumber, calcNeighborhood, calcCity].filter(Boolean).join(', ');
    if (!destParts.trim()) {
      setCalcFeeError('Informe CEP ou rua e número para calcular.');
      return;
    }
    setIsCalcFeeLoading(true);
    setCalcFeeError(null);
    setCalcFeeResult(null);
    try {
      const result = await calculateDistanceDeliveryFee({
        settings,
        destinationAddress: destParts,
        structuredDestination: {
          street: calcStreet,
          number: calcNumber,
          neighborhood: calcNeighborhood,
          city: calcCity,
        },
        hasReturn: calcHasReturn,
      });
      if (!result.success) {
        setCalcFeeError(result.error || 'Não foi possível calcular a taxa.');
      } else {
        setCalcFeeResult({
          fee: result.fee,
          distanceKm: result.distanceKm,
          isFreeByTolerance: result.isFreeByTolerance,
        });
      }
    } catch {
      setCalcFeeError('Erro ao calcular taxa de entrega.');
    } finally {
      setIsCalcFeeLoading(false);
    }
  };

  const handleLaunchDeliveryWithCalculatedFee = () => {
    try {
      sessionStorage.setItem(
        'attendant_prefill_delivery',
        JSON.stringify({
          cep: calcCep,
          street: calcStreet,
          number: calcNumber,
          neighborhood: calcNeighborhood,
          city: calcCity,
          fee: calcFeeResult ? calcFeeResult.fee : null,
          distanceKm: calcFeeResult?.distanceKm ?? null,
          hasReturn: calcHasReturn,
        })
      );
    } catch {}
    setShowDeliveryCalcModal(false);
    handleQuickOrder('ENTREGA');
  };

  // Se não houver usuário logado, redireciona para o login da loja atual
  if (!adminUser) {
    const storeSlug = searchParams.get('loja');
    return <Navigate to={`/login${storeSlug ? `?loja=${storeSlug}` : ''}`} />;
  }

  const isGerente = useMemo(() => adminUser?.role === 'GERENTE', [adminUser]);
  const checkCanFinish = (orderType: string) => {
    if (isGerente) return true;
    if (orderType === 'BALCAO') return true;
    if (orderType === 'ENTREGA' && !settings.requirePosFinalization) return true;
    if (settings.requirePosFinalization) return false;
    return settings.canWaitstaffFinishOrder === true;
  };
  const canCancel = useMemo(() => isGerente || settings.canWaitstaffCancelItems, [isGerente, settings.canWaitstaffCancelItems]);
  const canEditOrders = useMemo(() => isGerente || !!settings.canWaitstaffEditOrders, [isGerente, settings.canWaitstaffEditOrders]);

  const openEditOrderModal = (targetOrder: Order, managerAuthorized = false) => {
    setEditingOrder(targetOrder);
    setEditingManagerAuthorized(managerAuthorized);
    setEditItems(
      (targetOrder.items || []).map(item => ({
        ...item,
        complements: item.complements ? item.complements.map(c => ({ ...c })) : undefined
      }))
    );
    setEditCustomerName(targetOrder.customerName || '');
    setEditCustomerPhone(targetOrder.customerPhone || '');
    setEditTableNumber(targetOrder.tableNumber || '');
    setEditDeliveryAddress(targetOrder.deliveryAddress || '');
    setEditReferencePoint(targetOrder.referencePoint || '');
    setEditDeliveryFee(String(targetOrder.deliveryFee ?? 0));
    setEditNotes(targetOrder.notes || '');
    setShowEditProductPicker(false);
    setEditProductSearch('');
    setSelectedTableModal(null);
    setEditTargetSelectionModal(null);
  };

  const handleRequestEditOrder = (orderIds: string[]) => {
    const targetOrders = activeOrders.filter(o => orderIds.includes(o.id));
    if (targetOrders.length === 0) return;

    const proceedOpen = (managerAuthorized = false) => {
      if (targetOrders.length === 1) {
        openEditOrderModal(targetOrders[0], managerAuthorized);
      } else {
        setEditTargetSelectionModal({
          title: `Selecionar Pedido para Alterar (${targetOrders[0].type === 'MESA' ? 'Mesa' : 'Comanda'} ${targetOrders[0].tableNumber || ''})`,
          orders: targetOrders,
          mode: 'EDIT',
          managerAuthorized
        });
      }
    };

    if (canEditOrders) {
      proceedOpen(false);
    } else {
      setManagerModal({
        isOpen: true,
        title: 'Alterar Pedido Lançado',
        actionDescription: 'Esta conta de atendente não possui permissão para alterar pedidos já lançados diretamente.',
        onSuccess: () => proceedOpen(true)
      });
    }
  };

  const handleRequestDeleteOrder = (orderIds: string[], label?: string) => {
    const targetOrders = activeOrders.filter(o => orderIds.includes(o.id));
    if (targetOrders.length === 0) return;

    const executeDeleteOrders = async (ordersToDelete: Order[]) => {
      const desc = label || (ordersToDelete.length === 1
        ? `o pedido #${ordersToDelete[0].displayId || String(ordersToDelete[0].id).slice(-4)}`
        : `todos os ${ordersToDelete.length} pedidos selecionados`);
      if (!window.confirm(`Deseja realmente EXCLUIR permanentemente ${desc}? Os itens retornarão ao estoque.`)) {
        return;
      }

      setIsUpdating(ordersToDelete[0].id);
      try {
        await Promise.all(ordersToDelete.map(o => deleteOrder(o.id)));
        setSelectedTableModal(null);
        setEditTargetSelectionModal(null);
        setOpenMenuId(null);
      } catch (err: any) {
        alert('Erro ao excluir pedido: ' + (err?.message || 'Erro desconhecido'));
      } finally {
        setIsUpdating(null);
      }
    };

    if (canCancel) {
      executeDeleteOrders(targetOrders);
    } else {
      setManagerModal({
        isOpen: true,
        title: 'Excluir Pedido Lançado',
        actionDescription: 'Esta conta de atendente não possui permissão para excluir pedidos ou remover itens.',
        onSuccess: () => executeDeleteOrders(targetOrders)
      });
    }
  };

  const hasEditItemRemovalOrReduction = useMemo(() => {
    if (!editingOrder) return false;
    const oldCounts = new Map<string, number>();
    const newCounts = new Map<string, number>();
    (editingOrder.items || []).forEach(it => {
      const key = `${it.productId}::${JSON.stringify(it.complements || [])}`;
      oldCounts.set(key, (oldCounts.get(key) || 0) + Number(it.quantity || 0));
    });
    editItems.forEach(it => {
      const key = `${it.productId}::${JSON.stringify(it.complements || [])}`;
      newCounts.set(key, (newCounts.get(key) || 0) + Number(it.quantity || 0));
    });
    for (const [k, oldQty] of oldCounts.entries()) {
      if ((newCounts.get(k) || 0) < oldQty - 0.0001) return true;
    }
    return false;
  }, [editingOrder, editItems]);

  const handleAddProductToEdit = (product: Product) => {
    if (product.complements && product.complements.length > 0) {
      setEditComplementsProduct({
        product,
        quantity: 1,
        selectedComplements: []
      });
      return;
    }

    setEditItems(prev => {
      const existingIdx = prev.findIndex(
        it => it.productId === product.id && (!it.complements || it.complements.length === 0) && !it.observation
      );
      if (existingIdx > -1) {
        return prev.map((it, idx) =>
          idx === existingIdx ? { ...it, quantity: +(Number(it.quantity) + 1).toFixed(3) } : it
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          price: Number(product.price || 0),
          quantity: 1,
          isByWeight: product.isByWeight,
          isCombo: product.isCombo,
          comboItems: product.comboItems
        }
      ];
    });
    setShowEditProductPicker(false);
    setEditProductSearch('');
  };

  const handleToggleEditComplement = (
    category: ComplementCategory,
    item: any,
    newQty: number,
    maxCategoryQty: number
  ) => {
    setEditComplementsProduct(prev => {
      if (!prev) return prev;
      let next = [...prev.selectedComplements];
      if (maxCategoryQty === 1) {
        next = next.filter(sc => sc.categoryId !== category.id);
        if (newQty > 0) {
          next.push({
            categoryId: category.id,
            categoryName: category.name,
            itemId: item.id,
            name: item.name,
            description: item.description,
            price: Number(item.price || 0),
            quantity: 1
          });
        }
      } else {
        const currentCategorySum = next
          .filter(sc => sc.categoryId === category.id && sc.itemId !== item.id)
          .reduce((sum, sc) => sum + sc.quantity, 0);
        const clampedQty = Math.max(0, Math.min(newQty, maxCategoryQty - currentCategorySum));
        next = next.filter(sc => !(sc.categoryId === category.id && sc.itemId === item.id));
        if (clampedQty > 0) {
          next.push({
            categoryId: category.id,
            categoryName: category.name,
            itemId: item.id,
            name: item.name,
            description: item.description,
            price: Number(item.price || 0),
            quantity: clampedQty
          });
        }
      }
      return { ...prev, selectedComplements: next };
    });
  };

  const handleConfirmEditComplements = () => {
    if (!editComplementsProduct) return;
    const { product, quantity, selectedComplements } = editComplementsProduct;
    const complementsExtra = selectedComplements.reduce((sum, c) => sum + Number(c.price || 0) * Number(c.quantity || 0), 0);
    const unitPrice = +(Number(product.price || 0) + complementsExtra).toFixed(2);

    setEditItems(prev => [
      ...prev,
      {
        productId: product.id,
        name: product.name,
        price: unitPrice,
        quantity,
        isByWeight: product.isByWeight,
        isCombo: product.isCombo,
        comboItems: product.comboItems,
        complements: selectedComplements
      }
    ]);
    setEditComplementsProduct(null);
    setShowEditProductPicker(false);
    setEditProductSearch('');
  };

  const executeSaveOrderEdit = async () => {
    if (!editingOrder) return;
    if (editItems.length === 0) {
      const targetId = editingOrder.id;
      const targetDisplay = editingOrder.displayId || String(targetId).slice(-4);
      setEditingOrder(null);
      handleRequestDeleteOrder([targetId], `o pedido #${targetDisplay} (ficou sem itens)`);
      return;
    }

    if ((editingOrder.type === 'MESA' || editingOrder.type === 'COMANDA') && !editTableNumber.trim()) {
      alert(`Informe o número da ${editingOrder.type === 'MESA' ? 'Mesa' : 'Comanda'}.`);
      return;
    }

    setIsSavingOrderEdit(true);
    try {
      const origSubtotal = (editingOrder.items || []).reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0);
      const newSubtotal = editItems.reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0);
      const origServiceFee = Number(editingOrder.serviceFee || 0);
      const newServiceFee =
        origSubtotal > 0 && origServiceFee > 0
          ? +((origServiceFee * (newSubtotal / origSubtotal))).toFixed(2)
          : origServiceFee;
      const effectiveDiscount = Math.min(newSubtotal, Math.max(0, Number(editingOrder.discountAmount || 0)));
      const newDeliveryFee =
        editingOrder.type === 'ENTREGA'
          ? Math.max(0, parseFloat(editDeliveryFee.replace(',', '.')) || 0)
          : Number(editingOrder.deliveryFee || 0);
      const cardFee = Number(editingOrder.cardFee || 0);
      const newTotal = +(Math.max(0, newSubtotal - effectiveDiscount) + newServiceFee + newDeliveryFee + cardFee).toFixed(2);

      const updates: Partial<Order> = {
        items: editItems,
        total: newTotal,
        serviceFee: newServiceFee,
        discountAmount: effectiveDiscount > 0 ? effectiveDiscount : undefined,
        customerName: editCustomerName.trim() || undefined,
        customerPhone: editCustomerPhone.trim() || undefined,
        notes: editNotes.trim() || undefined,
      };

      if (editingOrder.type === 'MESA' || editingOrder.type === 'COMANDA') {
        updates.tableNumber = editTableNumber.trim();
      }
      if (editingOrder.type === 'ENTREGA') {
        updates.deliveryAddress = editDeliveryAddress.trim() || undefined;
        updates.referencePoint = editReferencePoint.trim() || undefined;
        updates.deliveryFee = newDeliveryFee;
      }

      await updateOrder(editingOrder.id, updates);
      setEditingOrder(null);
      setEditingManagerAuthorized(false);
    } catch (err: any) {
      alert('Erro ao salvar alterações do pedido: ' + (err?.message || 'Erro desconhecido'));
    } finally {
      setIsSavingOrderEdit(false);
    }
  };

  const handleSaveOrderEditClick = () => {
    if (!editingOrder) return;
    if (hasEditItemRemovalOrReduction && !isGerente && !editingManagerAuthorized && !settings.canWaitstaffCancelItems) {
      setManagerModal({
        isOpen: true,
        title: 'Autorizar Remoção/Alteração de Itens',
        actionDescription: 'Esta conta de atendente não possui permissão para remover ou reduzir itens de pedidos lançados.',
        onSuccess: () => {
          setEditingManagerAuthorized(true);
          executeSaveOrderEdit();
        }
      });
      return;
    }
    executeSaveOrderEdit();
  };

  const activeOrders = useMemo(() => orders.filter(o => o.status !== 'ENTREGUE' && o.status !== 'CANCELADO'), [orders]);

  const newBalcaoEntregaOrders = useMemo(() => {
    return activeOrders.filter(o => (o.type === 'BALCAO' || o.type === 'ENTREGA') && (o.status === 'AGUARDANDO' || o.status === 'AGUARDANDO_PAGAMENTO' || o.status === 'PENDENTE' || o.status === 'PAGO'));
  }, [activeOrders]);

  const occupiedTables = useMemo(() => {
    const map = new Map<string, { status: string, count: number, total: number }>();
    activeOrders.forEach(o => {
      if (o.tableNumber && o.type === 'MESA') {
        const current = map.get(o.tableNumber);
        let newStatus = current?.status || o.status;
        // Priority: PREPARANDO > AGUARDANDO > PRONTO
        if (o.status === 'PREPARANDO') newStatus = 'PREPARANDO';
        else if (o.status === 'AGUARDANDO' && newStatus !== 'PREPARANDO') newStatus = 'AGUARDANDO';
        else if (o.status === 'PRONTO' && newStatus !== 'PREPARANDO' && newStatus !== 'AGUARDANDO') newStatus = 'PRONTO';

        map.set(o.tableNumber, { 
            status: newStatus, 
            count: (current?.count || 0) + 1,
            total: (current?.total || 0) + Number(o.total)
        });
      }
    });
    return map;
  }, [activeOrders]);

  const activeCommands = useMemo(() => {
    const map = new Map<string, { status: string, count: number, total: number }>();
    activeOrders.forEach(o => {
      if (o.tableNumber && o.type === 'COMANDA') {
        const current = map.get(o.tableNumber);
        let newStatus = current?.status || o.status;
        // Priority: PREPARANDO > AGUARDANDO > PRONTO
        if (o.status === 'PREPARANDO') newStatus = 'PREPARANDO';
        else if (o.status === 'AGUARDANDO' && newStatus !== 'PREPARANDO') newStatus = 'AGUARDANDO';
        else if (o.status === 'PRONTO' && newStatus !== 'PREPARANDO' && newStatus !== 'AGUARDANDO') newStatus = 'PRONTO';

        map.set(o.tableNumber, { 
            status: newStatus, 
            count: (current?.count || 0) + 1,
            total: (current?.total || 0) + Number(o.total)
        });
      }
    });
    return map;
  }, [activeOrders]);

  const displayOrders = useMemo(() => {
    const result: (Order & { originalIds: string[] })[] = [];
    const groups = new Map<string, Order & { originalIds: string[] }>();

    activeOrders.forEach(order => {
        if (order.tableNumber) {
            const key = `${order.type}-${order.tableNumber}`;
            if (groups.has(key)) {
                const existing = groups.get(key)!;
                existing.originalIds.push(order.id);
                existing.total += order.total;
                existing.serviceFee = (existing.serviceFee || 0) + (order.serviceFee || 0);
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
            } else {
                groups.set(key, { ...order, items: order.items.map(i => ({...i})), originalIds: [order.id] });
            }
        } else {
            result.push({ ...order, originalIds: [order.id] });
        }
    });

    return [...result, ...Array.from(groups.values())].sort((a, b) => b.createdAt - a.createdAt);
  }, [activeOrders]);

  const handleResourceClick = (id: string, type: 'MESA' | 'COMANDA') => {
    const isOccupied = type === 'MESA' ? occupiedTables.has(id) : activeCommands.has(id);
    
    if (isOccupied) {
      setSelectedTableModal({ id, type });
    } else {
      onSelectTable(id);
      const storeSlug = searchParams.get('loja');
      // Se for comanda, passa o tipo na URL para o DigitalMenu saber
      const typeParam = type === 'COMANDA' ? '&tipo=COMANDA' : '';
      navigate(`/cardapio?loja=${storeSlug || ''}${typeParam}`);
    }
  };

  const handleQuickOrder = (type: string) => { 
    onSelectTable(null); 
    const storeSlug = searchParams.get('loja');
    navigate(`/cardapio?tipo=${type}${storeSlug ? `&loja=${storeSlug}` : ''}`); 
  };

  const handlePrintConferencia = (tableNum: string, type?: 'MESA' | 'COMANDA') => {
    const tableOrders = activeOrders.filter(o => o.tableNumber === tableNum && (!type || o.type === type));
    const combinedItems: any[] = [];
    
    tableOrders.forEach(order => {
      order.items.forEach(item => {
        const isItemPrize = Boolean(item.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(item.name || ''));
        const existing = combinedItems.find(i => {
          const isExistingPrize = Boolean(i.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(i.name || ''));
          return i.productId === item.productId && isExistingPrize === isItemPrize;
        });
        if (existing) {
          existing.quantity += item.quantity;
        } else {
          combinedItems.push({ ...item });
        }
      });
    });

    const subtotal = combinedItems.reduce((acc, i) => acc + (i.price * i.quantity), 0);
    const totalDiscount = tableOrders.reduce((acc, o) => acc + (o.discountAmount || 0), 0);
    const totalServiceFee = tableOrders.reduce((acc, o) => acc + (o.serviceFee || 0), 0);
    const finalTotal = subtotal - totalDiscount + totalServiceFee;
    
    setPrintOrder({
      id: `CONF-${tableNum}`,
      tableNumber: tableNum,
      items: combinedItems,
      total: finalTotal,
      subtotal: subtotal,
      discountAmount: totalDiscount,
      serviceFee: totalServiceFee,
      createdAt: Date.now(),
      isConferencia: true
    });
    
    setTimeout(() => { 
      window.print(); 
      setPrintOrder(null); 
    }, 300);
  };

  const updateTableOrders = async (tableNum: string, status: OrderStatus, type?: 'MESA' | 'COMANDA') => {
    const tableOrders = activeOrders.filter(o => o.tableNumber === tableNum && (!type || o.type === type));

    if (status === 'ENTREGUE') {
        const totalAmount = tableOrders.reduce((acc, o) => acc + (o.total || 0), 0);
        const orderIds = tableOrders.map(o => o.id);

        if (isPixApproved) {
            // Fulfill automatically as PIX
            const paymentDetailsStr = JSON.stringify([{ method: 'PIX', amount: totalAmount }]);
            setIsUpdating(`table-${tableNum}`);
            try {
                await Promise.all(orderIds.map(oId => updateStatus(oId, 'ENTREGUE', 'PIX', paymentDetailsStr)));
                setSelectedTableModal(null);
            } finally {
                setIsUpdating(null);
            }
            return;
        }

        // Otherwise, show payment method selection modal
        setPaymentModalData({
            orderIds,
            totalAmount,
            tableNum: (type || 'MESA') + ' ' + tableNum,
            onSuccess: async (method: string, details: string) => {
                setIsUpdating(`table-${tableNum}`);
                try {
                    await Promise.all(orderIds.map(oId => updateStatus(oId, 'ENTREGUE', method, details)));
                    setSelectedTableModal(null);
                } finally {
                    setIsUpdating(null);
                    setPaymentModalData(null);
                }
            }
        });
        return;
    }

    setIsUpdating(`table-${tableNum}`);
    try {
        await Promise.all(tableOrders.map(o => updateStatus(o.id, status)));
        setSelectedTableModal(null);
    } finally {
        setIsUpdating(null);
    }
  };

  const generatePixForTable = async (tableNum: string, type: 'MESA' | 'COMANDA') => {
    const totalAmount = ((type === 'MESA' ? occupiedTables.get(tableNum) : activeCommands.get(tableNum))?.total ?? 0);
    if (totalAmount <= 0) return;
    
    setIsGeneratingPix(true);
    setIsPixApproved(false);
    try {
      const orderData = {
        id: `MESA_${tableNum}_PIX_${Date.now()}`,
        displayId: `M${tableNum}`,
        total: totalAmount,
        type: type,
        customerName: `MESA ${tableNum}`,
        items: []
      };
      
      const response = await fetch('/api/mercado-pago/create-pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accessToken: settings.onlinePaymentAccessToken,
          orderData: orderData,
          storeSlug: searchParams.get('loja') || '',
        })
      });
      const data = await response.json();
      if (data.qr_code) {
        setGeneratedPix({ qr_code: data.qr_code, qr_code_base64: data.qr_code_base64, id: data.id, amount: totalAmount, tableNum });
      } else {
        alert('Erro ao gerar PIX.');
      }
    } catch(err) {
      console.error(err);
      alert('Erro ao gerar PIX.');
    } finally {
      setIsGeneratingPix(false);
    }
  };

  useEffect(() => {
    let intervalId: number;
    
    if (generatedPix && !isPixApproved && settings.onlinePaymentAccessToken) {
      intervalId = window.setInterval(async () => {
        try {
          const response = await fetch(`/api/mercado-pago/payment-status/${generatedPix.id}?accessToken=${settings.onlinePaymentAccessToken}`);
          const data = await response.json();
          if (data.status === 'approved') {
            setIsPixApproved(true);
            alert("Pagamento PIX Confirmado com Sucesso!");
            // Se confirmado, vamos finalizar os pedidos automaticamente
            if (activeOrders.length > 0) {
               updateTableOrders(generatedPix.tableNum, 'ENTREGUE');
            }
          }
        } catch (error) {
          console.error("Error polling PIX status:", error);
        }
      }, 5000);
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [generatedPix, isPixApproved, settings.onlinePaymentAccessToken, activeOrders]);

  const handleGroupStatusUpdate = async (ids: string[], status: OrderStatus) => {
    if (status === 'ENTREGUE') {
         const ordersToUpdate = ids;

         if (ordersToUpdate.length > 0) {
              const targetOrders = activeOrders.filter(o => ordersToUpdate.includes(o.id));
              const totalAmount = targetOrders.reduce((acc, o) => acc + (o.total || 0), 0);
              
              setPaymentModalData({
                  orderIds: ordersToUpdate,
                  totalAmount,
                  tableNum: targetOrders[0]?.tableNumber || undefined,
                  onSuccess: async (method: string, details: string) => {
                      setIsUpdating(ids[0]);
                      try {
                          await Promise.all(ordersToUpdate.map(id => updateStatus(id, 'ENTREGUE', method, details)));
                      } finally {
                          setIsUpdating(null);
                          setPaymentModalData(null);
                      }
                  }
              });
         }
         return;
    }

    setIsUpdating(ids[0]);
    try {
        await Promise.all(ids.map(id => updateStatus(id, status)));
    } finally {
        setIsUpdating(null);
    }
  };

  return (
    <div className="min-h-screen bg-primary p-4 md:p-8 relative overflow-x-hidden">
      {isOffline && (
          <div className="fixed top-0 left-0 right-0 z-[100] bg-orange-600 text-white py-2 px-4 flex items-center justify-center gap-2 font-bold shadow-lg animate-slide-down">
              <WifiOff size={20} />
              <span>MODO CONTINGÊNCIA ATIVO - VOCÊ ESTÁ OFFLINE</span>
          </div>
      )}
      <style>{`
        @media print {
          @page { size: portrait; margin: 0; }
          html, body { margin: 0; padding: 0; background: #fff !important; }
          body * { visibility: hidden; }
          #thermal-receipt-waiter, #thermal-receipt-waiter * { visibility: visible; color: black !important; font-weight: 900 !important; }
          #thermal-receipt-waiter { 
            display: block !important; 
            position: absolute; 
            left: 0; 
            top: 0; 
            width: ${settings.printWidthPx ? `${settings.printWidthPx}px` : (settings.thermalPrinterWidth || '80mm')}; 
            padding: 5mm; 
            background: #fff; 
            font-family: 'Courier New', monospace; 
            font-size: 10pt; 
            color: #000;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>

      <div className="max-w-5xl mx-auto space-y-8">
        <header className="flex flex-col md:flex-row md:items-center justify-between text-white gap-4 border-b border-white/10 pb-6">
          <div className="flex items-center gap-4">
            <div className="p-4 bg-secondary rounded-3xl shadow-xl text-white">
              <UserRound size={32} />
            </div>
            <div>
              <h1 className="text-3xl font-brand font-bold">Painel Atendente</h1>
              <p className="text-secondary text-sm font-medium flex items-center gap-2">
                <Clock size={14} /> {adminUser?.name} ({adminUser?.role})
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <InstallPrompt appType="atendente" />
            {isCommandsEnabled && (
              <button onClick={() => handleQuickOrder('COMANDA')} className="flex items-center gap-2 px-3.5 py-3 bg-white/10 rounded-2xl hover:bg-white/20 font-bold text-xs active:scale-95 transition-all">
                <Tag size={17} /> Comanda
              </button>
            )}
            <button onClick={() => handleQuickOrder('BALCAO')} className="flex items-center gap-2 px-3.5 py-3 bg-blue-500/20 border border-blue-400/30 rounded-2xl hover:bg-blue-500/30 font-bold text-xs active:scale-95 transition-all">
              <ShoppingBag size={17} /> Viagem
            </button>
            <button onClick={() => handleQuickOrder('ENTREGA')} className="flex items-center gap-2 px-3.5 py-3 bg-emerald-500/20 border border-emerald-400/30 rounded-2xl hover:bg-emerald-500/30 font-bold text-xs active:scale-95 transition-all">
              <Truck size={17} /> Entrega
            </button>
            {settings.isDeliveryFeeActive && (
              <button
                onClick={() => {
                  setCalcFeeResult(null);
                  setCalcFeeError(null);
                  setShowDeliveryCalcModal(true);
                }}
                className="flex items-center gap-2 px-3.5 py-3 bg-secondary/90 hover:bg-secondary rounded-2xl font-bold text-xs active:scale-95 transition-all shadow-sm"
                title="Consultar Taxa de Entrega"
              >
                <MapPin size={17} /> Taxa
              </button>
            )}
            <button onClick={onLogout} className="p-3 bg-red-500/10 text-red-400 rounded-2xl hover:bg-red-500 hover:text-white transition-all">
              <LogOut size={22} />
            </button>
          </div>
        </header>

        {isSaloonModuleEnabled && (
          <div className="flex bg-white/5 p-1.5 rounded-[2rem] border border-white/10">
            <button 
              onClick={() => setActiveTab('MAPA')} 
              className={`flex-1 py-4 rounded-[1.5rem] font-black text-[10px] uppercase tracking-[0.2em] transition-all ${activeTab === 'MAPA' ? 'bg-secondary text-white shadow-lg' : 'text-white/30 hover:text-white/60'}`}
            >
              {isTablesEnabled ? 'Mapa de Mesas' : 'Comandas'}
            </button>
            <button 
              onClick={() => setActiveTab('PEDIDOS')} 
              className={`relative flex-1 py-4 rounded-[1.5rem] font-black text-[10px] uppercase tracking-[0.2em] transition-all flex items-center justify-center gap-2 ${activeTab === 'PEDIDOS' ? 'bg-secondary text-white shadow-lg' : 'text-white/30 hover:text-white/60'}`}
            >
              Pedidos Ativos
              {newBalcaoEntregaOrders.length > 0 && (
                <span className="absolute top-2 right-4 flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                </span>
              )}
            </button>
          </div>
        )}

        {activeTab === 'MAPA' && isSaloonModuleEnabled ? (
          <>
          {isTablesEnabled && (
          <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-10 gap-2 animate-fade-in">
            {tables.map(num => {
              const occ = occupiedTables.get(num);
              return (
                <button 
                  key={num} 
                  onClick={() => handleResourceClick(num, 'MESA')} 
                  className={`relative rounded-2xl p-2.5 text-left border flex flex-col justify-between transition-all active:scale-95 shadow-sm overflow-hidden h-[80px] md:h-[90px] ${
                    occ?.status === 'PRONTO' 
                      ? 'bg-green-500 border-green-400 shadow-green-500/20' 
                      : occ 
                      ? 'bg-secondary border-secondary/80 shadow-secondary/20' 
                      : 'bg-white/5 border-white/10 hover:border-white/20'
                  }`}
                >
                  <div className="flex justify-between items-start w-full">
                    <span className={`text-xl md:text-2xl font-black block leading-none tracking-tight ${occ ? 'text-white' : 'text-white/40'}`}>{num}</span>
                    <Hash size={12} className={occ ? "text-white/60" : "text-white/20"} />
                  </div>
                  {occ && (
                    <div className="mt-auto w-full pt-1">
                       <span className="inline-block bg-black/20 text-white text-[9px] md:text-[10px] px-1.5 py-0.5 rounded-md font-bold tracking-wide w-full truncate text-center">
                           R$ {occ.total.toFixed(2)}
                       </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
          )}

          {isCommandsEnabled && (activeCommands.size > 0 || !isTablesEnabled) && (
            <div className={isTablesEnabled ? 'mt-8 pt-6 border-t border-white/10' : ''}>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-white/50 font-bold uppercase tracking-widest text-xs flex items-center gap-2"><Tag size={14}/> Comandas Ativas</h3>
                {!isTablesEnabled && (
                  <button
                    onClick={() => handleQuickOrder('COMANDA')}
                    className="px-4 py-2 bg-purple-500 text-white rounded-xl font-bold text-xs hover:bg-purple-600 active:scale-95 transition-all flex items-center gap-1.5"
                  >
                    <PlusCircle size={14} /> Nova Comanda
                  </button>
                )}
              </div>
              {activeCommands.size > 0 ? (
                <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-10 gap-2 animate-fade-in">
                  {Array.from(activeCommands.entries()).map(([num, occ]) => (
                    <button 
                      key={`cmd-${num}`} 
                      onClick={() => handleResourceClick(num, 'COMANDA')} 
                      className={`relative rounded-2xl p-2.5 text-left border flex flex-col justify-between transition-all active:scale-95 shadow-sm overflow-hidden h-[80px] md:h-[90px] ${
                        occ.status === 'PRONTO' 
                          ? 'bg-green-500 border-green-400 shadow-green-500/20' 
                          : 'bg-purple-500 border-purple-400 shadow-purple-500/20'
                      }`}
                    >
                      <div className="flex justify-between items-start w-full">
                        <span className="text-xl md:text-2xl font-black text-white block leading-none tracking-tight">{num}</span>
                        <Tag size={12} className="text-white/60" />
                      </div>
                      <div className="mt-auto w-full pt-1">
                         <span className="inline-block bg-black/20 text-white text-[9px] md:text-[10px] px-1.5 py-0.5 rounded-md font-bold tracking-wide w-full truncate text-center">
                             R$ {occ.total.toFixed(2)}
                         </span>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="py-16 text-center text-white/30 bg-white/5 rounded-3xl border border-white/10">
                  <Tag size={32} className="mx-auto mb-3 opacity-40" />
                  <p className="text-sm font-bold">Nenhuma comanda aberta no momento.</p>
                </div>
              )}
            </div>
          )}
        </>) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-fade-in max-h-[calc(100vh-200px)] overflow-y-auto pr-2 pb-10 custom-scrollbar">
            {displayOrders.map(order => (
              <div key={order.id} className={`bg-white rounded-[2.5rem] p-6 shadow-xl flex flex-col border relative group ${((order.type === 'BALCAO' || order.type === 'ENTREGA') && (order.status === 'AGUARDANDO' || order.status === 'PAGO')) ? 'border-red-400 ring-2 ring-red-100' : 'border-gray-100'}`}>
                {((order.type === 'BALCAO' || order.type === 'ENTREGA') && (order.status === 'AGUARDANDO' || order.status === 'AGUARDANDO_PAGAMENTO' || order.status === 'PENDENTE' || order.status === 'PAGO')) && (
                  <span className="absolute -top-2 -right-2 flex h-5 w-5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-5 w-5 bg-red-500 border-2 border-white"></span>
                  </span>
                )}
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                        <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest ${order.type === 'MESA' ? 'bg-blue-100 text-blue-600' : order.type === 'COMANDA' ? 'bg-purple-100 text-purple-600' : 'bg-orange-100 text-orange-600'}`}>
                            {order.type === 'BALCAO' ? 'VIAGEM' : order.type} {(order.type === 'MESA' || order.type === 'COMANDA') && order.tableNumber && `• ${order.type === 'MESA' ? 'Mesa' : 'Cmd'} ${order.tableNumber}`}
                        </span>
                    </div>
                    <h3 className="font-bold text-primary truncate text-lg">
                        {order.customerName ? `${order.customerName} #${order.displayId || String(order.id).slice(-4)}` : `Pedido #${order.displayId || String(order.id).slice(-4)}`}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleRequestEditOrder(order.originalIds)}
                      title="Alterar Pedido"
                      className="p-2.5 bg-amber-50 text-amber-600 rounded-xl hover:bg-amber-100 transition-all"
                    >
                      <Edit2 size={18} />
                    </button>
                    <button onClick={() => { setPrintOrder(order); setTimeout(() => window.print(), 300); }} className="p-2.5 bg-gray-50 text-gray-400 rounded-xl hover:text-secondary hover:bg-gray-100 transition-all" title="Imprimir">
                      <Printer size={20} />
                    </button>
                  </div>
                </div>

                <div className="flex-1 space-y-2 mb-5 border-t border-gray-50 pt-4 min-h-[100px] overflow-y-auto custom-scrollbar">
                  {/* Additional Info */}
                  <div className="flex flex-col gap-1 mb-3 pb-3 border-b border-gray-50 text-[10px] text-gray-500">
                     {order.scheduledTime && (
                        <div className="flex justify-between bg-indigo-50 p-1.5 rounded-lg border border-indigo-100 text-indigo-700 mb-1">
                           <span className="font-extrabold uppercase tracking-wider">📅 Agendado:</span>
                           <span className="font-black">{order.scheduledTime}</span>
                        </div>
                     )}
                     <div className="flex justify-between">
                        <span className="font-bold uppercase tracking-wider">Hora:</span>
                        <span className="tabular-nums">{new Date(order.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                     </div>
                     {order.paymentMethod && (
                        <div className="flex justify-between">
                           <span className="font-bold uppercase tracking-wider">Pagamento:</span>
                           <span className={order.paymentMethod === 'A_PAGAR' ? 'text-red-500 font-extrabold animate-pulse' : ''}>
                              {order.paymentMethod === 'A_PAGAR' ? 'Não Pago (A Cobrar)' : order.paymentMethod}
                           </span>
                        </div>
                     )}
                     {order.customerPhone && (
                        <div className="flex justify-between items-center">
                           <span className="font-bold uppercase tracking-wider">Telefone:</span>
                           <span className="flex items-center gap-1">
                               {order.customerPhone}
                               <a 
                                   href={`https://wa.me/${order.customerPhone.replace(/\D/g, '')}`} 
                                   target="_blank" 
                                   rel="noopener noreferrer"
                                   className="text-green-500 hover:text-green-600"
                                   title="Abrir WhatsApp"
                                   onClick={e => e.stopPropagation()}
                               >
                                   <MessageCircle size={14} />
                               </a>
                           </span>
                        </div>
                     )}
                     {order.deliveryAddress && (
                        <div className="flex justify-between items-start gap-2">
                           <span className="font-bold uppercase tracking-wider shrink-0">Endereço:</span>
                           <span className="text-right font-medium text-gray-700">{order.deliveryAddress}</span>
                        </div>
                     )}
                     {order.type === 'ENTREGA' && order.deliveryFee !== undefined && order.deliveryFee !== null && (
                        <div className="flex justify-between items-center text-blue-700">
                           <span className="font-bold uppercase tracking-wider">Taxa de Entrega:</span>
                           <span className="font-black tabular-nums">{Number(order.deliveryFee) > 0 ? `R$ ${Number(order.deliveryFee).toFixed(2)}` : 'GRÁTIS'}</span>
                        </div>
                     )}
                     {order.type === 'ENTREGA' && order.deliveryDriverId === 'OUTROS_MEIOS' && (
                        <div className="flex justify-between items-center bg-purple-50 px-2 py-1 rounded-lg border border-purple-100 text-purple-700 mt-0.5">
                           <span className="font-bold uppercase tracking-wider">Envio:</span>
                           <span className="font-black">Outros Meios (Fora do App)</span>
                        </div>
                     )}
                     {order.notes && (
                        <div className="mt-1 bg-yellow-50 p-2 rounded-lg border border-yellow-100 text-yellow-800 italic">
                           <span className="font-bold not-italic mr-1">Obs:</span> {order.notes}
                        </div>
                     )}
                  </div>

                  {order.items.map((it, i) => (
                    <div key={i} className="mb-2">
                        <div className="flex justify-between text-xs font-bold text-zinc-600">
                          <span className="truncate pr-2">
                            <span className="bg-zinc-100 px-1.5 py-0.5 rounded mr-1.5">{it.isByWeight ? it.quantity.toFixed(3) : it.quantity}x</span> {it.name}
                          </span>
                          <span className="shrink-0 text-zinc-400 tabular-nums">R$ {(it.price * it.quantity).toFixed(2)}</span>
                        </div>
                        {it.complements && it.complements.length > 0 && (
                          <div className="mt-0.5 ml-8">
                            {it.complements.map((comp: any, idx: number) => (
                              <div key={idx} className="mb-0.5">
                                <p className="text-[10px] text-zinc-400 font-medium leading-none">
                                  + {comp.quantity}x {comp.name}
                                </p>
                                {comp.description && (
                                  <p className="text-[9px] text-zinc-400 italic leading-none mt-0.5 ml-2">
                                    - {comp.description}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                    </div>
                  ))}
                </div>

                <div className="flex flex-col gap-3 pt-4 border-t border-gray-50">
                  <div className="flex justify-between items-center px-1">
                    <div className="flex flex-col">
                      <p className="text-2xl font-brand font-bold text-primary tabular-nums">R$ {order.total.toFixed(2)}</p>
                      {order.serviceFee > 0 && <span className="text-[10px] text-gray-500 font-bold tabular-nums">Inclui R$ {order.serviceFee.toFixed(2)} de comissão</span>}
                    </div>
                    <span className={`text-[9px] font-black px-3 py-1.5 rounded-full uppercase tracking-widest ${
                      order.status === 'PRONTO' ? 'bg-green-100 text-green-600 animate-pulse' : 
                      order.status === 'PAGO' ? 'bg-emerald-100 text-emerald-700 font-extrabold border border-emerald-200 animate-pulse' :
                      (order.status === 'AGUARDANDO' || order.status === 'AGUARDANDO_PAGAMENTO' || order.status === 'PENDENTE') ? 'bg-yellow-100 text-yellow-600' : 
                      'bg-orange-100 text-orange-600'
                    }`}>
                        {order.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {(order.status === 'AGUARDANDO' || order.status === 'AGUARDANDO_PAGAMENTO' || order.status === 'PENDENTE' || order.status === 'PAGO') && (
                      <div className="flex gap-2 w-full">
                        <button 
                          disabled={isUpdating === order.id}
                          onClick={() => handleGroupStatusUpdate(order.originalIds, 'PREPARANDO')} 
                          className="flex-1 py-3.5 bg-orange-500 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                        >
                          {isUpdating === order.id ? <Loader2 className="animate-spin" size={14} /> : ((order.status === 'AGUARDANDO_PAGAMENTO' || order.status === 'PENDENTE') ? 'CONFIRMAR E PRODUZIR' : 'MANDAR P/ PRODUÇÃO')}
                        </button>
                        
                        <div className="relative">
                            <button 
                                onClick={() => setOpenMenuId(openMenuId === order.id ? null : order.id)}
                                className="h-full px-3 bg-gray-100 text-gray-500 rounded-2xl hover:bg-gray-200 transition-colors flex items-center justify-center"
                            >
                                <MoreVertical size={18} />
                            </button>
                            
                            {openMenuId === order.id && (
                                <div className="absolute bottom-full right-0 mb-2 w-48 bg-white rounded-xl shadow-xl border border-gray-100 overflow-hidden z-20 flex flex-col">
                                    <button 
                                        onClick={() => {
                                            setOpenMenuId(null);
                                            handleRequestEditOrder(order.originalIds);
                                        }}
                                        className="px-4 py-3 text-left text-xs font-bold text-amber-700 hover:bg-amber-50 flex items-center gap-2 w-full"
                                    >
                                        <Edit2 size={14} className="text-amber-500"/> Alterar Pedido
                                    </button>
                                    <button 
                                        onClick={() => {
                                            handleGroupStatusUpdate(order.originalIds, 'PRONTO');
                                            setOpenMenuId(null);
                                        }}
                                        className="px-4 py-3 text-left text-xs font-bold text-gray-700 hover:bg-gray-50 flex items-center gap-2 border-t border-gray-50 w-full"
                                    >
                                        <CheckCircle2 size={14} className="text-green-500"/> Pular Produção (Pronto)
                                    </button>
                                    
                                    <button 
                                        onClick={() => {
                                            const proceedCancel = () => {
                                                if(window.confirm('Tem certeza que deseja cancelar este pedido?')) {
                                                    handleGroupStatusUpdate(order.originalIds, 'CANCELADO');
                                                }
                                                setOpenMenuId(null);
                                            };
                                            if (isGerente || settings.canWaitstaffCancelItems) {
                                                proceedCancel();
                                            } else {
                                                setOpenMenuId(null);
                                                setManagerModal({
                                                    isOpen: true,
                                                    title: 'Cancelar Pedido',
                                                    actionDescription: `Esta conta de atendente não possui permissão para cancelar o pedido #${order.displayId || order.id}.`,
                                                    onSuccess: () => {
                                                        proceedCancel();
                                                    }
                                                });
                                            }
                                        }}
                                        className="px-4 py-3 text-left text-xs font-bold text-red-500 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                                    >
                                        <XCircle size={14} /> Cancelar Pedido
                                    </button>

                                    <button 
                                        onClick={() => {
                                            setOpenMenuId(null);
                                            handleRequestDeleteOrder(order.originalIds, `o pedido #${order.displayId || String(order.id).slice(-4)}`);
                                        }}
                                        className="px-4 py-3 text-left text-xs font-bold text-red-700 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                                    >
                                        <Trash2 size={14} /> Excluir Pedido
                                    </button>
                                </div>
                            )}
                        </div>
                      </div>
                    )}

                    {order.status === 'PREPARANDO' && (
                      <div className="flex gap-2 w-full">
                        <button 
                          disabled={isUpdating === order.id}
                          onClick={() => handleGroupStatusUpdate(order.originalIds, 'PRONTO')} 
                          className="flex-1 py-3.5 bg-blue-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                        >
                          {isUpdating === order.id ? <Loader2 className="animate-spin" size={14} /> : 'MARCAR PRONTO'}
                        </button>
                        <div className="relative">
                          <button 
                            onClick={() => setOpenMenuId(openMenuId === order.id ? null : order.id)}
                            className="h-full px-3 bg-gray-100 text-gray-500 rounded-2xl hover:bg-gray-200 transition-colors flex items-center justify-center"
                          >
                            <MoreVertical size={18} />
                          </button>
                          {openMenuId === order.id && (
                            <div className="absolute bottom-full right-0 mb-2 w-48 bg-white rounded-xl shadow-xl border border-gray-100 overflow-hidden z-20 flex flex-col">
                              <button 
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleRequestEditOrder(order.originalIds);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-amber-700 hover:bg-amber-50 flex items-center gap-2 w-full"
                              >
                                <Edit2 size={14} className="text-amber-500" /> Alterar Pedido
                              </button>
                              <button 
                                onClick={() => {
                                  const proceedCancel = () => {
                                    if(window.confirm('Tem certeza que deseja cancelar este pedido?')) {
                                      handleGroupStatusUpdate(order.originalIds, 'CANCELADO');
                                    }
                                    setOpenMenuId(null);
                                  };
                                  if (isGerente || settings.canWaitstaffCancelItems) {
                                    proceedCancel();
                                  } else {
                                    setOpenMenuId(null);
                                    setManagerModal({
                                      isOpen: true,
                                      title: 'Cancelar Pedido',
                                      actionDescription: `Esta conta de atendente não possui permissão para cancelar o pedido #${order.displayId || order.id}.`,
                                      onSuccess: () => proceedCancel()
                                    });
                                  }
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-red-500 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <XCircle size={14} /> Cancelar Pedido
                              </button>
                              <button 
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleRequestDeleteOrder(order.originalIds, `o pedido #${order.displayId || String(order.id).slice(-4)}`);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-red-700 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <Trash2 size={14} /> Excluir Pedido
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    
                    {order.status === 'PRONTO' && (
                      <div className="flex gap-2 w-full">
                        {(checkCanFinish(order.type) || (!settings.requirePosFinalization)) ? (
                          <button 
                            disabled={isUpdating === order.id}
                            onClick={() => {
                              const targetNextStatus = (order.type === 'ENTREGA' && order.deliveryDriverId !== 'OUTROS_MEIOS') ? 'ENVIADO_PARA_ENTREGA' : 'ENTREGUE';
                              const proceedFinish = () => {
                                handleGroupStatusUpdate(order.originalIds, targetNextStatus);
                              };
                              if (checkCanFinish(order.type)) {
                                proceedFinish();
                              } else {
                                setManagerModal({
                                  isOpen: true,
                                  title: 'Finalizar Pedido',
                                  actionDescription: `Esta conta de atendente não possui permissão para finalizar o pedido #${order.displayId || order.id}.`,
                                  onSuccess: () => {
                                    proceedFinish();
                                  }
                                });
                              }
                            }} 
                            className="flex-1 py-3.5 bg-green-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                          >
                            {isUpdating === order.id ? <Loader2 className="animate-spin" size={14} /> : (order.type === 'ENTREGA' ? (order.deliveryDriverId === 'OUTROS_MEIOS' ? 'CONCLUIR (OUTROS MEIOS)' : 'ENVIAR P/ ENTREGA') : 'FINALIZAR')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isUpdating === order.id}
                            onClick={() => {
                              const targetNextStatus = (order.type === 'ENTREGA' && order.deliveryDriverId !== 'OUTROS_MEIOS') ? 'ENVIADO_PARA_ENTREGA' : 'ENTREGUE';
                              setManagerModal({
                                isOpen: true,
                                title: 'Liberar Finalização',
                                actionDescription: `Informe a senha do gerente para liberar o pedido #${order.displayId || order.id} ou finalize no PDV.`,
                                onSuccess: () => {
                                  handleGroupStatusUpdate(order.originalIds, targetNextStatus);
                                }
                              });
                            }}
                            className="flex-1 py-3.5 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-2xl text-[9px] font-black uppercase tracking-widest flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Lock size={12} /> Finalizar no PDV (ou Senha)
                          </button>
                        )}
                        <div className="relative">
                          <button 
                            onClick={() => setOpenMenuId(openMenuId === order.id ? null : order.id)}
                            className="h-full px-3 bg-gray-100 text-gray-500 rounded-2xl hover:bg-gray-200 transition-colors flex items-center justify-center"
                          >
                            <MoreVertical size={18} />
                          </button>
                          {openMenuId === order.id && (
                            <div className="absolute bottom-full right-0 mb-2 w-56 bg-white rounded-xl shadow-xl border border-gray-100 overflow-hidden z-20 flex flex-col">
                              <button 
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleRequestEditOrder(order.originalIds);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-amber-700 hover:bg-amber-50 flex items-center gap-2 w-full"
                              >
                                <Edit2 size={14} className="text-amber-500" /> Alterar Pedido
                              </button>
                              {order.type === 'ENTREGA' && order.deliveryDriverId !== 'OUTROS_MEIOS' && (
                                <button 
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    const proceedDirectFinish = () => {
                                      handleGroupStatusUpdate(order.originalIds, 'ENTREGUE');
                                    };
                                    if (checkCanFinish(order.type)) {
                                      proceedDirectFinish();
                                    } else {
                                      setManagerModal({
                                        isOpen: true,
                                        title: 'Concluir Entrega Fora do App',
                                        actionDescription: `Informe a senha do gerente para concluir diretamente a entrega do pedido #${order.displayId || order.id}.`,
                                        onSuccess: () => proceedDirectFinish()
                                      });
                                    }
                                  }}
                                  className="px-4 py-3 text-left text-xs font-bold text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 border-t border-gray-50 w-full"
                                >
                                  <CheckCircle2 size={14} className="text-emerald-600"/> Concluir Direto (Outros Meios)
                                </button>
                              )}
                              <button 
                                onClick={() => {
                                  const proceedCancel = () => {
                                    if(window.confirm('Tem certeza que deseja cancelar este pedido?')) {
                                      handleGroupStatusUpdate(order.originalIds, 'CANCELADO');
                                    }
                                    setOpenMenuId(null);
                                  };
                                  if (isGerente || settings.canWaitstaffCancelItems) {
                                    proceedCancel();
                                  } else {
                                    setOpenMenuId(null);
                                    setManagerModal({
                                      isOpen: true,
                                      title: 'Cancelar Pedido',
                                      actionDescription: `Esta conta de atendente não possui permissão para cancelar o pedido #${order.displayId || order.id}.`,
                                      onSuccess: () => proceedCancel()
                                    });
                                  }
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-red-500 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <XCircle size={14} /> Cancelar Pedido
                              </button>
                              <button 
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleRequestDeleteOrder(order.originalIds, `o pedido #${order.displayId || String(order.id).slice(-4)}`);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-red-700 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <Trash2 size={14} /> Excluir Pedido
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {(order.status === 'ENVIADO_PARA_ENTREGA' || order.status === 'CHEGUEI_NA_ORIGEM' || order.status === 'SAIU_PARA_ENTREGA') && (
                      <div className="flex gap-2 w-full">
                        <button 
                          disabled={isUpdating === order.id}
                          onClick={() => {
                            const proceedFinish = () => {
                              handleGroupStatusUpdate(order.originalIds, 'ENTREGUE');
                            };
                            if (checkCanFinish(order.type)) {
                              proceedFinish();
                            } else {
                              setManagerModal({
                                isOpen: true,
                                title: 'Concluir Entrega',
                                actionDescription: `Esta conta de atendente não possui permissão para concluir diretamente o pedido #${order.displayId || order.id}.`,
                                onSuccess: () => {
                                  proceedFinish();
                                }
                              });
                            }
                          }} 
                          className="flex-1 py-3.5 bg-green-600 hover:bg-green-700 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                        >
                          {isUpdating === order.id ? <Loader2 className="animate-spin" size={14} /> : 'CONCLUIR ENTREGA'}
                        </button>

                        <div className="relative">
                          <button 
                            onClick={() => setOpenMenuId(openMenuId === order.id ? null : order.id)}
                            className="h-full px-3 bg-gray-100 text-gray-500 rounded-2xl hover:bg-gray-200 transition-colors flex items-center justify-center"
                          >
                            <MoreVertical size={18} />
                          </button>
                          
                          {openMenuId === order.id && (
                            <div className="absolute bottom-full right-0 mb-2 w-52 bg-white rounded-xl shadow-xl border border-gray-100 overflow-hidden z-20 flex flex-col">
                              <button 
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleRequestEditOrder(order.originalIds);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-amber-700 hover:bg-amber-50 flex items-center gap-2 w-full"
                              >
                                <Edit2 size={14} className="text-amber-500"/> Alterar Pedido
                              </button>
                              <button 
                                onClick={() => {
                                  handleGroupStatusUpdate(order.originalIds, 'PRONTO');
                                  setOpenMenuId(null);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-gray-700 hover:bg-gray-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <RefreshCw size={14} className="text-blue-500"/> Voltar para Pronto
                              </button>
                              
                              <button 
                                onClick={() => {
                                  const proceedCancel = () => {
                                    if(window.confirm('Tem certeza que deseja cancelar este pedido?')) {
                                      handleGroupStatusUpdate(order.originalIds, 'CANCELADO');
                                    }
                                    setOpenMenuId(null);
                                  };
                                  if (isGerente || settings.canWaitstaffCancelItems) {
                                    proceedCancel();
                                  } else {
                                    setOpenMenuId(null);
                                    setManagerModal({
                                      isOpen: true,
                                      title: 'Cancelar Pedido',
                                      actionDescription: `Esta conta de atendente não possui permissão para cancelar o pedido #${order.displayId || order.id}.`,
                                      onSuccess: () => {
                                        proceedCancel();
                                      }
                                    });
                                  }
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-red-500 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <XCircle size={14} /> Cancelar Pedido
                              </button>
                              <button 
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleRequestDeleteOrder(order.originalIds, `o pedido #${order.displayId || String(order.id).slice(-4)}`);
                                }}
                                className="px-4 py-3 text-left text-xs font-bold text-red-700 hover:bg-red-50 flex items-center gap-2 border-t border-gray-50 w-full"
                              >
                                <Trash2 size={14} /> Excluir Pedido
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {displayOrders.length === 0 && (
              <div className="col-span-full py-24 text-center text-white/20 italic space-y-4">
                <RefreshCw size={48} className="mx-auto opacity-20" />
                <p>Nenhum pedido em aberto no momento.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {selectedTableModal && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-[3rem] overflow-hidden shadow-2xl animate-scale-up border border-orange-100 max-h-[92vh] flex flex-col">
            <div className="p-6 sm:p-8 border-b bg-orange-50/50 text-center relative shrink-0">
              <button onClick={() => setSelectedTableModal(null)} className="absolute top-6 right-6 p-2 text-gray-300 hover:text-gray-500 transition-colors">
                <X size={24}/>
              </button>
              <div className="w-16 h-16 bg-primary text-secondary rounded-[1.5rem] flex items-center justify-center mx-auto mb-4 shadow-xl shadow-black/10">
                {selectedTableModal.type === 'MESA' ? <Hash size={32} /> : <Tag size={32} />}
              </div>
              <h2 className="text-2xl font-brand font-bold text-primary">{selectedTableModal.type === 'MESA' ? 'Mesa' : 'Comanda'} {selectedTableModal.id}</h2>
              <p className="text-[10px] font-black uppercase text-orange-400 tracking-widest mt-1">
                Total acumulado: R$ {((selectedTableModal.type === 'MESA' ? occupiedTables.get(selectedTableModal.id) : activeCommands.get(selectedTableModal.id))?.total ?? 0).toFixed(2)}
              </p>
            </div>
            <div className="p-6 sm:p-8 space-y-3 overflow-y-auto">
              <button 
                onClick={() => { 
                  onSelectTable(selectedTableModal.id); 
                  const storeSlug = searchParams.get('loja');
                  const typeParam = selectedTableModal.type === 'COMANDA' ? '&tipo=COMANDA' : '';
                  navigate(`/cardapio?loja=${storeSlug || ''}${typeParam}`); 
                }} 
                className="w-full flex items-center gap-4 p-4 sm:p-5 bg-orange-50 rounded-2xl border border-orange-100 font-black text-[11px] uppercase tracking-wider text-orange-900 hover:bg-orange-100 transition-all active:scale-95"
              >
                <PlusCircle className="text-orange-500" size={20} /> Adicionar Item
              </button>

              <button 
                onClick={() => {
                  const tableOrderIds = activeOrders
                    .filter(o => o.tableNumber === selectedTableModal.id && o.type === selectedTableModal.type)
                    .map(o => o.id);
                  handleRequestEditOrder(tableOrderIds);
                }} 
                className="w-full flex items-center gap-4 p-4 sm:p-5 bg-amber-50 rounded-2xl border border-amber-100 font-black text-[11px] uppercase tracking-wider text-amber-800 hover:bg-amber-100 transition-all active:scale-95"
              >
                <Edit2 className="text-amber-600" size={20} /> Alterar Pedido / Itens
              </button>
              
              <button 
                onClick={() => handlePrintConferencia(selectedTableModal.id, selectedTableModal.type)} 
                className="w-full flex items-center gap-4 p-4 sm:p-5 bg-gray-50 rounded-2xl border border-gray-100 font-black text-[11px] uppercase tracking-wider text-gray-700 hover:bg-gray-100 transition-all active:scale-95"
              >
                <Printer className="text-gray-400" size={20} /> Imprimir Conferência
              </button>

              {settings.isOnlinePaymentActive && settings.onlinePaymentProvider === 'mercado_pago' && settings.onlinePaymentAccessToken && (
                generatedPix?.tableNum === selectedTableModal.id ? (
                    <div className="bg-white p-6 rounded-3xl border border-gray-200 text-center space-y-4 shadow-xl mb-4">
                       <h4 className="font-bold text-gray-800 text-sm">Escaneie para Pagar</h4>
                       <img src={`data:image/jpeg;base64,${generatedPix.qr_code_base64}`} alt="QR Code Pix" className="mx-auto w-48 h-48" />
                       <div className="bg-gray-50 p-3 rounded-xl">
                          <p className="text-[9px] text-gray-500 break-all select-all font-mono">{generatedPix.qr_code}</p>
                       </div>
                       <div className="flex gap-2">
                           <button onClick={() => {
                              navigator.clipboard.writeText(generatedPix.qr_code);
                              setIsPixCopied(true);
                              setTimeout(() => setIsPixCopied(false), 3000);
                           }} className="flex-1 py-3 bg-purple-100 text-purple-700 font-bold rounded-xl text-xs transition-all">
                              {isPixCopied ? 'Copiado!' : 'Copiar Pix'}
                           </button>
                           <button onClick={() => setGeneratedPix(null)} className="flex-1 py-3 bg-gray-100 text-gray-600 font-bold rounded-xl text-xs transition-all">
                              Fechar
                           </button>
                       </div>
                    </div>
                ) : (
                  <button 
                    disabled={isGeneratingPix}
                    onClick={() => generatePixForTable(selectedTableModal.id, selectedTableModal.type)} 
                    className="w-full flex items-center gap-4 p-4 sm:p-5 bg-purple-50 rounded-2xl border border-purple-100 font-black text-[11px] uppercase tracking-wider text-purple-700 hover:bg-purple-100 transition-all active:scale-95 disabled:opacity-50"
                  >
                    {isGeneratingPix ? <Loader2 className="animate-spin text-purple-400" size={20} /> : <QrCode className="text-purple-500" size={20} />} Gerar QR Code PIX
                  </button>
                )
              )}

              <button 
                disabled={isUpdating === `table-${selectedTableModal.id}` || isGeneratingPix}
                onClick={() => updateTableOrders(selectedTableModal.id, 'PRONTO', selectedTableModal.type)} 
                className="w-full flex items-center gap-4 p-4 sm:p-5 bg-blue-50 rounded-2xl border border-blue-100 font-black text-[11px] uppercase tracking-wider text-blue-700 hover:bg-blue-100 transition-all active:scale-95 disabled:opacity-50"
              >
                {isUpdating === `table-${selectedTableModal.id}` ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle2 className="text-blue-500" size={20} />} Marcar Tudo Pronto
              </button>
              
              {(checkCanFinish(selectedTableModal.type) || (!settings.requirePosFinalization)) ? (
                <button 
                  disabled={isUpdating === `table-${selectedTableModal.id}`}
                  onClick={() => {
                    const proceedFinish = () => {
                      updateTableOrders(selectedTableModal.id, 'ENTREGUE', selectedTableModal.type);
                    };
                    if (checkCanFinish(selectedTableModal.type)) {
                      proceedFinish();
                    } else {
                      setManagerModal({
                        isOpen: true,
                        title: 'Finalizar Pedidos',
                        actionDescription: `Esta conta de atendente não possui permissão para finalizar pedidos diretamente.`,
                        onSuccess: () => {
                          proceedFinish();
                        }
                      });
                    }
                  }} 
                  className="w-full flex items-center gap-4 p-4 sm:p-5 bg-green-50 rounded-2xl border border-green-100 font-black text-[11px] uppercase tracking-wider text-green-700 hover:bg-green-100 transition-all active:scale-95"
                >
                  {isUpdating === `table-${selectedTableModal.id}` ? <Loader2 className="animate-spin" size={20} /> : <CheckCircle className="text-green-500" size={20} />} Finalizar Pedidos
                </button>
              ) : (
                <div className="w-full flex items-center gap-4 p-4 sm:p-5 bg-gray-50 rounded-2xl border border-gray-100 font-black text-[9px] uppercase tracking-wider text-gray-400 cursor-not-allowed">
                  <Lock size={16} /> Finalizar no PDV
                </div>
              )}

              <button 
                disabled={isUpdating === `table-${selectedTableModal.id}`}
                onClick={() => {
                  const proceedCancel = () => {
                    if (window.confirm('Deseja realmente cancelar todos os pedidos desta mesa/comanda?')) {
                      updateTableOrders(selectedTableModal.id, 'CANCELADO', selectedTableModal.type);
                    }
                  };
                  if (canCancel) {
                    proceedCancel();
                  } else {
                    setManagerModal({
                      isOpen: true,
                      title: 'Cancelar Pedidos',
                      actionDescription: `Esta conta de atendente não possui permissão para cancelar pedidos diretamente.`,
                      onSuccess: () => {
                        proceedCancel();
                      }
                    });
                  }
                }} 
                className="w-full flex items-center gap-4 p-4 sm:p-5 bg-red-50 rounded-2xl border border-red-100 font-black text-[11px] uppercase tracking-wider text-red-700 hover:bg-red-100 transition-all active:scale-95"
              >
                {isUpdating === `table-${selectedTableModal.id}` ? <Loader2 className="animate-spin" size={20} /> : <XCircle className="text-red-500" size={20} />} Cancelar Pedidos
              </button>

              <button 
                disabled={isUpdating === `table-${selectedTableModal.id}`}
                onClick={() => {
                  const tableOrderIds = activeOrders
                    .filter(o => o.tableNumber === selectedTableModal.id && o.type === selectedTableModal.type)
                    .map(o => o.id);
                  handleRequestDeleteOrder(
                    tableOrderIds,
                    `todos os pedidos da ${selectedTableModal.type === 'MESA' ? 'Mesa' : 'Comanda'} ${selectedTableModal.id}`
                  );
                }} 
                className="w-full flex items-center gap-4 p-4 sm:p-5 bg-rose-50 rounded-2xl border border-rose-200 font-black text-[11px] uppercase tracking-wider text-rose-800 hover:bg-rose-100 transition-all active:scale-95"
              >
                <Trash2 className="text-rose-600" size={20} /> Excluir Pedido(s)
              </button>
            </div>
          </div>
        </div>
      )}

      {paymentModalData && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4">
          <div className={`bg-white rounded-[2rem] shadow-2xl w-full ${isSplitMode ? 'max-w-md' : 'max-w-sm'} p-6 overflow-hidden flex flex-col max-h-[95vh] transition-all duration-300`}>
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-lg font-black text-gray-800 uppercase tracking-wide">
                {isSplitMode ? 'Combinar Pagamentos' : 'Finalizar e Receber'}
              </h3>
              <button 
                onClick={() => setPaymentModalData(null)} 
                className="p-1 px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-extrabold rounded-lg transition-all text-xs uppercase"
              >
                Voltar
              </button>
            </div>

            <div className="bg-blue-50 text-blue-800 p-5 rounded-2xl mb-6 text-center">
              <span className="text-[10px] font-black uppercase tracking-wider text-blue-500 block mb-1">Total a Receber</span>
              <span className="text-3xl font-black text-blue-900 font-brand">R$ {paymentModalData.totalAmount.toFixed(2)}</span>
              {paymentModalData.tableNum && (
                <span className="block mt-1.5 text-xs font-bold uppercase text-blue-600 bg-blue-100/50 py-1 px-2 rounded-lg inline-block">
                  {paymentModalData.tableNum}
                </span>
              )}
            </div>

            {(() => {
              const targetOrders = orders.filter(o => paymentModalData?.orderIds.includes(o.id));
              const isOrderAlreadyPaid = (o: Order) => o.status === 'PAGO' || (!!o.paymentMethod && o.paymentMethod !== 'A_PAGAR');
              const allPaid = targetOrders.length > 0 && targetOrders.every(isOrderAlreadyPaid);
              const somePaid = targetOrders.some(isOrderAlreadyPaid);
              const paidOrders = targetOrders.filter(isOrderAlreadyPaid);
              const unpaidOrders = targetOrders.filter(o => !isOrderAlreadyPaid(o));

              if (allPaid) {
                const existingMethod = targetOrders[0]?.paymentMethod || 'PIX';
                const existingDetails = targetOrders[0]?.paymentDetails || JSON.stringify([{ method: existingMethod, amount: paymentModalData.totalAmount }]);
                return (
                  <div className="bg-green-50 text-green-800 p-4 rounded-2xl mb-6 border border-green-200 flex flex-col items-center justify-center text-center gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-green-600">
                      <CheckCircle size={16} className="text-green-500 animate-pulse" /> PAGAMENTO JÁ REALIZADO
                    </span>
                    <span className="text-xs font-bold leading-relaxed">
                      Todos os pedidos já foram pagos via: <br />
                      <strong className="text-green-700 bg-green-100/50 px-2 py-0.5 rounded-md inline-block mt-1 font-black">
                        {targetOrders.map(o => o.paymentMethod === 'ONLINE' ? 'Pagar externo' : (o.paymentMethod || 'Pagar externo')).filter((v, i, a) => a.indexOf(v) === i).join(', ')}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => paymentModalData.onSuccess(existingMethod, existingDetails)}
                      className="mt-1 w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs uppercase tracking-wider shadow-md active:scale-95 transition-all flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 size={16} /> Confirmar Entrega (Manter Pagamento)
                    </button>
                  </div>
                );
              }

              if (somePaid) {
                return (
                  <div className="bg-yellow-50 text-yellow-800 p-4 rounded-2xl mb-6 border border-yellow-200 flex flex-col items-center justify-center text-center">
                    <span className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-yellow-600 mb-1">
                      <AlertTriangle size={16} className="text-yellow-500 animate-pulse" /> PAGAMENTO PARCIAL
                    </span>
                    <span className="text-xs font-bold leading-relaxed">
                      Atenção: Alguns pedidos já estão pagos! <br />
                      <div className="mt-1.5 flex gap-1.5 justify-center flex-wrap">
                        <span className="bg-green-100 text-green-700 px-2 py-0.5 rounded-md font-black">
                          Pago: R$ {paidOrders.reduce((acc, o) => acc + (o.total || 0), 0).toFixed(2)}
                        </span>
                        <span className="bg-red-100 text-red-700 px-2 py-0.5 rounded-md font-black">
                          Pendente: R$ {unpaidOrders.reduce((acc, o) => acc + (o.total || 0), 0).toFixed(2)}
                        </span>
                      </div>
                    </span>
                  </div>
                );
              }

              return (
                <div className="bg-red-50 text-red-800 p-3 rounded-2xl mb-6 border border-red-100 flex items-center justify-center gap-2 text-center">
                  <span className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-red-500">
                    <Clock size={14} className="text-red-500 animate-pulse" /> AGUARDANDO PAGAMENTO (NÃO PAGO)
                  </span>
                </div>
              );
            })()}

            {pendingPaymentConfirm ? (() => {
              const baseAmount = paymentModalData.totalAmount;
              let feePercent = 0;
              let feeAmount = 0;
              let finalAmount = baseAmount;

              if (settings.applyCardFeesOnLocalPayment && attendantApplyFee) {
                feePercent = getCardFeeRate(
                  settings,
                  pendingPaymentConfirm.methodId,
                  pendingPaymentConfirm.methodId === 'CARTAO' ? attendantInstallments : 1
                );
                feeAmount = feePercent > 0 ? +(baseAmount * (feePercent / 100)).toFixed(2) : 0;
                finalAmount = +(baseAmount + feeAmount).toFixed(2);
              }

              const resolvedDetailsStr = JSON.stringify([{
                method: pendingPaymentConfirm.methodId,
                amount: finalAmount,
                originalAmount: baseAmount,
                feeAmount,
                feePercent,
                installments: pendingPaymentConfirm.methodId === 'CARTAO' ? attendantInstallments : 1
              }]);

              return (
                <div className="flex flex-col items-center justify-center py-4 text-center animate-scale-up space-y-3 flex-1 overflow-y-auto">
                  <div className="w-12 h-12 bg-amber-50 rounded-full flex items-center justify-center text-amber-500 border border-amber-100">
                    <AlertTriangle size={24} className="animate-pulse" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-gray-800 uppercase tracking-wider">Confirmar Pagamento</h4>
                    <p className="text-xs text-gray-500 leading-snug">
                      Valor total a registrar:
                    </p>
                    <p className="text-2xl font-black text-emerald-600 bg-emerald-50 px-3 py-1 rounded-xl inline-block mt-1">
                      R$ {finalAmount.toFixed(2)}
                    </p>
                    <p className="text-[10px] font-extrabold text-gray-400 uppercase tracking-widest mt-1">
                      Via: {pendingPaymentConfirm.methodId === 'CARTAO' ? `Cartão Crédito (${attendantInstallments}x)` : pendingPaymentConfirm.methodId === 'DEBITO' ? 'Cartão Débito' : pendingPaymentConfirm.label}
                    </p>
                  </div>

                  {/* Opções de parcelas para Cartão de Crédito */}
                  {pendingPaymentConfirm.methodId === 'CARTAO' && (
                    <div className="w-full bg-blue-50/70 p-3 rounded-2xl border border-blue-100 text-left space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-black uppercase text-blue-900">Parcelas no Crédito:</span>
                        {settings.applyCardFeesOnLocalPayment && (
                          <label className="flex items-center gap-1 cursor-pointer text-[9px] font-bold text-blue-800">
                            <input 
                              type="checkbox" 
                              checked={attendantApplyFee} 
                              onChange={e => setAttendantApplyFee(e.target.checked)} 
                              className="rounded w-3 h-3 text-blue-600"
                            />
                            Repassar taxa
                          </label>
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1 max-h-32 overflow-y-auto p-0.5">
                        {Array.from({ length: settings.maxCreditInstallments || 12 }, (_, idx) => idx + 1).map(i => {
                          const rate = (settings.applyCardFeesOnLocalPayment && attendantApplyFee)
                            ? getCardFeeRate(settings, 'CARTAO', i)
                            : 0;
                          const instTot = baseAmount * (1 + rate / 100);
                          const isSel = attendantInstallments === i;
                          return (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setAttendantInstallments(i)}
                              className={`p-1.5 rounded-lg border text-center transition-all ${
                                isSel 
                                  ? 'bg-blue-600 text-white border-blue-600 font-black shadow-sm' 
                                  : 'bg-white text-gray-700 border-blue-100 text-[10px]'
                              }`}
                            >
                              <div className="font-bold text-[11px]">{i}x</div>
                              <div className="text-[9px] leading-tight">R$ {(instTot / i).toFixed(2)}</div>
                            </button>
                          );
                        })}
                      </div>
                      {feeAmount > 0 && (
                        <p className="text-[10px] text-blue-700 font-bold text-center">
                          Taxa maquininha (+{feePercent}%): +R$ {feeAmount.toFixed(2)}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Opções de taxa para Cartão de Débito */}
                  {pendingPaymentConfirm.methodId === 'DEBITO' && settings.applyCardFeesOnLocalPayment && (
                    <div className="w-full bg-teal-50 p-2.5 rounded-xl border border-teal-100 text-center space-y-1">
                      <div className="flex justify-between items-center text-[10px] text-teal-900 font-bold">
                        <span>Taxa Débito (+{settings.debitFeePercent || 0}%):</span>
                        <label className="flex items-center gap-1 cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={attendantApplyFee} 
                            onChange={e => setAttendantApplyFee(e.target.checked)} 
                            className="rounded w-3 h-3 text-teal-600"
                          />
                          <span>Repassar</span>
                        </label>
                      </div>
                      {feeAmount > 0 && (
                        <p className="text-[10px] text-teal-700 font-bold">
                          Acréscimo: +R$ {feeAmount.toFixed(2)}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex w-full gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setPendingPaymentConfirm(null)}
                      className="flex-1 py-3 px-4 border border-gray-200 text-gray-500 hover:bg-gray-50 font-black rounded-2xl text-xs uppercase transition-all tracking-wider"
                    >
                      Não, Voltar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        paymentModalData.onSuccess(pendingPaymentConfirm.methodId, resolvedDetailsStr);
                        setPendingPaymentConfirm(null);
                      }}
                      className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-black rounded-2xl text-xs uppercase transition-all tracking-wider shadow-md"
                    >
                      Sim, Confirmar
                    </button>
                  </div>
                </div>
              );
            })() : isSplitMode ? (
              <div className="flex flex-col flex-1 overflow-hidden">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3 text-center">
                  Combinar Diferentes Meios
                </p>

                {/* List of current split payments */}
                <div className="flex-1 overflow-y-auto min-h-[140px] max-h-[250px] mb-4 space-y-2 pr-1">
                  {splitPayments.length === 0 ? (
                    <div className="text-center py-6 text-xs text-gray-400 font-bold uppercase">
                      Nenhum meio adicionado.<br />Escolha abaixo para iniciar.
                    </div>
                  ) : (
                    splitPayments.map((p, index) => {
                      const details = {
                        DINHEIRO: { label: 'Dinheiro', icon: '💵' },
                        PIX: { label: 'PIX', icon: '📱' },
                        CARTAO: { label: 'Crédito', icon: '💳' },
                        DEBITO: { label: 'Débito', icon: '💳' },
                        VALES: { label: 'Refeição', icon: '🎟️' }
                      }[p.method] || { label: p.method, icon: '💰' };

                      const otherPaymentsSum = splitPayments.reduce((acc, sp, i) => acc + (i === index ? 0 : (parseFloat(sp.amount) || 0)), 0);
                      const targetRemaining = Math.max(0, paymentModalData.totalAmount - otherPaymentsSum);

                      return (
                        <div key={index} className="flex items-center gap-2 p-2.5 bg-gray-50 rounded-xl border border-gray-100">
                          <span className="text-lg">{details.icon}</span>
                          <div className="flex-1 min-w-0">
                            <span className="text-xs font-black text-gray-700 uppercase tracking-wide block truncate">{details.label}</span>
                          </div>
                          
                          {/* Auto-complete (Fulfill remaining) button */}
                          {targetRemaining > 0 && Math.abs((parseFloat(p.amount) || 0) - targetRemaining) > 0.01 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSplitPayments(prev => prev.map((sp, i) => i === index ? { ...sp, amount: targetRemaining.toFixed(2) } : sp));
                              }}
                              className="px-2 py-1 text-[9px] font-black uppercase text-blue-600 bg-blue-50 border border-blue-100 rounded-lg hover:bg-blue-100 transition-colors"
                            >
                              Resto
                            </button>
                          )}

                          {/* Amount Input */}
                          <div className="relative flex items-center max-w-[110px]">
                            <span className="absolute left-2.5 text-[10px] font-bold text-gray-400">R$</span>
                            <input
                              type="number"
                              step="0.01"
                              value={p.amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSplitPayments(prev => prev.map((sp, i) => i === index ? { ...sp, amount: val } : sp));
                              }}
                              className="w-full bg-white text-gray-800 font-extrabold text-xs pl-7 pr-2 py-1.5 border border-gray-200 rounded-xl text-right focus:outline-none focus:border-blue-400"
                              placeholder="0,00"
                            />
                          </div>

                          {/* Delete from splits */}
                          <button
                            type="button"
                            onClick={() => {
                              setSplitPayments(prev => prev.filter((_, i) => i !== index));
                            }}
                            className="p-1.5 text-red-500 bg-red-50 hover:bg-red-100 border border-red-100 rounded-xl transition-colors"
                          >
                            <X size={14} className="stroke-[3]" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Summary Box with Totals and Change */}
                {(() => {
                  const splitTotal = splitPayments.reduce((acc, p) => acc + (parseFloat(p.amount) || 0), 0);
                  const remainingAmount = Math.max(0, paymentModalData.totalAmount - splitTotal);
                  const hasDinheiro = splitPayments.some(p => p.method === 'DINHEIRO');
                  const changeAmount = splitTotal > paymentModalData.totalAmount && hasDinheiro
                    ? splitTotal - paymentModalData.totalAmount
                    : 0;

                  return (
                    <>
                      <div className="p-3 bg-gray-50 border border-gray-100 rounded-2xl mb-4 text-[10px] font-black uppercase tracking-wider space-y-1">
                        <div className="flex justify-between text-gray-500">
                          <span>Total do Pedido:</span>
                          <span>R$ {paymentModalData.totalAmount.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between text-blue-600">
                          <span>Valor Lançado:</span>
                          <span>R$ {splitTotal.toFixed(2)}</span>
                        </div>
                        
                        {remainingAmount > 0 ? (
                          <div className="flex justify-between text-red-600 pt-1 border-t border-dashed border-gray-250">
                            <span>Faltando pagar:</span>
                            <span className="text-xs bg-red-50 px-2 py-0.5 rounded-lg">R$ {remainingAmount.toFixed(2)}</span>
                          </div>
                        ) : (
                          <div className="flex justify-between text-emerald-600 pt-1 border-t border-dashed border-gray-250">
                            <span>Status:</span>
                            <span className="text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-lg">VALOR COBERTO</span>
                          </div>
                        )}

                        {changeAmount > 0 && (
                          <div className="flex justify-between text-amber-600 pt-1 border-t border-dashed border-gray-250">
                            <span>Troco a devolver:</span>
                            <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-lg">R$ {changeAmount.toFixed(2)}</span>
                          </div>
                        )}
                      </div>

                      {/* Row/Grid of available payment methods to add */}
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-2">Adicionar Forma:</p>
                      <div className="grid grid-cols-3 gap-2 mb-5">
                        {[
                          { id: 'DINHEIRO', label: 'Dinheiro', icon: '💵' },
                          { id: 'PIX', label: 'PIX', icon: '📱' },
                          { id: 'CARTAO', label: 'Crédito', icon: '💳' },
                          { id: 'DEBITO', label: 'Débito', icon: '💳' },
                          { id: 'VALES', label: 'Vale', icon: '🎟️' }
                        ].map(method => {
                          const exists = splitPayments.some(sp => sp.method === method.id);
                          return (
                            <button
                              key={method.id}
                              type="button"
                              disabled={exists}
                              onClick={() => {
                                setSplitPayments(prev => [...prev, { method: method.id, amount: remainingAmount > 0 ? remainingAmount.toFixed(2) : '0' }]);
                              }}
                              className={`flex items-center gap-1 justify-center p-2.5 border rounded-xl font-extrabold text-[10px] active:scale-95 transition-all uppercase ${
                                exists 
                                  ? 'bg-gray-50 border-gray-100 text-gray-300 cursor-not-allowed'
                                  : 'bg-white border-gray-200 hover:border-gray-400 text-gray-700'
                              }`}
                            >
                              <span className="text-xs">{method.icon}</span> {method.label}
                            </button>
                          );
                        })}
                      </div>

                      {/* Finalize split selection */}
                      <div className="flex gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setIsSplitMode(false);
                            setSplitPayments([]);
                          }}
                          className="flex-1 py-3 border border-gray-250 text-gray-600 hover:bg-gray-100 font-extrabold rounded-2xl text-xs uppercase transition-all tracking-wider text-center"
                        >
                          Individual
                        </button>
                        <button
                          type="button"
                          disabled={splitTotal < paymentModalData.totalAmount - 0.01 || splitPayments.length === 0}
                          onClick={() => {
                            const finalDetails = splitPayments
                              .map(sp => ({ method: sp.method, amount: parseFloat(sp.amount) || 0 }))
                              .filter(sp => sp.amount > 0);
                            
                            let resolvedMethod = 'MISTO';
                            if (finalDetails.length === 1) {
                              resolvedMethod = finalDetails[0].method;
                            }

                            const label = finalDetails.map(f => {
                              const mDetails = {
                                DINHEIRO: 'Dinheiro',
                                PIX: 'PIX',
                                CARTAO: 'Cartão Crédito',
                                DEBITO: 'Cartão Débito',
                                VALES: 'Vale Refeição'
                              }[f.method] || f.method;
                              return `${mDetails} (R$ ${f.amount.toFixed(2)})`;
                            }).join(' + ');

                            setPendingPaymentConfirm({
                              methodId: resolvedMethod,
                              detailsStr: JSON.stringify(finalDetails),
                              label
                            });
                          }}
                          className={`flex-[2] py-3 text-xs font-black rounded-2xl uppercase tracking-wider transition-all shadow-md active:scale-95 ${
                            splitTotal >= paymentModalData.totalAmount - 0.01 && splitPayments.length > 0
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700 active:bg-emerald-800'
                              : 'bg-gray-100 text-gray-400 cursor-not-allowed border border-gray-200'
                          }`}
                        >
                          Confirmar R$ {splitTotal.toFixed(2)}
                        </button>
                      </div>
                    </>
                  );
                })()}
              </div>
            ) : (
              <div className="flex flex-col flex-1">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3 text-center">Forma de Pagamento Obrigatória</p>
                
                <div className="grid grid-cols-2 gap-3 mb-6">
                  {[
                    { id: 'DINHEIRO', label: 'Dinheiro', desc: '💵 Notas/Moedas', color: 'border-green-200 hover:bg-green-50 text-green-700 hover:border-green-400 font-black' },
                    { id: 'PIX', label: 'PIX', desc: '📱 QR Code/Chave', color: 'border-cyan-200 hover:bg-cyan-50 text-cyan-700 hover:border-cyan-400 font-black' },
                    { id: 'CARTAO', label: 'Cartão Crd', desc: '💳 Maquininha', color: 'border-indigo-200 hover:bg-indigo-50 text-indigo-700 hover:border-indigo-400 font-black' },
                    { id: 'DEBITO', label: 'Cartão Deb', desc: '💳 Débito', color: 'border-teal-200 hover:bg-teal-50 text-teal-700 hover:border-teal-400 font-black' },
                    { id: 'VALES', label: 'Vale Ref.', desc: '🎟️ Ticket/Alim.', color: 'border-orange-200 hover:bg-orange-50 text-orange-700 hover:border-orange-400 font-black' }
                  ].map(method => (
                    <button
                      key={method.id}
                      onClick={() => {
                        const detailsStr = JSON.stringify([{ method: method.id, amount: paymentModalData.totalAmount }]);
                        setPendingPaymentConfirm({
                          methodId: method.id,
                          detailsStr,
                          label: method.label
                        });
                      }}
                      className={`flex flex-col items-center justify-center p-4 border rounded-2xl transition-all active:scale-95 text-center ${method.color}`}
                    >
                      <span className="font-extrabold text-xs tracking-tight uppercase">{method.label}</span>
                      <span className="text-[9px] font-medium opacity-80 mt-1">{method.desc}</span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsSplitMode(true);
                    setSplitPayments([{ method: 'DINHEIRO', amount: paymentModalData.totalAmount.toFixed(2) }]);
                  }}
                  className="w-full py-4 bg-blue-50 border border-blue-200 hover:bg-blue-100 text-blue-700 hover:border-blue-300 font-black rounded-2xl text-xs uppercase transition-all tracking-wider flex items-center justify-center gap-2 mb-4 shadow-sm"
                >
                  🧩 Combinar Pagamentos (Misto)
                </button>

                <div className="text-center text-[9px] text-gray-400 uppercase font-black tracking-wide leading-relaxed">
                  ⚠️ ATENÇÃO: Registrar o pagamento é necessário para somar este valor no fluxo de caixa do PDV.
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {printOrder && (
        <div id="thermal-receipt-waiter">
          <div style={{ textAlign: 'center', marginBottom: '4mm' }}>
              <p style={{ fontSize: '14pt', fontWeight: 'bold', marginBottom: '1mm' }}>{settings.storeName.toUpperCase()}</p>
              {settings.address && <p style={{ fontSize: '7pt', lineHeight: '1.2', margin: '1mm 0' }}>{settings.address}</p>}
              {settings.whatsapp && <p style={{ fontSize: '7pt' }}>WhatsApp: {settings.whatsapp}</p>}
              <div style={{ borderTop: '1px solid #000', margin: '3mm 0' }}></div>
              <p style={{ fontSize: '7pt' }}>{printOrder.isConferencia ? 'CONFERÊNCIA DE MESA' : 'PEDIDO DE VENDA'}</p>
              <p style={{ fontSize: '7pt' }}>EMISSÃO: {new Date().toLocaleString('pt-BR')}</p>
          </div>
          
          <div style={{ paddingBottom: '2mm' }}>
              <p style={{ fontWeight: 'bold', fontSize: '10pt', textAlign: 'center', marginBottom: '2mm' }}>
                {printOrder.tableNumber ? `MESA: ${printOrder.tableNumber}` : `PEDIDO: #${printOrder.displayId || String(printOrder.id || '').slice(-4)}`}
              </p>
              <p style={{ fontSize: '9pt' }}>ATENDENTE: {adminUser?.name.toUpperCase() || 'SISTEMA'}</p>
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
                  {printOrder.items.map((it: any, i: number) => {
                    const isPrize = Boolean(it.isRoulettePrize) || /\((?:pr[eê]mio|brinde)\s+roleta\)/i.test(String(it.name || ''));
                    const cleanName = isPrize ? String(it.name || '').replace(/\s*\((?:Pr[eê]mio|Brinde)\s+Roleta\)\s*/gi, '').trim() : it.name;
                    return (
                    <React.Fragment key={i}>
                        <tr>
                        <td style={{ fontSize: '9pt', padding: '1.5mm 0' }}>
                            {it.isByWeight ? `${it.quantity.toFixed(3)}kg` : `${it.quantity}x`} {cleanName.toUpperCase()}
                        </td>
                        <td style={{ textAlign: 'right', fontSize: '9pt' }}>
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
                        {it.complements && it.complements.length > 0 && (
                            <tr>
                                <td colSpan={2} style={{ fontSize: '8pt', paddingBottom: '1mm' }}>
                                    {it.complements.map((comp: any, idx: number) => (
                                        <div key={idx} style={{ paddingLeft: '2mm' }}>
                                            <div>+ {comp.quantity}x {comp.name.toUpperCase()}</div>
                                            {comp.description && (
                                                <div style={{ fontStyle: 'italic', paddingLeft: '2mm' }}>- {comp.description.toUpperCase()}</div>
                                            )}
                                        </div>
                                    ))}
                                </td>
                            </tr>
                        )}
                    </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
          </div>

          {printOrder.notes && (
            <div style={{ borderTop: '1px dashed #000', padding: '2mm 0' }}>
               <p style={{ fontSize: '8pt', fontWeight: 'bold' }}>OBSERVAÇÕES:</p>
               <p style={{ fontSize: '8pt', fontStyle: 'italic' }}>- {printOrder.notes}</p>
            </div>
          )}

          <div style={{ borderTop: '1px solid #000', padding: '3mm 0', textAlign: 'right' }}>
              <p style={{ fontSize: '9pt' }}>SUBTOTAL: R$ {(printOrder.subtotal || (printOrder.total - (printOrder.serviceFee || 0) - (printOrder.deliveryFee || 0) - (printOrder.cardFee || 0) + (printOrder.discountAmount || 0))).toFixed(2)}</p>
              {printOrder.discountAmount ? <p style={{ fontSize: '9pt', color: '#000' }}>DESCONTO: -R$ {printOrder.discountAmount.toFixed(2)}</p> : null}
              {printOrder.deliveryFee !== undefined && printOrder.deliveryFee !== null ? <p style={{ fontSize: '9pt', color: '#000' }}>TAXA ENTREGA: {Number(printOrder.deliveryFee) > 0 ? `R$ ${Number(printOrder.deliveryFee).toFixed(2)}` : 'GRÁTIS'}</p> : null}
              {printOrder.serviceFee ? <p style={{ fontSize: '9pt', color: '#000' }}>COMISSÃO: R$ {printOrder.serviceFee.toFixed(2)}</p> : null}
              {printOrder.cardFee && printOrder.cardFee > 0 ? <p style={{ fontSize: '9pt', color: '#000' }}>TAXA CARTÃO {printOrder.installments ? `(${printOrder.installments}x)` : ''}: +R$ {printOrder.cardFee.toFixed(2)}</p> : null}
              <p style={{ fontSize: '12pt', fontWeight: 'bold', marginTop: '1mm' }}>TOTAL: R$ {printOrder.total.toFixed(2)}</p>
              <p style={{ fontSize: '8pt', marginTop: '1mm' }}>PAGAMENTO: {printOrder.paymentMethod || (printOrder.isConferencia ? 'A CONFERIR' : 'A DEFINIR')}</p>
              
              {printOrder.changeFor && printOrder.changeFor > 0 ? (
                <div style={{ marginTop: '2mm' }}>
                    <p style={{ fontSize: '9pt' }}>PAGO EM DINHEIRO: R$ {printOrder.changeFor.toFixed(2)}</p>
                    <p style={{ fontSize: '10pt', fontWeight: 'bold' }}>TROCO: R$ {(printOrder.changeFor - printOrder.total).toFixed(2)}</p>
                </div>
              ) : null}
          </div>
          
          <div style={{ borderTop: '1px dashed #000', marginTop: '4mm', paddingTop: '4mm', textAlign: 'center' }}>
              <p style={{ fontSize: '8pt' }}>OBRIGADO PELA PREFERÊNCIA!</p>
              <p style={{ fontSize: '6pt' }}>SISTEMA DevARO</p>
              {printOrder.isConferencia && <p style={{ fontSize: '7pt', fontWeight: 'bold', marginTop: '2mm' }}>ESTE DOCUMENTO NÃO É UM CUPOM FISCAL</p>}
          </div>
        </div>
      )}
      {showDeliveryCalcModal && (
        <div className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowDeliveryCalcModal(false)}>
          <div className="bg-white w-full max-w-md rounded-[2.5rem] p-6 shadow-2xl animate-scale-up space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-2xl">
                  <Truck size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-primary">Consultar Taxa / Entrega</h3>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Calcule antes ou lance o pedido</p>
                </div>
              </div>
              <button onClick={() => setShowDeliveryCalcModal(false)} className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <div className="relative">
                  <input
                    type="text"
                    value={calcCep}
                    onChange={e => handleCalcCepChange(e.target.value)}
                    maxLength={9}
                    placeholder="CEP"
                    className="w-full px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-secondary"
                  />
                  {isCalcCepLoading && <Loader2 size={14} className="animate-spin text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2" />}
                </div>
                <input
                  type="text"
                  value={calcCity}
                  onChange={e => { setCalcCity(e.target.value); setCalcFeeResult(null); }}
                  placeholder="Cidade"
                  className="col-span-2 px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-secondary"
                />
              </div>

              <div className="grid grid-cols-4 gap-2">
                <input
                  type="text"
                  value={calcStreet}
                  onChange={e => { setCalcStreet(e.target.value); setCalcFeeResult(null); }}
                  placeholder="Rua / Avenida"
                  className="col-span-3 px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-secondary"
                />
                <input
                  type="text"
                  value={calcNumber}
                  onChange={e => { setCalcNumber(e.target.value); setCalcFeeResult(null); }}
                  placeholder="Nº"
                  className="px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-secondary"
                />
              </div>

              <input
                type="text"
                value={calcNeighborhood}
                onChange={e => { setCalcNeighborhood(e.target.value); setCalcFeeResult(null); }}
                placeholder="Bairro"
                className="w-full px-3 py-3 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:border-secondary"
              />

              {Number(settings.returnFeePercent || 0) > 0 && (
                <label className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-100 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={calcHasReturn}
                    onChange={e => { setCalcHasReturn(e.target.checked); setCalcFeeResult(null); }}
                    className="w-4 h-4 text-secondary rounded"
                  />
                  <span className="text-xs font-bold text-amber-900">
                    Entrega com Retorno (+{settings.returnFeePercent}%)
                  </span>
                </label>
              )}

              <button
                type="button"
                disabled={isCalcFeeLoading}
                onClick={handleCalculateAttendantFee}
                className="w-full py-3.5 bg-primary text-white font-black text-xs uppercase tracking-wider rounded-2xl hover:opacity-95 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isCalcFeeLoading ? <Loader2 size={16} className="animate-spin" /> : <MapPin size={16} />}
                {isCalcFeeLoading ? 'Calculando...' : 'Calcular Taxa de Entrega'}
              </button>

              {calcFeeError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700 text-center">
                  {calcFeeError}
                </div>
              )}

              {calcFeeResult && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-emerald-800">
                      {calcFeeResult.distanceKm !== undefined ? `Distância: ${calcFeeResult.distanceKm.toFixed(1)} km` : 'Taxa calculada'}
                    </p>
                    <p className="text-lg font-black text-emerald-900 tabular-nums">
                      {calcFeeResult.fee === 0 ? 'ENTREGA GRÁTIS' : `Taxa: R$ ${calcFeeResult.fee.toFixed(2)}`}
                    </p>
                  </div>
                  <Check size={22} className="text-emerald-600" />
                </div>
              )}

              <button
                type="button"
                onClick={handleLaunchDeliveryWithCalculatedFee}
                className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                <Truck size={18} /> Registrar Pedido de Entrega
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Seletor de Lançamento para Mesas/Comandas com múltiplos pedidos */}
      {editTargetSelectionModal && (
        <div className="fixed inset-0 z-[115] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setEditTargetSelectionModal(null)}>
          <div className="bg-white w-full max-w-md rounded-[2.5rem] p-6 shadow-2xl animate-scale-up space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-base font-black text-primary">{editTargetSelectionModal.title}</h3>
                <p className="text-[11px] text-gray-500 font-medium">Escolha qual lançamento deseja alterar ou excluir</p>
              </div>
              <button onClick={() => setEditTargetSelectionModal(null)} className="p-2 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100">
                <X size={20} />
              </button>
            </div>

            <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
              {editTargetSelectionModal.orders.map((ord) => (
                <div key={ord.id} className="p-3.5 rounded-2xl border border-gray-200 bg-gray-50/70 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-xs text-primary">#{ord.displayId || String(ord.id).slice(-4)}</span>
                      <span className="text-[10px] font-bold text-gray-400">
                        {new Date(ord.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-orange-100 text-orange-700">
                        {ord.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-600 truncate mt-1">
                      {(ord.items || []).map(i => `${i.quantity}x ${i.name}`).join(', ')}
                    </p>
                    <p className="text-xs font-black text-emerald-700 mt-0.5">R$ {Number(ord.total || 0).toFixed(2)}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditOrderModal(ord, !!editTargetSelectionModal.managerAuthorized)}
                      className="p-2.5 bg-amber-100 text-amber-700 hover:bg-amber-200 rounded-xl transition-colors"
                      title="Alterar este lançamento"
                    >
                      <Edit2 size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestDeleteOrder([ord.id], `o lançamento #${ord.displayId || String(ord.id).slice(-4)}`)}
                      className="p-2.5 bg-red-100 text-red-700 hover:bg-red-200 rounded-xl transition-colors"
                      title="Excluir este lançamento"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Alteração de Pedido */}
      {editingOrder && (
        <div className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white w-full max-w-xl rounded-[2.5rem] shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-up">
            <div className="p-5 sm:p-6 border-b bg-amber-50/60 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500 text-white rounded-2xl shadow-md">
                  <Edit2 size={20} />
                </div>
                <div>
                  <h3 className="font-black text-base text-primary">
                    Alterar Pedido #{editingOrder.displayId || String(editingOrder.id).slice(-4)}
                  </h3>
                  <p className="text-[10px] font-black uppercase tracking-wider text-amber-700">
                    {editingOrder.type === 'BALCAO' ? 'VIAGEM' : editingOrder.type}
                    {editingOrder.tableNumber ? ` • ${editingOrder.type === 'MESA' ? 'Mesa' : 'Comanda'} ${editingOrder.tableNumber}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setEditingOrder(null); setEditingManagerAuthorized(false); }}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-white rounded-full transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 custom-scrollbar">
              {/* Identificação / Mesa / Cliente */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(editingOrder.type === 'MESA' || editingOrder.type === 'COMANDA') && (
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">
                      Número da {editingOrder.type === 'MESA' ? 'Mesa' : 'Comanda'}
                    </label>
                    <input
                      type="text"
                      value={editTableNumber}
                      onChange={e => setEditTableNumber(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                )}
                <div>
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">Cliente</label>
                  <input
                    type="text"
                    value={editCustomerName}
                    onChange={e => setEditCustomerName(e.target.value)}
                    placeholder="Nome do cliente"
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">Telefone</label>
                  <input
                    type="text"
                    value={editCustomerPhone}
                    onChange={e => setEditCustomerPhone(e.target.value)}
                    placeholder="WhatsApp / Telefone"
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>

                {editingOrder.type === 'ENTREGA' && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">Endereço de Entrega</label>
                      <input
                        type="text"
                        value={editDeliveryAddress}
                        onChange={e => setEditDeliveryAddress(e.target.value)}
                        placeholder="Rua, número, bairro..."
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-amber-400"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">Ponto de Referência</label>
                      <input
                        type="text"
                        value={editReferencePoint}
                        onChange={e => setEditReferencePoint(e.target.value)}
                        placeholder="Opcional"
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-amber-400"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">Taxa de Entrega (R$)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={editDeliveryFee}
                        onChange={e => setEditDeliveryFee(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-amber-400"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="text-[10px] font-black uppercase text-gray-400 tracking-wider block mb-1">Observações do Pedido</label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={e => setEditNotes(e.target.value)}
                    placeholder="Observações..."
                    className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>
              </div>

              {/* Itens do Pedido */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase text-gray-500 tracking-wider">Itens do Pedido</h4>
                  <button
                    type="button"
                    onClick={() => setShowEditProductPicker(prev => !prev)}
                    className="px-3 py-1.5 bg-orange-50 text-orange-700 border border-orange-200 rounded-xl text-xs font-black hover:bg-orange-100 transition-colors flex items-center gap-1"
                  >
                    <Plus size={14} /> Adicionar Produto
                  </button>
                </div>

                {showEditProductPicker && (
                  <div className="p-3 bg-orange-50/50 border border-orange-200 rounded-2xl space-y-2">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="text"
                        value={editProductSearch}
                        onChange={e => setEditProductSearch(e.target.value)}
                        placeholder="Buscar produto pelo nome..."
                        className="w-full pl-8 pr-3 py-2 bg-white border border-orange-200 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-orange-400"
                      />
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                      {products
                        .filter(p => p.isActive && (!editProductSearch.trim() || p.name.toLowerCase().includes(editProductSearch.toLowerCase())))
                        .slice(0, 20)
                        .map(prod => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => handleAddProductToEdit(prod)}
                            className="w-full flex items-center justify-between p-2 bg-white hover:bg-orange-50 rounded-xl border border-gray-100 text-left transition-colors"
                          >
                            <span className="text-xs font-bold text-gray-800 truncate pr-2">{prod.name}</span>
                            <span className="text-xs font-black text-emerald-700 shrink-0">R$ {Number(prod.price || 0).toFixed(2)}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {editItems.length === 0 ? (
                  <div className="p-6 text-center bg-red-50/50 border border-red-100 rounded-2xl text-xs font-bold text-red-600">
                    Nenhum item restante. Ao salvar, você poderá excluir este pedido.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {editItems.map((it, idx) => (
                      <div key={idx} className="p-3 bg-gray-50 rounded-2xl border border-gray-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-black text-gray-800 truncate">{it.name}</p>
                            <p className="text-[10px] text-gray-500 font-bold">
                              R$ {Number(it.price || 0).toFixed(2)} {it.isByWeight ? '/kg' : '/un'} • Total: R$ {(Number(it.price || 0) * Number(it.quantity || 0)).toFixed(2)}
                            </p>
                            {it.complements && it.complements.length > 0 && (
                              <p className="text-[10px] text-gray-400 truncate mt-0.5">
                                {it.complements.map(c => `+${c.quantity}x ${c.name}`).join(', ')}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {it.isByWeight ? (
                              <input
                                type="number"
                                min="0.05"
                                step="0.05"
                                value={it.quantity}
                                onChange={e => {
                                  const q = parseFloat(e.target.value);
                                  if (!isNaN(q) && q > 0) {
                                    setEditItems(prev => prev.map((x, i) => i === idx ? { ...x, quantity: q } : x));
                                  }
                                }}
                                className="w-20 px-2 py-1.5 bg-white border border-gray-200 rounded-xl text-xs font-black text-center"
                              />
                            ) : (
                              <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-xl p-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (it.quantity <= 1) {
                                      setEditItems(prev => prev.filter((_, i) => i !== idx));
                                    } else {
                                      setEditItems(prev => prev.map((x, i) => i === idx ? { ...x, quantity: Number(x.quantity) - 1 } : x));
                                    }
                                  }}
                                  className="p-1 text-red-500 hover:bg-red-50 rounded-lg"
                                >
                                  <Minus size={13} />
                                </button>
                                <span className="w-6 text-center text-xs font-black">{it.quantity}</span>
                                <button
                                  type="button"
                                  onClick={() => setEditItems(prev => prev.map((x, i) => i === idx ? { ...x, quantity: Number(x.quantity) + 1 } : x))}
                                  className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                                >
                                  <Plus size={13} />
                                </button>
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => setEditItems(prev => prev.filter((_, i) => i !== idx))}
                              className="p-2 bg-red-50 text-red-600 hover:bg-red-100 rounded-xl transition-colors"
                              title="Remover item"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={it.observation || ''}
                          onChange={e => setEditItems(prev => prev.map((x, i) => i === idx ? { ...x, observation: e.target.value } : x))}
                          placeholder="Observação do item (opcional)"
                          className="w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[11px] outline-none focus:border-amber-400"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Resumo Financeiro da Edição */}
              {(() => {
                const origSub = (editingOrder.items || []).reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0);
                const newSub = editItems.reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0);
                const origFee = Number(editingOrder.serviceFee || 0);
                const newFee = origSub > 0 && origFee > 0 ? +(origFee * (newSub / origSub)).toFixed(2) : origFee;
                const effDisc = Math.min(newSub, Math.max(0, Number(editingOrder.discountAmount || 0)));
                const delFee = editingOrder.type === 'ENTREGA' ? Math.max(0, parseFloat(editDeliveryFee.replace(',', '.')) || 0) : Number(editingOrder.deliveryFee || 0);
                const newTot = +(Math.max(0, newSub - effDisc) + newFee + delFee + Number(editingOrder.cardFee || 0)).toFixed(2);
                return (
                  <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl space-y-1 text-xs font-bold text-gray-600">
                    <div className="flex justify-between">
                      <span>Subtotal dos Itens</span>
                      <span>R$ {newSub.toFixed(2)}</span>
                    </div>
                    {effDisc > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Desconto</span>
                        <span>-R$ {effDisc.toFixed(2)}</span>
                      </div>
                    )}
                    {newFee > 0 && (
                      <div className="flex justify-between">
                        <span>Comissão</span>
                        <span>R$ {newFee.toFixed(2)}</span>
                      </div>
                    )}
                    {editingOrder.type === 'ENTREGA' && (
                      <div className="flex justify-between">
                        <span>Taxa de Entrega</span>
                        <span>R$ {delFee.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-black text-primary pt-1.5 border-t border-gray-200">
                      <span>Novo Total</span>
                      <span>R$ {newTot.toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="p-5 border-t bg-gray-50 flex gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => handleRequestDeleteOrder([editingOrder.id], `o pedido #${editingOrder.displayId || String(editingOrder.id).slice(-4)}`)}
                disabled={isSavingOrderEdit}
                className="px-4 py-3.5 bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center gap-1.5 transition-colors"
              >
                <Trash2 size={15} /> Excluir
              </button>
              <button
                type="button"
                onClick={() => { setEditingOrder(null); setEditingManagerAuthorized(false); }}
                disabled={isSavingOrderEdit}
                className="px-4 py-3.5 bg-white border border-gray-200 text-gray-600 hover:bg-gray-100 rounded-2xl font-black text-xs uppercase tracking-wider transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveOrderEditClick}
                disabled={isSavingOrderEdit}
                className="flex-1 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
              >
                {isSavingOrderEdit ? <Loader2 size={16} className="animate-spin" /> : (hasEditItemRemovalOrReduction && !isGerente && !editingManagerAuthorized && !settings.canWaitstaffCancelItems ? <Lock size={15} /> : <Save size={15} />)}
                Salvar Alterações
              </button>
            </div>
          </div>
        </div>
      )}

      {editComplementsProduct && (
        <ComplementsModal
          product={editComplementsProduct.product}
          quantity={editComplementsProduct.quantity}
          selectedComplements={editComplementsProduct.selectedComplements}
          onClose={() => setEditComplementsProduct(null)}
          onQuantityChange={(q) => setEditComplementsProduct(prev => prev ? { ...prev, quantity: q } : prev)}
          onToggleComplement={handleToggleEditComplement}
          onConfirm={handleConfirmEditComplements}
        />
      )}

      {adminUser && (
        <ManagerPasswordModal
          isOpen={managerModal.isOpen}
          onClose={() => setManagerModal(prev => ({ ...prev, isOpen: false }))}
          storeId={adminUser.store_id}
          title={managerModal.title}
          actionDescription={managerModal.actionDescription}
          onSuccess={managerModal.onSuccess}
        />
      )}
    </div>
  );
};

export default AttendantPanel;
