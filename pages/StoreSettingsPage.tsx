
import React, { useRef, useState, useEffect } from 'react';
import { StoreSettings, Product } from '../types';
import { Switch } from '../components/Switch';
import { supabase } from '../lib/supabase';
import { lookupCep } from '../lib/deliveryFee';
import { compressImageFile } from '../lib/imageUtils';
import { formatCnpjMask, isValidCnpj } from '../lib/fiscal';
import { 
  Save, 
  ImageIcon, 
  Palette, 
  Camera, 
  Database, 
  Globe,
  Store,
  Truck,
  UtensilsCrossed,
  ShoppingBag,
  CheckCircle2,
  Loader2,
  ExternalLink,
  MapPin,
  Phone,
  Ticket,
  Percent,
  Search,
  Check,
  Download,
  Upload,
  AlertTriangle,
  Power,
  Layers,
  LayoutGrid,
  Utensils,
  ChefHat,
  Tv,
  Printer,
  Settings,
  Tag,
  Clock,
  CreditCard,
  Trash2,
  Gift,
  X 
} from 'lucide-react';

interface Props {
  settings: StoreSettings;
  products: Product[];
  onSave: (s: StoreSettings) => Promise<void>;
  storeId?: string;
}

const defaultOperatingHours = {
  0: { isOpen: false, openTime: '08:00', closeTime: '18:00' }, // Domingo
  1: { isOpen: true, openTime: '08:00', closeTime: '18:00' }, // Segunda
  2: { isOpen: true, openTime: '08:00', closeTime: '18:00' }, // Terça
  3: { isOpen: true, openTime: '08:00', closeTime: '18:00' }, // Quarta
  4: { isOpen: true, openTime: '08:00', closeTime: '18:00' }, // Quinta
  5: { isOpen: true, openTime: '08:00', closeTime: '18:00' }, // Sexta
  6: { isOpen: true, openTime: '08:00', closeTime: '12:00' }, // Sábado
};

const dayNames = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

const BANNER_PRESETS = [
  { label: '🍔 Hamburgueria', url: 'https://images.unsplash.com/photo-1550547660-d9450f859349?w=1200&auto=format&fit=crop&q=80' },
  { label: '🍕 Pizzaria', url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=1200&auto=format&fit=crop&q=80' },
  { label: '🍧 Açaí & Sobremesas', url: 'https://images.unsplash.com/photo-1590301157890-4810ed352733?w=1200&auto=format&fit=crop&q=80' },
  { label: '🥩 Churrasco & Carnes', url: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=1200&auto=format&fit=crop&q=80' },
  { label: '🍣 Sushi & Oriental', url: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?w=1200&auto=format&fit=crop&q=80' },
  { label: '☕ Café & Padaria', url: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=1200&auto=format&fit=crop&q=80' },
  { label: '🍹 Bar & Bebidas', url: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=1200&auto=format&fit=crop&q=80' },
  { label: '🍽️ Restaurante Gourmet', url: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=1200&auto=format&fit=crop&q=80' },
];

const StoreSettingsPage: React.FC<Props> = ({ settings, products, onSave, storeId }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const [localSettings, setLocalSettings] = useState<StoreSettings>(settings);
  const [activeTab, setActiveTab] = useState<'geral' | 'canais_pagamentos' | 'regras' | 'visual' | 'dados'>('geral');
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingModule, setIsSavingModule] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [cashbackProductSearch, setCashbackProductSearch] = useState('');
  const lastSavedSettingsRef = useRef<StoreSettings>(settings);

  // States para edição de prêmios da Roleta
  const [editingPrizeId, setEditingPrizeId] = useState<string | null>(null);
  const [isAddingPrize, setIsAddingPrize] = useState(false);
  const [prizeLabel, setPrizeLabel] = useState('');
  const [prizeType, setPrizeType] = useState<'discount' | 'item' | 'try_again'>('try_again');
  const [prizeValue, setPrizeValue] = useState<number>(0);
  const [prizeProductId, setPrizeProductId] = useState<string>('');
  const [prizeProbability, setPrizeProbability] = useState<number>(10);

  const [inactivityDays, setInactivityDays] = useState(90);
  const [analyzedCount, setAnalyzedCount] = useState<number | null>(null);
  const [inactiveCustIds, setInactiveCustIds] = useState<string[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleAnalyzeInactiveCustomers = async () => {
    if (!storeId) return;
    setIsAnalyzing(true);
    setAnalyzedCount(null);
    setInactiveCustIds([]);
    try {
      const cutoffTimestamp = Date.now() - inactivityDays * 24 * 60 * 60 * 1000;

      // 1. Fetch all customers of the store created before cutoff
      const { data: potentialInactive, error: custError } = await supabase
        .from('customers')
        .select('id, name, phone, createdAt')
        .eq('store_id', storeId)
        .lt('createdAt', cutoffTimestamp);

      if (custError) throw custError;

      if (!potentialInactive || potentialInactive.length === 0) {
        setAnalyzedCount(0);
        setInactiveCustIds([]);
        setIsAnalyzing(false);
        return;
      }

      // 2. Fetch active customer ids from orders created after cutoff
      const { data: recentOrders, error: orderError } = await supabase
        .from('orders')
        .select('customerId')
        .eq('store_id', storeId)
        .gt('createdAt', cutoffTimestamp);

      if (orderError) throw orderError;

      const activeIds = new Set(recentOrders?.map(o => o.customerId).filter(Boolean));

      // 3. Filter potential list to exclude those with recent orders
      const inactive = potentialInactive.filter(c => !activeIds.has(c.id));
      
      setAnalyzedCount(inactive.length);
      setInactiveCustIds(inactive.map(c => c.id));
    } catch (error) {
      console.error("Erro ao analisar clientes inativos:", error);
      alert("Falha ao analisar clientes inativos.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDeleteInactiveCustomers = async () => {
    if (inactiveCustIds.length === 0) return;
    if (!window.confirm(`AVISO: Deseja realmente excluir permanentemente ${inactiveCustIds.length} clientes inativos? Esta ação é irreversível e apagará seus cadastros para liberar espaço.`)) {
      return;
    }

    setIsDeleting(true);
    try {
      for (let i = 0; i < inactiveCustIds.length; i += 200) {
        const chunk = inactiveCustIds.slice(i, i + 200);
        const { error } = await supabase
          .from('customers')
          .in('id', chunk)
          .delete();
        if (error) throw error;
      }

      alert(`${inactiveCustIds.length} clientes inativos foram excluídos com sucesso!`);
      setAnalyzedCount(null);
      setInactiveCustIds([]);
    } catch (error: any) {
      console.error("Erro ao excluir clientes:", error);
      alert("Falha ao excluir clientes inativos: " + error.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const allPaymentMethods = [
    { id: 'PIX', label: 'PIX' },
    { id: 'CARTAO', label: 'Cartão' },
    { id: 'DINHEIRO', label: 'Dinheiro' },
    { id: 'ONLINE', label: 'Pagamento Online' },
    { id: 'A_PAGAR', label: 'Pagar na Entrega' },
    { id: 'DEBITO', label: 'Débito' }
  ];

  useEffect(() => {
    const prevExternal = lastSavedSettingsRef.current;
    lastSavedSettingsRef.current = settings;
    setLocalSettings(prevLocal => {
      const onlyShiftOpenChanged =
        prevExternal.isStoreOpen !== settings.isStoreOpen &&
        JSON.stringify({ ...prevExternal, isStoreOpen: settings.isStoreOpen }) === JSON.stringify(settings);
      if (onlyShiftOpenChanged) {
        return { ...prevLocal, isStoreOpen: settings.isStoreOpen };
      }
      return settings;
    });
  }, [settings]);

  const handleCepLookup = async (cepValue: string) => {
    const clean = cepValue.replace(/\D/g, '');
    if (clean.length === 8) {
      const data = await lookupCep(clean);
      if (data) {
        const formattedCep = `${clean.slice(0, 5)}-${clean.slice(5)}`;
        const fullAddr = `${data.street || ''}, ${data.neighborhood || ''} - ${data.city || ''}/${data.state || ''} (CEP: ${formattedCep})`;
        setLocalSettings(prev => ({
          ...prev,
          cep: formattedCep,
          address: prev.address ? prev.address : fullAddr
        }));
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) { 
      alert("A imagem é muito grande. Escolha uma imagem de até 1MB.");
      return;
    }
    try {
      const base64String = await compressImageFile(file, { maxWidth: 400, maxHeight: 400, quality: 0.7 });
      setLocalSettings(prev => ({ ...prev, logoUrl: base64String }));
    } catch (err) {
      console.error('Erro ao comprimir logo:', err);
    }
  };

  const handleBannerFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { 
      alert("A imagem da capa é muito grande. Escolha uma imagem de até 2MB.");
      return;
    }
    try {
      const base64String = await compressImageFile(file, { maxWidth: 1200, maxHeight: 600, quality: 0.8 });
      setLocalSettings(prev => ({ ...prev, bannerUrl: base64String }));
    } catch (err) {
      console.error('Erro ao comprimir banner:', err);
    }
  };

  const handleStartAddPrize = () => {
    setEditingPrizeId(null);
    setPrizeLabel('');
    setPrizeType('item');
    setPrizeValue(0);
    setPrizeProductId('');
    setPrizeProbability(10);
    setIsAddingPrize(true);
  };

  const handleStartEditPrize = (prize: any) => {
    setEditingPrizeId(prize.id);
    setPrizeLabel(prize.label);
    setPrizeType(prize.type);
    setPrizeValue(prize.value || 0);
    setPrizeProductId(prize.productId || '');
    setPrizeProbability(prize.probability || 0);
    setIsAddingPrize(false);
  };

  const handleCancelPrizeEdit = () => {
    setEditingPrizeId(null);
    setIsAddingPrize(false);
  };

  const handleSavePrize = () => {
    if (!prizeLabel.trim()) {
      alert("Por favor, digite o nome do prêmio.");
      return;
    }
    if (prizeType === 'discount' && (!Number(prizeValue) || Number(prizeValue) <= 0)) {
      alert("Por favor, informe uma porcentagem de desconto maior que zero.");
      return;
    }
    if (prizeType === 'item' && !prizeProductId) {
      alert("Por favor, selecione o produto grátis vinculado a este brinde para que ele seja adicionado ao pedido e impresso no cupom.");
      return;
    }
    if (prizeProbability <= 0 || prizeProbability > 100) {
      alert("A probabilidade deve ser entre 1% e 100%.");
      return;
    }

    const currentPrizes = localSettings.roulettePrizes || [
      { id: '1', label: '5% de Desconto', type: 'discount', value: 5, probability: 30 },
      { id: '2', label: '10% de Desconto', type: 'discount', value: 10, probability: 10 },
      { id: '3', label: 'Tente Novamente 🍀', type: 'try_again', value: 0, probability: 50 },
      { id: '4', label: 'Brinde da Loja! 🎁', type: 'try_again', value: 0, probability: 10 },
    ];

    let newPrizes;
    if (editingPrizeId) {
      newPrizes = currentPrizes.map(p => p.id === editingPrizeId ? {
        id: p.id,
        label: prizeLabel,
        type: prizeType,
        value: prizeType === 'discount' ? Number(prizeValue) : 0,
        productId: prizeType === 'item' ? prizeProductId : undefined,
        probability: Number(prizeProbability)
      } : p);
    } else {
      newPrizes = [...currentPrizes, {
        id: Math.random().toString(36).substring(2, 9),
        label: prizeLabel,
        type: prizeType,
        value: prizeType === 'discount' ? Number(prizeValue) : 0,
        productId: prizeType === 'item' ? prizeProductId : undefined,
        probability: Number(prizeProbability)
      }];
    }

    setLocalSettings({ ...localSettings, roulettePrizes: newPrizes });
    setEditingPrizeId(null);
    setIsAddingPrize(false);
  };

  const handleDeletePrize = (id: string) => {
    const currentPrizes = localSettings.roulettePrizes || [
      { id: '1', label: '5% de Desconto', type: 'discount', value: 5, probability: 30 },
      { id: '2', label: '10% de Desconto', type: 'discount', value: 10, probability: 10 },
      { id: '3', label: 'Tente Novamente 🍀', type: 'try_again', value: 0, probability: 50 },
      { id: '4', label: 'Brinde da Loja! 🎁', type: 'try_again', value: 0, probability: 10 },
    ];
    const newPrizes = currentPrizes.filter(p => p.id !== id);
    setLocalSettings({ ...localSettings, roulettePrizes: newPrizes });
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await onSave(localSettings);
      lastSavedSettingsRef.current = localSettings;
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 3000);
    } catch (error) {
      console.error("Erro ao salvar configurações:", error);
      alert("Erro ao salvar as configurações.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleModule = async (patch: Partial<StoreSettings>) => {
    const previous = localSettings;
    const next = { ...localSettings, ...patch };
    setLocalSettings(next);
    if (isSavingModule || isSaving) return;
    setIsSavingModule(true);
    try {
      await onSave(next);
      lastSavedSettingsRef.current = next;
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 2500);
    } catch (error) {
      console.error("Erro ao atualizar módulo:", error);
      setLocalSettings(previous);
      alert("Erro ao salvar alteração do módulo. Tente novamente.");
    } finally {
      setIsSavingModule(false);
    }
  };

  const handleBackup = async () => {
    if (!window.confirm("Deseja gerar um backup completo dos dados do sistema?")) return;
    setIsExporting(true);
    try {
      const { data, error } = await (supabase as any).backupDatabase(storeId); 
      if (error) throw error;

      const blob = new Blob([data], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `DevARO_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("Erro no backup:", error);
      alert("Falha ao gerar backup.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!window.confirm("AVISO CRÍTICO: Restaurar dados irá sobrescrever informações atuais. Deseja continuar?")) {
      e.target.value = '';
      return;
    }

    setIsImporting(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const jsonString = event.target?.result as string;
        const { success, error } = await (supabase as any).restoreDatabase(jsonString, storeId);
        
        if (error) throw error;
        
        alert("Restauração concluída com sucesso! O sistema será reiniciado.");
        window.location.reload();
      } catch (error: any) {
        console.error("Erro na restauração:", error);
        alert("Erro ao importar dados: " + error.message);
      } finally {
        setIsImporting(false);
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  };

  const handleConnectUsbPrinter = async () => {
    try {
      const device = await (navigator as any).usb.requestDevice({ filters: [] });
      if (device) {
        setLocalSettings(prev => ({
          ...prev,
          usbPrinterVendorId: device.vendorId,
          usbPrinterProductId: device.productId
        }));
        alert(`Impressora USB conectada: ${device.productName || 'Dispositivo Desconhecido'}`);
      }
    } catch (error: any) {
      console.error("Erro ao conectar impressora USB:", error);
      alert("Não foi possível conectar a impressora USB. Verifique se ela está ligada e conectada.");
    }
  };

  const toggleProductSelection = (productId: string) => {
    const current = localSettings.applicableProductIds || [];
    if (current.includes(productId)) {
        setLocalSettings({...localSettings, applicableProductIds: current.filter(id => id !== productId)});
    } else {
        setLocalSettings({...localSettings, applicableProductIds: [...current, productId]});
    }
  };

  const toggleCashbackProductSelection = (productId: string) => {
    const current = localSettings.cashbackProductIds || [];
    if (current.includes(productId)) {
        setLocalSettings({...localSettings, cashbackProductIds: current.filter(id => id !== productId)});
    } else {
        setLocalSettings({...localSettings, cashbackProductIds: [...current, productId]});
    }
  };

  const filteredProducts = products.filter(p => p.name.toLowerCase().includes(productSearch.toLowerCase()));
  const filteredCashbackProducts = products.filter(p => p.name.toLowerCase().includes(cashbackProductSearch.toLowerCase()));

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12 text-slate-900">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Ajustes da Loja</h1>
          <p className="text-slate-500 text-sm mt-0.5">Identidade visual, horários, canais de venda, pagamentos e impressão.</p>
        </div>
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white px-5 py-2.5 rounded-lg font-medium text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 shrink-0"
        >
          {isSaving ? <Loader2 className="animate-spin" size={17} /> : <Save size={17} />}
          {isSaving ? "Salvando..." : "Salvar alterações"}
        </button>
      </div>

      {showSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl flex items-center gap-2.5 text-sm font-medium">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span>Alterações salvas com sucesso.</span>
        </div>
      )}

      {/* Abas de Navegação */}
      <div className="flex border-b border-slate-200 overflow-x-auto no-scrollbar gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('geral')}
          className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors whitespace-nowrap ${
            activeTab === 'geral'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Store size={16} />
          Geral
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('canais_pagamentos')}
          className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors whitespace-nowrap ${
            activeTab === 'canais_pagamentos'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <CreditCard size={16} />
          Canais e pagamentos
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('regras')}
          className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors whitespace-nowrap ${
            activeTab === 'regras'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Ticket size={16} />
          Regras e promoções
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('visual')}
          className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors whitespace-nowrap ${
            activeTab === 'visual'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Palette size={16} />
          Visual e impressão
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dados')}
          className={`min-h-[44px] flex items-center gap-2 px-4 py-2.5 border-b-2 font-medium text-sm transition-colors whitespace-nowrap ${
            activeTab === 'dados'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Database size={16} />
          Segurança e backups
        </button>
      </div>

      <div className="space-y-6">
        {/* ABA 1: GERAL & FUNCIONAMENTO */}
        {activeTab === 'geral' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
          <section className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200">
            <h2 className="text-xs font-semibold text-slate-500 mb-5 flex items-center gap-2">
              <MapPin size={15} /> Contato e localização
            </h2>
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">Nome da Loja</label>
                <div className="relative">
                  <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300" size={18} />
                  <input type="text" value={localSettings.storeName} onChange={(e) => setLocalSettings({...localSettings, storeName: e.target.value})} className="w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none" />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">CNPJ (numérico ou alfanumérico)</label>
                <div className="relative">
                  <Store className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300" size={18} />
                  <input
                    type="text"
                    maxLength={18}
                    placeholder="00.000.000/0000-00 ou AB.1C2.3D4/5E6F-90"
                    value={localSettings.cnpj || ''}
                    onChange={(e) => setLocalSettings({ ...localSettings, cnpj: formatCnpjMask(e.target.value) })}
                    className={`w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border outline-none font-mono uppercase ${localSettings.cnpj && !isValidCnpj(localSettings.cnpj) ? 'border-red-300 focus:border-red-500' : 'border-gray-100'}`}
                  />
                </div>
                {localSettings.cnpj && !isValidCnpj(localSettings.cnpj) && (
                  <p className="text-[11px] text-red-600 ml-2">
                    CNPJ inválido. Informe 14 caracteres válidos (letras A-Z e números nas 12 primeiras posições, e 2 dígitos finais verificadores).
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">CEP (Busca Automática)</label>
                <div className="relative">
                  <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300" size={18} />
                  <input 
                    type="text" 
                    placeholder="00000-000" 
                    maxLength={9}
                    value={localSettings.cep || ''} 
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalSettings({...localSettings, cep: val});
                      handleCepLookup(val);
                    }} 
                    className="w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none" 
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">Endereço Completo</label>
                <div className="relative">
                  <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300" size={18} />
                  <input type="text" placeholder="Rua, Número, Bairro, Cidade..." value={localSettings.address || ''} onChange={(e) => setLocalSettings({...localSettings, address: e.target.value})} className="w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none" />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">WhatsApp (Com DDD)</label>
                <div className="relative">
                  <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-300" size={18} />
                  <input type="text" placeholder="Ex: 5511999999999" value={localSettings.whatsapp || ''} onChange={(e) => setLocalSettings({...localSettings, whatsapp: e.target.value})} className="w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none" />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">Horário de Funcionamento (Texto Livre)</label>
                <div className="relative">
                  <Clock className="absolute left-4 top-4 text-gray-300" size={18} />
                  <textarea placeholder="Ex: Seg a Sex: 08:00 às 18:00&#10;Sáb: 08:00 às 12:00" value={localSettings.businessHours || ''} onChange={(e) => setLocalSettings({...localSettings, businessHours: e.target.value})} className="w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none resize-none min-h-[100px]" />
                </div>
              </div>

              <div className="space-y-4 pt-4 border-t border-gray-100">
                <div className="flex items-center justify-between p-4 bg-purple-50 border border-purple-100 rounded-2xl">
                  <div>
                    <h3 className="text-xs font-bold text-purple-900">Automação de Turnos</h3>
                    <p className="text-[10px] text-purple-700">Abre e fecha a loja e o cardápio automaticamente nos horários abaixo.</p>
                  </div>
                  <Switch 
                    checked={localSettings.shiftAutomation ?? false} 
                    onChange={(v) => setLocalSettings({...localSettings, shiftAutomation: v})} 
                  />
                </div>

                {localSettings.shiftAutomation && (
                  <div className="space-y-2 p-4 bg-gray-50 border border-gray-100 rounded-2xl">
                    <p className="text-[10px] font-bold text-gray-500 uppercase mb-3">Definir Horários (Dia a Dia)</p>
                    {dayNames.map((name, idx) => {
                      const dayConfig = (localSettings.operatingHours && localSettings.operatingHours[idx]) || defaultOperatingHours[idx as keyof typeof defaultOperatingHours];
                      return (
                        <div key={idx} className="flex flex-col gap-3 bg-white p-3 rounded-xl border border-gray-200">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <Switch 
                                checked={dayConfig.isOpen} 
                                onChange={(v) => {
                                  const curr = localSettings.operatingHours || defaultOperatingHours;
                                  setLocalSettings({...localSettings, operatingHours: { ...curr, [idx]: { ...dayConfig, isOpen: v } }});
                                }} 
                              />
                              <span className={`text-xs font-bold ${dayConfig.isOpen ? 'text-gray-800' : 'text-gray-400 line-through'}`}>{name}</span>
                            </div>
                          </div>
                          <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">
                            <input 
                              type="time" 
                              value={dayConfig.openTime}
                              disabled={!dayConfig.isOpen}
                              onChange={(e) => {
                                const curr = localSettings.operatingHours || defaultOperatingHours;
                                setLocalSettings({...localSettings, operatingHours: { ...curr, [idx]: { ...dayConfig, openTime: e.target.value } }});
                              }}
                              className="w-full min-w-0 px-2 py-2 text-xs bg-gray-50 border border-gray-200 rounded-lg disabled:opacity-50 outline-none focus:border-purple-400 text-center"
                            />
                            <span className="text-gray-400 text-[10px] uppercase font-bold text-center">às</span>
                            <input 
                              type="time" 
                              value={dayConfig.closeTime}
                              disabled={!dayConfig.isOpen}
                              onChange={(e) => {
                                const curr = localSettings.operatingHours || defaultOperatingHours;
                                setLocalSettings({...localSettings, operatingHours: { ...curr, [idx]: { ...dayConfig, closeTime: e.target.value } }});
                              }}
                              className="w-full min-w-0 px-2 py-2 text-xs bg-gray-50 border border-gray-200 rounded-lg disabled:opacity-50 outline-none focus:border-purple-400 text-center"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 flex flex-col items-center">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
              <Power size={16} /> Operação
            </h2>
            <div className={`p-4 rounded-2xl border-2 transition-all w-full flex items-center justify-between ${localSettings.isStoreOpen ? 'border-green-100 bg-green-50/50' : 'border-red-100 bg-red-50/50'}`}>
              <span className={`text-sm font-bold ${localSettings.isStoreOpen ? 'text-green-700' : 'text-red-700'}`}>
                {localSettings.shiftAutomation ? 'AUTOMAÇÃO ATIVA' : (localSettings.isStoreOpen ? 'LOJA ABERTA' : 'LOJA FECHADA')}
              </span>
              {!localSettings.shiftAutomation && (
                <Switch checked={localSettings.isStoreOpen ?? true} onChange={(v) => setLocalSettings({...localSettings, isStoreOpen: v})} />
              )}
            </div>

            <div className="w-full mt-6 space-y-3 pt-6 border-t border-gray-100">
                <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest text-center mb-2">Módulos do Sistema</p>
                <div className="flex flex-col gap-2 p-3 bg-gray-50 rounded-xl">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Utensils size={16} className="text-orange-500" />
                            <div>
                              <span className="text-xs font-bold text-gray-600 block">Módulo Mesas</span>
                              <span className="text-[10px] text-gray-400 block">
                                {localSettings.isTableOrderActive !== false ? 'Visível no Atendimento, PDV e Cardápio' : 'Desativado (oculto em todo o app)'}
                              </span>
                            </div>
                        </div>
                        <Switch checked={localSettings.isTableOrderActive !== false} onChange={(v) => handleToggleModule({ isTableOrderActive: v })} />
                    </div>
                    {localSettings.isTableOrderActive !== false && (
                        <div className="flex items-center justify-between mt-2 pt-2 border-t border-gray-200">
                            <span className="text-xs text-gray-500">Quantidade de Mesas</span>
                            <input
                                type="number"
                                min="1"
                                max="1000"
                                value={localSettings.tableCount || 30}
                                onChange={(e) => setLocalSettings({...localSettings, tableCount: Number(e.target.value)})}
                                className="w-20 px-3 py-1 bg-white border border-gray-200 rounded-lg text-xs font-bold text-center outline-none focus:border-orange-500"
                            />
                        </div>
                    )}
                </div>
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                    <div className="flex items-center gap-2">
                        <Tag size={16} className="text-purple-500" />
                        <div>
                          <span className="text-xs font-bold text-gray-600 block">Módulo Comandas</span>
                          <span className="text-[10px] text-gray-400 block">
                            {localSettings.isCommandOrderActive !== false ? 'Visível no Atendimento, PDV e Cardápio' : 'Desativado (oculto em todo o app)'}
                          </span>
                        </div>
                    </div>
                    <Switch checked={localSettings.isCommandOrderActive !== false} onChange={(v) => handleToggleModule({ isCommandOrderActive: v })} />
                </div>
            </div>

            <div className="w-full mt-6 space-y-3 pt-6 border-t border-gray-100">
                <p className="text-[10px] font-black uppercase text-gray-400 tracking-widest text-center mb-2">Canais de Venda (Menu Digital)</p>
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                    <div className="flex items-center gap-2">
                        <ShoppingBag size={16} className="text-blue-500" />
                        <span className="text-xs font-bold text-gray-600">Pedidos Retirada / Viagem</span>
                    </div>
                    <Switch checked={localSettings.isCounterPickupActive} onChange={(v) => setLocalSettings({...localSettings, isCounterPickupActive: v})} />
                </div>
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                    <div className="flex items-center gap-2">
                        <Truck size={16} className="text-green-500" />
                        <span className="text-xs font-bold text-gray-600">Pedidos Entrega</span>
                    </div>
                    <Switch checked={localSettings.isDeliveryActive} onChange={(v) => setLocalSettings({...localSettings, isDeliveryActive: v})} />
                </div>
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                    <div className="flex items-center gap-2">
                        <Clock size={16} className="text-indigo-500" />
                        <span className="text-xs font-bold text-gray-600">Permitir Agendamento de Pedidos</span>
                    </div>
                    <Switch checked={localSettings.allowSchedulingWhenClosed ?? false} onChange={(v) => setLocalSettings({...localSettings, allowSchedulingWhenClosed: v})} />
                </div>
                {localSettings.isDeliveryActive && (
                  <div className="p-3 bg-gray-50 rounded-xl space-y-1 mt-3">
                    <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Pedido Mínimo Entrega (R$)</label>
                    <input 
                      type="text" 
                      inputMode="decimal"
                      placeholder="0.00" 
                      value={localSettings.minDeliveryOrderValue === 0 ? '' : (localSettings.minDeliveryOrderValue || '')} 
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                        if (!isNaN(val)) setLocalSettings({...localSettings, minDeliveryOrderValue: val});
                      }} 
                      className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                    />
                  </div>
                )}
                <div className="p-3 bg-indigo-50/60 border border-indigo-100 rounded-xl space-y-1.5 mt-3">
                  <label className="text-[10px] font-bold text-indigo-900 uppercase ml-1">Quantidade Mínima Geral p/ Liberar Venda (Unid.)</label>
                  <input 
                    type="number" 
                    min="0"
                    step="1"
                    placeholder="Ex: 6 (0 ou vazio = sem mínimo geral)" 
                    value={!localSettings.minOrderQuantity ? '' : localSettings.minOrderQuantity} 
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      const val = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value) || 0);
                      setLocalSettings({...localSettings, minOrderQuantity: val});
                    }} 
                    className="w-full px-3 py-2 bg-white rounded-lg border border-indigo-200 outline-none text-sm font-bold text-indigo-900" 
                  />
                  <p className="text-[10px] text-indigo-600 leading-tight ml-1">
                    Libera o botão Finalizar Venda somente quando a soma de itens atingir esta quantidade (ou configure por produto na aba Cardápio).
                  </p>
                </div>
            </div>
          </section>
        </div>
      )}

      {/* ABA 2: CANAIS & PAGAMENTOS */}
      {activeTab === 'canais_pagamentos' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 flex flex-col">
              <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center justify-center gap-2">
                  <CreditCard size={18} /> Meios de Pagamento
              </h2>
              <p className="text-[10px] uppercase text-gray-400 text-center mb-4">No Menu Digital</p>
              <div className="flex flex-col gap-2">
                  {allPaymentMethods.map(method => (
                      <div key={method.id} className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-100">
                          <span className="text-xs font-bold text-gray-600">{method.label}</span>
                          <Switch 
                              checked={localSettings.digitalMenuPaymentMethods ? localSettings.digitalMenuPaymentMethods.includes(method.id as any) : true} 
                              onChange={(checked) => {
                                  const current = localSettings.digitalMenuPaymentMethods || ['PIX', 'CARTAO', 'DINHEIRO', 'ONLINE', 'A_PAGAR', 'DEBITO'];
                                  let next;
                                  if (checked) {
                                      next = [...current, method.id];
                                  } else {
                                      next = current.filter(m => m !== method.id);
                                  }
                                  setLocalSettings({...localSettings, digitalMenuPaymentMethods: next as any});
                              }} 
                          />
                      </div>
                  ))}
              </div>
          </section>

          {/* SEÇÃO TAXAS DE PAGAMENTO NO LOCAL (DÉBITO & CRÉDITO PARCELADO) */}
          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 flex flex-col">
              <div className="flex justify-between items-center mb-4">
                  <div className="flex items-center gap-2">
                      <CreditCard className="text-blue-600" size={20} />
                      <div>
                          <h2 className="text-sm font-bold uppercase tracking-wider text-gray-800">
                              Taxas de Cartão no Pagamento Local
                          </h2>
                          <p className="text-[10px] text-gray-500">
                              Acrescentar taxas de maquininha (Débito e Crédito Parcelado) no PDV, Vendedor e Cardápios
                          </p>
                      </div>
                  </div>
                  <Switch 
                      checked={localSettings.applyCardFeesOnLocalPayment === true}
                      onChange={(checked) => setLocalSettings({...localSettings, applyCardFeesOnLocalPayment: checked})}
                  />
              </div>

              {localSettings.applyCardFeesOnLocalPayment && (
                  <div className="space-y-5 pt-3 border-t border-gray-100">
                      {/* TAXA DE DÉBITO */}
                      <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                              <span className="text-xs font-bold text-blue-900 block">Taxa de Débito (%)</span>
                              <span className="text-[10px] text-blue-600">Acréscimo percentual cobrado nas vendas em cartão de débito</span>
                          </div>
                          <div className="flex items-center gap-2">
                              <input 
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  max="100"
                                  placeholder="0.00"
                                  value={localSettings.debitFeePercent !== undefined ? localSettings.debitFeePercent : ''}
                                  onChange={(e) => setLocalSettings({...localSettings, debitFeePercent: e.target.value === '' ? 0 : Number(e.target.value)})}
                                  className="w-24 px-3 py-2 bg-white rounded-lg border border-blue-200 outline-none text-sm font-bold text-right"
                              />
                              <span className="text-xs font-bold text-blue-900">%</span>
                          </div>
                      </div>

                      {/* LIMITE DE PARCELAS */}
                      <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl border border-gray-100">
                          <div>
                              <span className="text-xs font-bold text-gray-700 block">Parcelamento Máximo no Crédito</span>
                              <span className="text-[10px] text-gray-400">Quantidade máxima de parcelas disponíveis</span>
                          </div>
                          <select 
                              value={localSettings.maxCreditInstallments || 12}
                              onChange={(e) => setLocalSettings({...localSettings, maxCreditInstallments: Number(e.target.value)})}
                              className="px-3 py-2 bg-white rounded-lg border border-gray-200 font-bold text-xs outline-none"
                          >
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(n => (
                                  <option key={n} value={n}>Até {n}x {n === 1 ? '(Apenas à vista)' : ''}</option>
                              ))}
                          </select>
                      </div>

                      {/* GRADE DE TAXAS POR PARCELA */}
                      <div>
                          <div className="flex justify-between items-center mb-2">
                              <span className="text-xs font-bold text-gray-700 uppercase tracking-wide">
                                  Taxas de Crédito por Parcela (%)
                              </span>
                              <button 
                                  type="button"
                                  onClick={() => {
                                      const defaultRates: Record<string, number> = {
                                          '1': 2.99, '2': 3.99, '3': 4.49, '4': 4.99,
                                          '5': 5.49, '6': 5.99, '7': 6.99, '8': 7.49,
                                          '9': 7.99, '10': 8.49, '11': 8.99, '12': 9.49
                                      };
                                      setLocalSettings({...localSettings, creditInstallmentFees: defaultRates, debitFeePercent: 1.99});
                                  }}
                                  className="text-[10px] font-bold text-blue-600 hover:text-blue-800 underline"
                              >
                                  Preencher Sugestão Padrão
                              </button>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {Array.from({ length: localSettings.maxCreditInstallments || 12 }, (_, i) => i + 1).map(n => {
                                  const key = String(n);
                                  const fee = (localSettings.creditInstallmentFees && localSettings.creditInstallmentFees[key] !== undefined) 
                                      ? localSettings.creditInstallmentFees[key] 
                                      : (n === 1 ? 2.99 : +(2.99 + (n - 1) * 0.6).toFixed(2));
                                  return (
                                      <div key={n} className="flex items-center justify-between p-2.5 bg-gray-50 rounded-xl border border-gray-100">
                                          <span className="text-xs font-bold text-gray-700">{n}x {n === 1 ? '(à vista)' : ''}</span>
                                          <div className="flex items-center gap-1">
                                              <input 
                                                  type="number"
                                                  step="0.01"
                                                  min="0"
                                                  max="100"
                                                  value={fee}
                                                  onChange={(e) => {
                                                      const val = e.target.value === '' ? 0 : Number(e.target.value);
                                                      const updated = { ...(localSettings.creditInstallmentFees || {}) };
                                                      updated[key] = val;
                                                      setLocalSettings({...localSettings, creditInstallmentFees: updated});
                                                  }}
                                                  className="w-16 px-2 py-1 bg-white rounded border border-gray-200 text-xs font-bold text-right outline-none"
                                              />
                                              <span className="text-[10px] text-gray-500 font-bold">%</span>
                                          </div>
                                      </div>
                                  );
                              })}
                          </div>
                      </div>
                  </div>
              )}
          </section>

          {localSettings.isDeliveryActive && (
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
              <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
                  <Truck size={18} /> Taxa de Entrega
              </h2>
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-gray-700">Por Distância</span>
                    <span className="text-[10px] text-gray-400">Calculada via GPS Mapeado.</span>
                  </div>
                  <Switch 
                    checked={localSettings.isDeliveryFeeActive === true} 
                    onChange={(checked) => setLocalSettings({...localSettings, isDeliveryFeeActive: checked})} 
                  />
                </div>

                {localSettings.isDeliveryFeeActive && (
                  <div className="space-y-4 p-4 bg-gray-50 rounded-xl border border-gray-100">
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Tolerância Entrega Grátis (KM)</label>
                      <input 
                        type="text" 
                        inputMode="numeric"
                        placeholder="Ex: 2" 
                        value={localSettings.freeDeliveryToleranceKm === 0 ? '' : (localSettings.freeDeliveryToleranceKm || '')} 
                        onChange={(e) => {
                          const val = e.target.value === '' ? 0 : parseInt(e.target.value);
                          if (!isNaN(val)) setLocalSettings({...localSettings, freeDeliveryToleranceKm: val});
                        }} 
                        className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Taxa Adicional de Retorno (%)</label>
                      <input 
                        type="text" 
                        inputMode="numeric"
                        placeholder="Ex: 50" 
                        value={localSettings.returnFeePercent === 0 ? '' : (localSettings.returnFeePercent || '')} 
                        onChange={(e) => {
                          const val = e.target.value === '' ? 0 : parseInt(e.target.value);
                          if (!isNaN(val)) setLocalSettings({...localSettings, returnFeePercent: val});
                        }} 
                        className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between items-center">
                        <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Regras de Taxa</label>
                        <button 
                          onClick={() => {
                            const rules = localSettings.deliveryFeeRules || [];
                            setLocalSettings({...localSettings, deliveryFeeRules: [...rules, { upToKm: 5, fee: 5 }]});
                          }}
                          className="text-[10px] bg-blue-100 text-blue-600 px-2 py-1 rounded-md font-bold uppercase"
                        >
                          + Adicionar Regra
                        </button>
                      </div>
                      
                      {(localSettings.deliveryFeeRules || []).map((rule, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <div className="flex-1">
                            <span className="text-[10px] text-gray-400 block ml-1">Até (KM)</span>
                            <input 
                              type="text" 
                              inputMode="numeric"
                              value={rule.upToKm === 0 ? '' : rule.upToKm} 
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => {
                                const val = e.target.value === '' ? 0 : parseInt(e.target.value);
                                if (!isNaN(val)) {
                                  const newRules = [...(localSettings.deliveryFeeRules || [])];
                                  newRules[idx].upToKm = val;
                                  setLocalSettings({...localSettings, deliveryFeeRules: newRules});
                                }
                              }}
                              className="w-full px-2 py-1.5 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                            />
                          </div>
                          <div className="flex-1">
                            <span className="text-[10px] text-gray-400 block ml-1">Valor (R$)</span>
                            <input 
                              type="text" 
                              inputMode="decimal"
                              value={rule.fee === 0 ? '' : rule.fee} 
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => {
                                const val = e.target.value === '' ? 0 : parseFloat(e.target.value);
                                if (!isNaN(val)) {
                                  const newRules = [...(localSettings.deliveryFeeRules || [])];
                                  newRules[idx].fee = val;
                                  setLocalSettings({...localSettings, deliveryFeeRules: newRules});
                                }
                              }}
                              className="w-full px-2 py-1.5 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                            />
                          </div>
                          <button 
                            onClick={() => {
                              const newRules = [...(localSettings.deliveryFeeRules || [])];
                              newRules.splice(idx, 1);
                              setLocalSettings({...localSettings, deliveryFeeRules: newRules});
                            }}
                            className="mt-4 p-1.5 text-red-500 hover:bg-red-50 rounded-lg"
                          >
                            <AlertTriangle size={16} />
                          </button>
                        </div>
                      ))}
                      {(!localSettings.deliveryFeeRules || localSettings.deliveryFeeRules.length === 0) && (
                        <p className="text-xs text-gray-400 text-center py-2">Nenhuma regra definida. A taxa será 0.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ABA 3: REGRAS & PROMOÇÕES */}
      {activeTab === 'regras' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">

          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
              <Settings size={16} /> Regras de Negócio
            </h2>
            <div className="space-y-4">
              <div className="p-4 bg-indigo-50/60 border border-indigo-100 rounded-2xl space-y-3">
                <div>
                  <span className="text-sm font-bold text-indigo-900 block">Venda em Quantidades (Atacado / Lote Mínimo)</span>
                  <span className="text-[10px] text-indigo-600 block mt-0.5">
                    Defina uma quantidade mínima geral de produtos para liberar o botão Finalizar Venda, ou configure individualmente no cadastro de cada produto (menu Cardápio).
                  </span>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-indigo-800 uppercase ml-1">Quantidade Mínima Geral no Pedido (Unid.)</label>
                  <input 
                    type="number" 
                    min="0"
                    step="1"
                    placeholder="Ex: 6 (Deixe vazio se usar apenas mínimo por produto)" 
                    value={!localSettings.minOrderQuantity ? '' : localSettings.minOrderQuantity} 
                    onChange={(e) => {
                      const val = e.target.value === '' ? 0 : Math.max(0, parseInt(e.target.value) || 0);
                      setLocalSettings({...localSettings, minOrderQuantity: val});
                    }} 
                    className="w-full px-3 py-2 bg-white rounded-lg border border-indigo-200 outline-none text-sm font-bold text-indigo-900" 
                  />
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-indigo-100">
                  <div className="flex flex-col pr-2">
                    <span className="text-xs font-bold text-indigo-900">Bloquear "Finalizar Venda" também no PDV</span>
                    <span className="text-[10px] text-indigo-600">Exige atingir a quantidade mínima definida (do produto ou da loja) para liberar o botão Finalizar Venda no caixa.</span>
                  </div>
                  <Switch 
                    checked={localSettings.enforceMinQuantityInPos !== false} 
                    onChange={(checked) => setLocalSettings({...localSettings, enforceMinQuantityInPos: checked})} 
                  />
                </div>
              </div>

              <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-gray-700">Programa de Cashback</span>
                  <span className="text-[10px] text-gray-400">Ativa o acúmulo de cashback para clientes no PDV.</span>
                </div>
                <Switch 
                  checked={localSettings.isCashbackActive === true} 
                  onChange={(checked) => setLocalSettings({...localSettings, isCashbackActive: checked})} 
                />
              </div>
              {localSettings.isCashbackActive && (
                <div className="space-y-3">
                  <div className="p-3 bg-gray-50 rounded-xl space-y-1">
                    <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Porcentagem de Cashback (%)</label>
                    <input 
                      type="number" 
                      placeholder="5" 
                      value={localSettings.cashbackPercentage || ''} 
                      onChange={(e) => setLocalSettings({...localSettings, cashbackPercentage: Number(e.target.value)})} 
                      className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                    />
                  </div>
                  <div className="p-3 bg-gray-50 rounded-xl space-y-1">
                    <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Valor Mínimo para Usar Cashback (R$)</label>
                    <input 
                      type="number" 
                      placeholder="10" 
                      value={localSettings.minCashbackToUse || ''} 
                      onChange={(e) => setLocalSettings({...localSettings, minCashbackToUse: Number(e.target.value)})} 
                      className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                    />
                  </div>
                  
                  <div className="p-3 bg-gray-50 rounded-xl space-y-2">
                    <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Aplicar Cashback em:</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLocalSettings({...localSettings, cashbackScope: 'all'})}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                          (localSettings.cashbackScope || 'all') === 'all'
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                            : 'bg-white border-gray-100 text-gray-600 hover:border-gray-200'
                        }`}
                      >
                        Loja Toda
                      </button>
                      <button
                        type="button"
                        onClick={() => setLocalSettings({...localSettings, cashbackScope: 'selected'})}
                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all ${
                          localSettings.cashbackScope === 'selected'
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-700'
                            : 'bg-white border-gray-100 text-gray-600 hover:border-gray-200'
                        }`}
                      >
                        Produtos Selecionados
                      </button>
                    </div>
                  </div>

                  {localSettings.cashbackScope === 'selected' && (
                    <div className="space-y-3 animate-scale-up border-l-2 border-emerald-500 pl-3">
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
                          <input 
                            type="text" 
                            placeholder="Buscar produtos para cashback..." 
                            value={cashbackProductSearch}
                            onChange={(e) => setCashbackProductSearch(e.target.value)}
                            className="w-full pl-10 pr-4 py-2 bg-white rounded-xl border border-gray-100 outline-none text-xs" 
                          />
                        </div>
                        {localSettings.cashbackProductIds && localSettings.cashbackProductIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setLocalSettings({...localSettings, cashbackProductIds: []})}
                            className="flex items-center gap-1 px-3 bg-red-50 text-red-600 rounded-xl border border-red-100 hover:bg-red-100 transition-colors font-bold text-[10px]"
                            title="Remover todos selecionados"
                          >
                            <X size={14} /> Limpar
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto custom-scrollbar pr-1 bg-white p-2 rounded-xl border border-gray-100">
                        {filteredCashbackProducts.length === 0 ? (
                          <p className="text-center text-xs text-gray-400 py-4">Nenhum produto encontrado</p>
                        ) : (
                          filteredCashbackProducts.map(product => {
                            const isSelected = localSettings.cashbackProductIds?.includes(product.id);
                            return (
                              <div 
                                key={product.id}
                                onClick={() => toggleCashbackProductSelection(product.id)}
                                className={`flex items-center justify-between gap-3 p-2 rounded-lg border cursor-pointer transition-all ${
                                  isSelected ? 'border-emerald-500 bg-emerald-50/50' : 'border-gray-50 bg-white hover:border-gray-200'
                                }`}
                              >
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  <div className="relative shrink-0">
                                    <img src={product.imageUrl || undefined} className="w-8 h-8 rounded object-cover" />
                                    {isSelected && (
                                      <div className="absolute -top-1 -right-1 bg-emerald-500 text-white p-0.5 rounded-full shadow-sm">
                                        <Check size={8} />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold text-gray-800 truncate">{product.name}</p>
                                    <p className="text-[10px] text-gray-400">R$ {product.price.toFixed(2)}</p>
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
              <Gift size={18} /> Roleta de Sorteios
            </h2>
            
            <div className="space-y-4 mb-6">
              <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-gray-700">Roleta no Cardápio Externo</span>
                  <span className="text-[10px] text-gray-400">Ativa o jogo de sorteios para os clientes no menu digital.</span>
                </div>
                <Switch 
                  checked={localSettings.isRouletteActive === true} 
                  onChange={(checked) => setLocalSettings({...localSettings, isRouletteActive: checked})} 
                />
              </div>

              <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-gray-700">Roleta no PDV (Frente de Caixa)</span>
                  <span className="text-[10px] text-gray-400">Ativa o jogo de sorteios no caixa para os operadores oferecerem ao cliente.</span>
                </div>
                <Switch 
                  checked={localSettings.isRouletteActivePos === true} 
                  onChange={(checked) => setLocalSettings({...localSettings, isRouletteActivePos: checked})} 
                />
              </div>
            </div>

            {(localSettings.isRouletteActive || localSettings.isRouletteActivePos) && (
              <div className="space-y-6">
                <div className="p-3 bg-gray-50 rounded-xl space-y-1">
                  <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Valor Mínimo da Compra para Girar (R$)</label>
                  <input 
                    type="number" 
                    placeholder="30" 
                    value={localSettings.rouletteMinPurchaseValue || ''} 
                    onChange={(e) => setLocalSettings({...localSettings, rouletteMinPurchaseValue: Number(e.target.value)})} 
                    className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold" 
                  />
                </div>

                {/* Lista de Prêmios */}
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Prêmios da Roleta</h3>
                    {!editingPrizeId && !isAddingPrize && (
                      <button
                        type="button"
                        onClick={handleStartAddPrize}
                        className="text-xs bg-primary text-white px-3 py-1.5 rounded-xl font-bold flex items-center gap-1 hover:opacity-90"
                      >
                        + Adicionar Prêmio
                      </button>
                    )}
                  </div>

                  {/* Form de Edição / Adição */}
                  {(isAddingPrize || editingPrizeId) && (
                    <div className="p-4 bg-orange-50/50 rounded-2xl border border-orange-100 space-y-4 animate-scale-up">
                      <h4 className="text-xs font-bold text-orange-800 uppercase tracking-wider">
                        {editingPrizeId ? 'Editar Prêmio' : 'Adicionar Novo Prêmio'}
                      </h4>
                      
                      <div className="space-y-3">
                        <div>
                          <label className="text-[10px] font-bold text-gray-400 uppercase">Nome do Prêmio (Exibido na Roleta)</label>
                          <input 
                            type="text" 
                            placeholder="Ex: Coca-Cola Lata Grátis, 10% de Desconto" 
                            value={prizeLabel} 
                            onChange={(e) => setPrizeLabel(e.target.value)} 
                            className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-gray-400 uppercase">Tipo de Prêmio</label>
                            <select 
                              value={prizeType} 
                              onChange={(e) => {
                                const val = e.target.value as 'discount' | 'item' | 'try_again';
                                setPrizeType(val);
                                if (val === 'try_again') {
                                  setPrizeValue(0);
                                  setPrizeProductId('');
                                }
                              }} 
                              className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold"
                            >
                              <option value="discount">Desconto (%)</option>
                              <option value="item">Produto Grátis</option>
                              <option value="try_again">Tente Novamente (Sem Prêmio)</option>
                            </select>
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-gray-400 uppercase">Probabilidade de Sair (%)</label>
                            <input 
                              type="number" 
                              placeholder="25" 
                              value={prizeProbability || ''} 
                              onChange={(e) => setPrizeProbability(Number(e.target.value))} 
                              className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold"
                            />
                          </div>
                        </div>

                        {prizeType === 'discount' && (
                          <div className="animate-scale-up">
                            <label className="text-[10px] font-bold text-gray-400 uppercase">Porcentagem do Desconto (%)</label>
                            <input 
                              type="number" 
                              placeholder="10" 
                              value={prizeValue || ''} 
                              onChange={(e) => setPrizeValue(Number(e.target.value))} 
                              className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold"
                            />
                          </div>
                        )}

                        {prizeType === 'item' && (
                          <div className="animate-scale-up">
                            <label className="text-[10px] font-bold text-gray-400 uppercase">Selecionar Produto</label>
                            <select 
                              value={prizeProductId} 
                              onChange={(e) => {
                                setPrizeProductId(e.target.value);
                                const selectedProd = products.find(p => p.id === e.target.value);
                                if (selectedProd && !prizeLabel.trim()) {
                                  setPrizeLabel(`${selectedProd.name} Grátis!`);
                                }
                              }} 
                              className="w-full px-3 py-2 bg-white rounded-lg border border-gray-200 outline-none text-sm font-bold"
                            >
                              <option value="">Selecione um produto...</option>
                              {products.map(p => (
                                <option key={p.id} value={p.id}>{p.name} - R$ {p.price.toFixed(2)}</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      <div className="flex justify-end gap-2 pt-2 border-t border-orange-100">
                        <button
                          type="button"
                          onClick={handleCancelPrizeEdit}
                          className="px-3 py-1.5 bg-gray-100 text-gray-600 rounded-xl font-bold text-xs"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={handleSavePrize}
                          className="px-3 py-1.5 bg-orange-500 text-white rounded-xl font-bold text-xs hover:bg-orange-600"
                        >
                          Salvar Prêmio
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Lista de Prêmios */}
                  <div className="space-y-2">
                    {(localSettings.roulettePrizes || [
                      { id: '1', label: '5% de Desconto', type: 'discount', value: 5, probability: 30 },
                      { id: '2', label: '10% de Desconto', type: 'discount', value: 10, probability: 10 },
                      { id: '3', label: 'Tente Novamente 🍀', type: 'try_again', value: 0, probability: 50 },
                      { id: '4', label: 'Brinde da Loja! 🎁', type: 'try_again', value: 0, probability: 10 },
                    ]).map((prize) => {
                      const linkedProduct = prize.type === 'item' ? products.find(p => String(p.id) === String(prize.productId)) : null;
                      const normalizedLabel = String(prize.label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
                      const looksLikeRealPrize = !/(tente|novamente|sem premio|nao foi|mais sorte)/i.test(normalizedLabel);
                      const isSuspiciousTryAgain = prize.type === 'try_again' && looksLikeRealPrize;
                      const isMissingProduct = prize.type === 'item' && !linkedProduct;
                      return (
                        <div key={prize.id} className={`flex items-center justify-between p-3 bg-white border rounded-xl transition-colors ${isSuspiciousTryAgain || isMissingProduct ? 'border-amber-300 bg-amber-50/40' : 'border-gray-100 hover:border-gray-200'}`}>
                          <div className="flex flex-col min-w-0 pr-2">
                            <span className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
                              {prize.type === 'discount' && <Percent size={14} className="text-emerald-500" />}
                              {prize.type === 'item' && <ShoppingBag size={14} className="text-blue-500" />}
                              {prize.type === 'try_again' && <X size={14} className="text-gray-400" />}
                              {prize.label}
                            </span>
                            <span className="text-[10px] text-gray-400 mt-0.5">
                              {prize.type === 'discount' && `Desconto de ${prize.value}%`}
                              {prize.type === 'item' && `Produto Grátis: ${linkedProduct?.name || 'Produto Removido / Não Selecionado'}`}
                              {prize.type === 'try_again' && `Sem prêmio / Sorte de novo`}
                              {` • Chance: ${prize.probability}%`}
                            </span>
                            {isSuspiciousTryAgain && (
                              <span className="text-[10px] font-bold text-amber-700 mt-1">
                                ⚠️ Configurado como &quot;Sem Prêmio&quot; — não entra no pedido nem no cupom. Clique em Editar e escolha Produto Grátis ou Desconto.
                              </span>
                            )}
                            {isMissingProduct && (
                              <span className="text-[10px] font-bold text-red-600 mt-1">
                                ⚠️ Produto do brinde não encontrado — clique em Editar e vincule um produto válido.
                              </span>
                            )}
                          </div>
                          
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditPrize(prize)}
                              className="text-xs text-blue-600 bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded-lg font-bold"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePrize(prize.id)}
                              className="text-xs text-red-600 bg-red-50 hover:bg-red-100 px-2 py-1 rounded-lg font-bold"
                            >
                              Excluir
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Somatório de Probabilidades */}
                  {(() => {
                    const currentPrizes = localSettings.roulettePrizes || [
                      { id: '1', label: '5% de Desconto', type: 'discount', value: 5, probability: 30 },
                      { id: '2', label: '10% de Desconto', type: 'discount', value: 10, probability: 10 },
                      { id: '3', label: 'Tente Novamente 🍀', type: 'try_again', value: 0, probability: 50 },
                      { id: '4', label: 'Brinde da Loja! 🎁', type: 'try_again', value: 0, probability: 10 },
                    ];
                    const totalProb = currentPrizes.reduce((acc, p) => acc + (Number(p.probability) || 0), 0);
                    return (
                      <div className={`p-3 rounded-xl border text-xs font-bold ${
                        totalProb === 100 
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
                          : 'bg-red-50 border-red-200 text-red-800'
                      }`}>
                        {totalProb === 100 ? (
                          <span>✅ Soma das Probabilidades: 100% (Configuração correta!)</span>
                        ) : (
                          <span>⚠️ Soma das Probabilidades: {totalProb}% (O sorteio está ajustado proporcionalmente, mas recomendamos ajustar para 100%.)</span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </section>

          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 flex items-center gap-2">
                <Ticket size={18} /> Preço Promocional
              </h2>
              <Switch checked={localSettings.isCouponActive || false} onChange={(v) => setLocalSettings({...localSettings, isCouponActive: v})} />
            </div>
            
            <div className={`space-y-6 transition-all ${localSettings.isCouponActive ? 'opacity-100' : 'opacity-30 pointer-events-none'}`}>
              <div className="grid grid-cols-1 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">Desconto (%)</label>
                  <div className="relative">
                    <Percent className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300" size={18} />
                    <input type="number" placeholder="10" value={localSettings.couponDiscount || ''} onChange={(e) => setLocalSettings({...localSettings, couponDiscount: Number(e.target.value)})} className="w-full pl-4 pr-12 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none font-bold" />
                  </div>
                </div>
              </div>

              <div className="pt-4 space-y-4">
                  <div className="flex items-center justify-between p-4 bg-orange-50 rounded-2xl border border-orange-100">
                      <div className="flex items-center gap-3">
                          <Layers className="text-orange-600" size={20} />
                          <span className="text-sm font-bold text-orange-900">Aplicar em todos os produtos</span>
                      </div>
                      <Switch checked={localSettings.isCouponForAllProducts ?? true} onChange={(v) => setLocalSettings({...localSettings, isCouponForAllProducts: v})} />
                  </div>

                  {!localSettings.isCouponForAllProducts && (
                      <div className="space-y-4 animate-scale-up">
                          <div className="flex gap-2">
                              <div className="relative flex-1">
                                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                                  <input 
                                      type="text" 
                                      placeholder="Buscar produtos para a promoção..." 
                                      value={productSearch}
                                      onChange={(e) => setProductSearch(e.target.value)}
                                      className="w-full pl-12 pr-4 py-4 bg-gray-50 rounded-2xl border border-gray-100 outline-none" 
                                  />
                              </div>
                              {localSettings.applicableProductIds && localSettings.applicableProductIds.length > 0 && (
                                <button
                                  onClick={() => setLocalSettings({...localSettings, applicableProductIds: []})}
                                  className="flex items-center gap-1.5 px-4 bg-red-50 text-red-600 rounded-2xl border border-red-100 hover:bg-red-100 transition-colors font-bold text-xs"
                                  title="Remover todos selecionados"
                                >
                                  <X size={16} /> Limpar
                                </button>
                              )}
                          </div>

                          <div className="grid grid-cols-1 gap-3 max-h-80 overflow-y-auto custom-scrollbar pr-2">
                              {filteredProducts.map(product => {
                                  const isSelected = localSettings.applicableProductIds?.includes(product.id);
                                  const customPct = localSettings.productSpecificDiscounts?.[product.id];
                                  return (
                                      <div 
                                          key={product.id}
                                          className={`flex items-center justify-between gap-3 p-3 rounded-xl border transition-all ${isSelected ? 'border-orange-500 bg-orange-50/50' : 'border-gray-100 bg-white hover:border-gray-200'}`}
                                      >
                                          <div 
                                              onClick={() => toggleProductSelection(product.id)}
                                              className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                                          >
                                              <div className="relative shrink-0">
                                                <img src={product.imageUrl || undefined} className="w-10 h-10 rounded-lg object-cover" />
                                                {isSelected && (
                                                    <div className="absolute -top-1 -right-1 bg-orange-500 text-white p-0.5 rounded-full shadow-sm">
                                                        <Check size={10} />
                                                    </div>
                                                )}
                                              </div>
                                              <div className="min-w-0 flex-1">
                                                  <p className="text-xs font-bold text-gray-800 truncate">{product.name}</p>
                                                  <p className="text-[10px] text-gray-400">{product.category} • R$ {product.price.toFixed(2)}</p>
                                              </div>
                                          </div>

                                          {isSelected && (
                                              <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                                  <span className="text-[10px] font-bold text-orange-600 uppercase">Desc. Personalizado:</span>
                                                  <div className="relative w-20">
                                                      <input 
                                                          type="number"
                                                          min="1"
                                                          max="100"
                                                          placeholder={String(localSettings.couponDiscount || 10)}
                                                          value={customPct ?? ''}
                                                          onChange={(e) => {
                                                              const val = e.target.value === '' ? undefined : Math.min(100, Math.max(0, Number(e.target.value)));
                                                              const updatedDiscounts = { ...(localSettings.productSpecificDiscounts || {}) };
                                                              if (val === undefined) {
                                                                  delete updatedDiscounts[product.id];
                                                              } else {
                                                                  updatedDiscounts[product.id] = val;
                                                              }
                                                              setLocalSettings({
                                                                  ...localSettings,
                                                                  productSpecificDiscounts: updatedDiscounts
                                                              });
                                                          }}
                                                          className="w-full pl-2 pr-6 py-1.5 text-xs font-black bg-white rounded-lg border border-orange-200 outline-none text-right text-orange-700 focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
                                                      />
                                                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-orange-400">%</span>
                                                  </div>
                                              </div>
                                          )}
                                      </div>
                                  );
                              })}
                          </div>
                      </div>
                  )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ABA 4: IDENTIDADE & IMPRESSÃO */}
      {activeTab === 'visual' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* BANNER / FOTO DE CAPA DO CARDÁPIO */}
          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 col-span-full">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
                  <ImageIcon size={20} className="text-orange-500" /> Foto de Capa / Banner do Cardápio
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Esta imagem é exibida no cabeçalho do seu Cardápio Web externo. Escolha uma foto do seu estabelecimento ou selecione um modelo pronto abaixo.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => bannerFileInputRef.current?.click()}
                  className="px-4 py-2 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white font-bold text-xs rounded-xl flex items-center gap-2 transition-all shadow-sm cursor-pointer"
                >
                  <Upload size={14} /> Fazer Upload de Imagem
                </button>
                {localSettings.bannerUrl && (
                  <button
                    type="button"
                    onClick={() => setLocalSettings(prev => ({ ...prev, bannerUrl: '' }))}
                    className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl transition-all border border-rose-100 cursor-pointer"
                    title="Remover banner personalizado"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            </div>

            {/* Banner Preview */}
            <div 
              onClick={() => bannerFileInputRef.current?.click()}
              className="relative w-full h-44 sm:h-56 rounded-2xl overflow-hidden border-2 border-dashed border-orange-200 bg-slate-900 group cursor-pointer transition-all hover:border-orange-400 shadow-inner"
            >
              <img 
                src={localSettings.bannerUrl || "https://images.unsplash.com/photo-1550547660-d9450f859349?w=1200&auto=format&fit=crop&q=80"} 
                alt="Banner Preview" 
                className="w-full h-full object-cover opacity-90 group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-black/30 flex flex-col items-center justify-center p-4 text-center">
                <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white mb-2 group-hover:scale-110 transition-transform shadow-lg">
                  <Camera size={22} />
                </div>
                <span className="text-white font-bold text-sm drop-shadow-md">
                  Clique para trocar a imagem da capa
                </span>
                <span className="text-white/80 text-xs drop-shadow-sm mt-0.5">
                  Formatos recomendados: JPG, PNG ou WEBP (formato horizontal)
                </span>
              </div>
            </div>
            <input 
              type="file" 
              ref={bannerFileInputRef} 
              onChange={handleBannerFileChange} 
              className="hidden" 
              accept="image/*" 
            />

            {/* Custom URL Input */}
            <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider shrink-0">
                Ou cole o link da foto:
              </span>
              <input
                type="url"
                value={localSettings.bannerUrl || ''}
                onChange={(e) => setLocalSettings(prev => ({ ...prev, bannerUrl: e.target.value }))}
                placeholder="https://exemplo.com/minha-capa.jpg"
                className="flex-1 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>

            {/* Quick Presets Gallery */}
            <div className="mt-4 pt-4 border-t border-slate-100">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider block mb-2.5">
                Modelos Prontos por Categoria (Clique para aplicar):
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {BANNER_PRESETS.map((preset) => {
                  const isSelected = localSettings.bannerUrl === preset.url;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setLocalSettings(prev => ({ ...prev, bannerUrl: preset.url }))}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-1 transition-all text-left cursor-pointer ${
                        isSelected 
                          ? 'bg-orange-500 text-white border-orange-500 shadow-sm' 
                          : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      <span className="truncate">{preset.label}</span>
                      {isSelected && <Check size={14} className="shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <div className="space-y-6">
            <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 flex flex-col items-center">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 text-center">QR Code Pix</h2>
            <div className="relative group cursor-pointer" onClick={() => document.getElementById('pix-upload')?.click()}>
              <div className="w-40 h-40 rounded-2xl border-4 border-blue-100 overflow-hidden bg-gray-50 flex items-center justify-center shadow-inner relative transition-transform hover:scale-105">
                {localSettings.pixQrCodeUrl ? (
                  <img src={localSettings.pixQrCodeUrl || undefined} alt="QR Code Pix" className="w-full h-full object-contain" />
                ) : (
                  <div className="flex flex-col items-center text-gray-300">
                    <ImageIcon size={32} />
                    <span className="text-[10px] font-bold mt-2">Adicionar QR</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                   <Camera size={32} className="text-white" />
                </div>
              </div>
              <input 
                id="pix-upload"
                type="file" 
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (file.size > 1024 * 1024) { 
                      alert("A imagem é muito grande. Escolha uma imagem de até 1MB.");
                      return;
                    }
                    const reader = new FileReader();
                    reader.onloadend = () => {
                      const img = new Image();
                      img.onload = () => {
                        const canvas = document.createElement('canvas');
                        const MAX_WIDTH = 400;
                        const MAX_HEIGHT = 400;
                        let width = img.width;
                        let height = img.height;

                        if (width > height) {
                          if (width > MAX_WIDTH) {
                            height *= MAX_WIDTH / width;
                            width = MAX_WIDTH;
                          }
                        } else {
                          if (height > MAX_HEIGHT) {
                            width *= MAX_HEIGHT / height;
                            height = MAX_HEIGHT;
                          }
                        }

                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx?.drawImage(img, 0, 0, width, height);
                        
                        const base64String = canvas.toDataURL('image/jpeg', 0.7);
                        setLocalSettings(prev => ({ ...prev, pixQrCodeUrl: base64String }));
                      };
                      img.src = reader.result as string;
                    };
                    reader.readAsDataURL(file);
                  }
                }} 
                className="hidden" 
                accept="image/*" 
              />
            </div>
            <p className="text-[10px] text-gray-400 mt-4 text-center max-w-[200px]">
              Faça upload do QR Code do seu Pix para exibir no PDV.
            </p>
          </section>
        </div>

        {/* Coluna 3: Visual e Sistema */}
        <div className="space-y-6">
          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100 flex flex-col items-center">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 text-center">Logotipo do Menu</h2>
            <div className="relative group cursor-pointer" onClick={() => fileInputRef.current?.click()}>
              <div className="w-40 h-40 rounded-full border-4 border-orange-100 overflow-hidden bg-gray-50 flex items-center justify-center shadow-inner relative transition-transform hover:scale-105">
                {localSettings.logoUrl ? (
                  <img src={localSettings.logoUrl || undefined} alt="Logo Preview" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={48} className="text-gray-200" />
                )}
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                   <Camera size={32} className="text-white" />
                </div>
              </div>
              <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept="image/*" />
            </div>
          </section>

          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
              <Palette size={16} /> Cores da Identidade
            </h2>
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                <span className="text-xs font-bold text-gray-500 uppercase">Cor Principal</span>
                <input type="color" value={localSettings.primaryColor} onChange={(e) => setLocalSettings({...localSettings, primaryColor: e.target.value})} className="w-8 h-8 rounded-lg cursor-pointer bg-transparent" />
              </div>
              <div className="flex items-center justify-between p-3 bg-gray-50 rounded-xl">
                <span className="text-xs font-bold text-gray-500 uppercase">Cor Destaque</span>
                <input type="color" value={localSettings.secondaryColor} onChange={(e) => setLocalSettings({...localSettings, secondaryColor: e.target.value})} className="w-8 h-8 rounded-lg cursor-pointer bg-transparent" />
              </div>
            </div>
          </section>

          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
              <Printer size={16} /> Impressora Térmica
            </h2>
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">Largura do Papel (Padrão)</label>
                <div className="grid grid-cols-2 gap-2">
                  <button 
                    onClick={() => setLocalSettings({...localSettings, thermalPrinterWidth: '58mm', printWidthPx: 180})}
                    className={`py-3 rounded-xl font-bold text-sm transition-all ${localSettings.thermalPrinterWidth === '58mm' ? 'bg-primary text-white shadow-lg' : 'bg-gray-50 text-gray-500 hover:bg-gray-100'}`}
                  >
                    58mm
                  </button>
                  <button 
                    onClick={() => setLocalSettings({...localSettings, thermalPrinterWidth: '80mm', printWidthPx: 280})}
                    className={`py-3 rounded-xl font-bold text-sm transition-all ${localSettings.thermalPrinterWidth === '80mm' ? 'bg-primary text-white shadow-lg' : 'bg-gray-50 text-gray-500 hover:bg-gray-100'}`}
                  >
                    80mm
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-bold text-gray-400 uppercase ml-2">Ajuste Fino de Largura (Pixels)</label>
                <input 
                  type="number" 
                  value={localSettings.printWidthPx || (localSettings.thermalPrinterWidth === '58mm' ? 180 : 280)} 
                  onChange={(e) => setLocalSettings({...localSettings, printWidthPx: Number(e.target.value)})} 
                  className="w-full px-4 py-3 bg-gray-50 rounded-xl border border-gray-100 outline-none font-bold text-sm" 
                />
                <p className="text-[10px] text-gray-400 ml-2">Diminua este valor (ex: de 200 para 180) se o texto estiver cortando na lateral.</p>
              </div>

              <div className="pt-4 border-t border-gray-100">
                <p className="text-xs text-gray-500 mb-3">
                  Conecte uma impressora térmica USB para impressão direta de cupons.
                </p>
                <button 
                  onClick={handleConnectUsbPrinter}
                  className="w-full py-3 bg-blue-50 text-blue-600 rounded-xl font-bold text-sm hover:bg-blue-100 transition-colors flex items-center justify-center gap-2"
                >
                  <Printer size={18} />
                  {localSettings.usbPrinterVendorId ? 'Alterar Impressora USB' : 'Conectar Impressora USB'}
                </button>
                {localSettings.usbPrinterVendorId && (
                  <div className="p-3 bg-green-50 text-green-700 rounded-xl text-xs font-bold flex items-center justify-between mt-3">
                    <span>Impressora Configurada</span>
                    <button 
                      onClick={() => setLocalSettings(prev => ({...prev, usbPrinterVendorId: undefined, usbPrinterProductId: undefined}))}
                      className="text-red-500 hover:text-red-700"
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    )}

      {/* ABA 5: SEGURANÇA & BACKUPS */}
      {activeTab === 'dados' && (
        <div className="grid grid-cols-1 gap-6 items-start">
          <section className="bg-white p-6 rounded-[2rem] shadow-sm border border-gray-100">
            <h2 className="text-sm font-bold uppercase tracking-widest text-gray-400 mb-6 flex items-center gap-2">
              <Database size={16} /> Manutenção de Dados
            </h2>
            <div className="space-y-6">
              {/* Backup & Restore */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button onClick={handleBackup} disabled={isExporting} className="flex items-center justify-between p-4 bg-gray-50 hover:bg-orange-50 rounded-2xl border border-gray-100 transition-all group">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-white rounded-lg text-orange-500 shadow-sm"><Download size={18} /></div>
                    <span className="text-sm font-bold text-gray-700">Fazer Backup</span>
                  </div>
                  {isExporting ? <Loader2 size={16} className="animate-spin text-orange-500" /> : <Database size={16} className="text-gray-300 group-hover:text-orange-500" />}
                </button>
                <button onClick={() => importFileRef.current?.click()} disabled={isImporting} className="flex items-center justify-between p-4 bg-gray-50 hover:bg-blue-50 rounded-2xl border border-gray-100 transition-all group">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-white rounded-lg text-blue-500 shadow-sm"><Upload size={18} /></div>
                    <span className="text-sm font-bold text-gray-700">Restaurar Dados</span>
                  </div>
                  {isImporting ? <Loader2 size={16} className="animate-spin text-blue-500" /> : <Database size={16} className="text-gray-300 group-hover:text-blue-500" />}
                </button>
              </div>
              <input type="file" ref={importFileRef} onChange={handleRestore} className="hidden" accept=".json" />

              {/* Limpeza de Clientes Inativos */}
              <div className="pt-6 border-t border-gray-100 space-y-4">
                <div className="flex items-center gap-2">
                  <Trash2 className="text-red-500" size={18} />
                  <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider">Limpeza de Clientes Inativos</h3>
                </div>
                <p className="text-xs text-gray-500">
                  Exclua clientes que não realizaram nenhuma compra ou movimentação no sistema por um longo período para liberar memória e otimizar o banco de dados.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-gray-400 uppercase ml-1">Tempo de Inatividade</label>
                    <select
                      value={inactivityDays}
                      onChange={(e) => {
                        setInactivityDays(Number(e.target.value));
                        setAnalyzedCount(null);
                        setInactiveCustIds([]);
                      }}
                      className="w-full px-4 py-3 bg-gray-50 rounded-xl border border-gray-100 outline-none font-bold text-sm text-gray-700 focus:border-slate-200"
                    >
                      <option value={30}>30 dias (1 mês)</option>
                      <option value={60}>60 dias (2 meses)</option>
                      <option value={90}>90 dias (3 meses)</option>
                      <option value={180}>180 dias (6 meses)</option>
                      <option value={365}>365 dias (1 ano)</option>
                    </select>
                  </div>

                  <button
                    onClick={handleAnalyzeInactiveCustomers}
                    disabled={isAnalyzing || isDeleting}
                    className="w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                  >
                    {isAnalyzing ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                    {isAnalyzing ? "Analisando..." : "Analisar Inativos"}
                  </button>
                </div>

                {analyzedCount !== null && (
                  <div className="p-4 rounded-xl border animate-slide-up space-y-3 bg-rose-50 border-rose-100 text-rose-900">
                    <div className="flex items-start gap-2 text-xs">
                      <AlertTriangle className="text-rose-500 shrink-0 mt-0.5" size={16} />
                      <div>
                        <p className="font-bold">Análise Concluída</p>
                        <p className="text-rose-700 mt-1">
                          {analyzedCount === 0 ? (
                            "Nenhum cliente inativo foi encontrado para o período selecionado."
                          ) : (
                            `Encontramos ${analyzedCount} ${analyzedCount === 1 ? 'cliente inativo' : 'clientes inativos'} que não fazem movimentações há mais de ${inactivityDays} dias.`
                          )}
                        </p>
                      </div>
                    </div>

                    {analyzedCount > 0 && (
                      <button
                        onClick={handleDeleteInactiveCustomers}
                        disabled={isDeleting}
                        className="w-full py-3.5 bg-rose-600 text-white rounded-xl font-black text-xs uppercase tracking-wider hover:bg-rose-700 transition-colors shadow-lg shadow-rose-600/10 active:scale-95 flex items-center justify-center gap-2"
                      >
                        {isDeleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                        {isDeleting ? "Excluindo..." : `Excluir ${analyzedCount} Clientes`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
      </div>
    </div>
  );
};

export default StoreSettingsPage;
