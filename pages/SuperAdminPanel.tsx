
import React, { useState, useEffect, useRef } from 'react';
import { 
  Plus, 
  Store, 
  ShieldAlert, 
  ShieldCheck, 
  Trash2, 
  Search, 
  Loader2, 
  Camera, 
  MapPin, 
  Phone, 
  Globe,
  Lock,
  Unlock,
  Copy,
  Check,
  Zap,
  ArrowUpRight,
  UserPlus,
  X,
  Package,
  Layers,
  Edit2,
  ChevronRight,
  ChevronLeft,
  Settings,
  Save,
  LayoutDashboard,
  Users,
  Key,
  Eye,
  EyeOff,
  LogOut,
  Download,
  Upload,
  Clock,
  LogIn,
  CreditCard,
  Calendar,
  QrCode,
  AlertTriangle,
  LayoutGrid,
  List,
  ExternalLink
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { auth, googleProvider, signInWithPopup, onAuthStateChanged, signOut, User } from '../lib/firebase';
import { ALLOWED_EMAILS, INITIAL_SETTINGS } from '../constants';
import { StoreProfile, Product, Waitstaff, StoreBillingConfig, EcosystemBillingCycle, EcosystemPaymentMethod } from '../types';
import { compressImageFile } from '../lib/imageUtils';
import {
  calculateBillingCharge,
  computeInitialNextDueAt,
  computeNextDueAtAfterPayment,
  dateInputToEndOfDayTimestamp,
  getStoreBillingStatus,
  normalizeBillingConfig,
  timestampToDateInput
} from '../lib/billing';

export default function SuperAdminPanel() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState(true);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loginError, setLoginError] = useState('');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user && user.email && ALLOWED_EMAILS.includes(user.email)) {
        setFirebaseUser(user);
        setIsLoggedIn(true);
      } else {
        setFirebaseUser(null);
        setIsLoggedIn(false);
        if (user && user.email) {
            setLoginError(`Acesso negado: ${user.email} não autorizado.`);
            signOut(auth);
        }
      }
      setIsAuthenticating(false);
    });
    return () => unsubscribe();
  }, []);

  const handleGoogleLogin = async () => {
    setLoginError('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;
      if (user.email && ALLOWED_EMAILS.includes(user.email)) {
        setIsLoggedIn(true);
      } else {
        setLoginError(`O e-mail ${user.email} não tem permissão de acesso.`);
        await signOut(auth);
      }
    } catch (error: any) {
      console.error("Erro no login:", error);
      if (error.code !== 'auth/popup-closed-by-user') {
          // Display more descriptive error for debugging
          const errorMsg = error.code === 'auth/unauthorized-domain' 
            ? 'Domínio não autorizado no Firebase. Adicione este domínio nas configurações de autenticação.' 
            : `Erro: ${error.code || error.message}`;
          setLoginError(`Falha na autenticação: ${errorMsg}`);
      }
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setIsLoggedIn(false);
  };

  const [stores, setStores] = useState<StoreProfile[]>([]);
  const [storeOrdersCount, setStoreOrdersCount] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  // Backup & Restore
  const handleBackupStore = async (store: StoreProfile) => {
      try {
          if ((store as any).dbUrl && (store as any).dbAuthToken) {
              (supabase as any).connectToStore((store as any).dbUrl, (store as any).dbAuthToken);
          } else {
              (supabase as any).disconnectStore();
          }

          const { data, error } = await (supabase as any).backupDatabase(store.id);
          if (error) throw error;

          const blob = new Blob([data], { type: 'application/json' });
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `backup-${store.slug}-${new Date().toISOString().split('T')[0]}.json`;
          document.body.appendChild(a);
          a.click();
          window.URL.revokeObjectURL(url);
          document.body.removeChild(a);
      } catch (err) {
          console.error("Erro ao gerar backup:", err);
          alert("Erro ao gerar backup da loja.");
      } finally {
          (supabase as any).disconnectStore();
      }
  };

  const handleRestoreStore = async (e: React.ChangeEvent<HTMLInputElement>, store: StoreProfile) => {
      const file = e.target.files?.[0];
      if (!file) return;

      if (!confirm(`ATENÇÃO: Restaurar backup para a loja "${store.name}" irá substituir TODOS os dados atuais dela. Deseja continuar?`)) {
          e.target.value = '';
          return;
      }

      const reader = new FileReader();
      reader.onload = async (event) => {
          try {
              if ((store as any).dbUrl && (store as any).dbAuthToken) {
                  (supabase as any).connectToStore((store as any).dbUrl, (store as any).dbAuthToken);
              } else {
                  (supabase as any).disconnectStore();
              }

              const json = event.target?.result as string;
              const { success, error } = await (supabase as any).restoreDatabase(json, store.id);
              
              if (!success) throw error;
              
              alert('Backup restaurado com sucesso!');
          } catch (err) {
              console.error("Erro ao restaurar:", err);
              alert('Erro ao restaurar backup. Verifique o arquivo.');
          } finally {
              (supabase as any).disconnectStore();
              e.target.value = '';
          }
      };
      reader.readAsText(file);
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showModal, setShowModal] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [inactivityDays, setInactivityDays] = useState(90);
  const [analyzedCount, setAnalyzedCount] = useState<number | null>(null);
  const [inactiveCustIds, setInactiveCustIds] = useState<string[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Estados para Gerenciamento de Conteúdo da Loja
  const [editingStore, setEditingStore] = useState<StoreProfile | null>(null);
  const [storeCategories, setStoreCategories] = useState<any[]>([]);
  const [storeProducts, setStoreProducts] = useState<Product[]>([]);
  const [storeWaitstaff, setStoreWaitstaff] = useState<Waitstaff[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [isManagingContent, setIsManagingContent] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'perfil' | 'equipe'>('perfil');

  // Estados para Edição de Perfil
  const [editProfileData, setEditProfileData] = useState<{
    name: string;
    slug: string;
    address: string;
    whatsapp: string;
    logoUrl: string;
    dbUrl: string;
    dbAuthToken: string;
    syncIntervals: {
        pos?: number;
        waitress?: number;
        kitchen?: number;
        delivery?: number;
        tv?: number;
        admin?: number;
    },
    maxOrdersPerMonth?: number;
    maxProducts?: number;
    maxUsers?: number;
    dataRetentionDays?: number;
    lockedFeatures?: ('ONLINE_PAYMENT' | 'NFE')[];
    billing: StoreBillingConfig & { nextDueDate: string };
  }>({
    name: '',
    slug: '',
    address: '',
    whatsapp: '',
    logoUrl: '',
    dbUrl: '',
    dbAuthToken: '',
    syncIntervals: {
        pos: 20,
        waitress: 20,
        kitchen: 20,
        delivery: 20,
        tv: 20,
        admin: 20
    },
    maxOrdersPerMonth: undefined,
    maxProducts: undefined,
    maxUsers: undefined,
    lockedFeatures: [],
    billing: {
        isAutoBillingActive: false,
        paymentMethod: 'BOTH',
        monthlyFee: 0,
        billingCycle: 'MONTHLY',
        annualDiscountPercent: 10,
        dueDay: 10,
        nextDueDate: timestampToDateInput(computeInitialNextDueAt(10, 'MONTHLY'))
    }
  });

  // Estados para Gerenciamento de Equipe
  const [newUserFormData, setNewUserFormData] = useState({
    name: '',
    password: '',
    role: 'ATENDENTE' as 'GERENTE' | 'ATENDENTE'
  });
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});

  // Estados para Novo Produto Manual
  const [showProductForm, setShowProductForm] = useState(false);
  const [productFormData, setProductFormData] = useState<Partial<Product>>({
    name: '',
    description: '',
    price: 0,
    category: '',
    imageUrl: '',
    isActive: true
  });
  const productImgInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState<{
    name: string;
    slug: string;
    address: string;
    whatsapp: string;
    logoUrl: string;
    dbUrl: string;
    dbAuthToken: string;
    billing: StoreBillingConfig & { nextDueDate: string };
  }>({
    name: '',
    slug: '',
    address: '',
    whatsapp: '',
    logoUrl: '',
    dbUrl: '',
    dbAuthToken: '',
    billing: {
      isAutoBillingActive: false,
      paymentMethod: 'BOTH',
      monthlyFee: 0,
      billingCycle: 'MONTHLY',
      annualDiscountPercent: 10,
      dueDay: 10,
      nextDueDate: timestampToDateInput(computeInitialNextDueAt(10, 'MONTHLY'))
    }
  });

  const [showGlobalSettings, setShowGlobalSettings] = useState(false);
  const [globalSettingsData, setGlobalSettingsData] = useState({
    dbUrl: localStorage.getItem('master_db_url') || '',
    dbAuthToken: localStorage.getItem('master_db_token') || ''
  });
  const [masterMpConfig, setMasterMpConfig] = useState({
    isActive: false,
    accessToken: '',
    publicKey: '',
    webhookSecret: '',
    hasAccessToken: false,
    accessTokenPreview: '',
    hasWebhookSecret: false
  });
  const [isSavingGlobal, setIsSavingGlobal] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const openGlobalSettings = async () => {
    setShowGlobalSettings(true);
    try {
      const token = await firebaseUser?.getIdToken();
      if (!token) return;
      const resp = await fetch('/api/ecosystem-billing/config', {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (resp.ok) {
        const cfg = await resp.json();
        setMasterMpConfig({
          isActive: Boolean(cfg.isActive),
          accessToken: '',
          publicKey: cfg.publicKey || '',
          webhookSecret: '',
          hasAccessToken: Boolean(cfg.hasAccessToken),
          accessTokenPreview: cfg.accessTokenPreview || '',
          hasWebhookSecret: Boolean(cfg.hasWebhookSecret)
        });
      }
    } catch (err) {
      console.error('Erro ao carregar configuração Mercado Pago Master:', err);
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingGlobal(true);
    try {
      const prevDbUrl = localStorage.getItem('master_db_url') || '';
      const prevDbToken = localStorage.getItem('master_db_token') || '';
      const dbChanged = prevDbUrl !== globalSettingsData.dbUrl || prevDbToken !== globalSettingsData.dbAuthToken;

      if (globalSettingsData.dbUrl) {
        localStorage.setItem('master_db_url', globalSettingsData.dbUrl);
      } else {
        localStorage.removeItem('master_db_url');
      }
      
      if (globalSettingsData.dbAuthToken) {
        localStorage.setItem('master_db_token', globalSettingsData.dbAuthToken);
      } else {
        localStorage.removeItem('master_db_token');
      }

      const token = await firebaseUser?.getIdToken();
      if (!token) {
        throw new Error('Sessão do administrador expirada. Faça login novamente para salvar o Mercado Pago.');
      }

      const resp = await fetch('/api/ecosystem-billing/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          isActive: masterMpConfig.isActive,
          accessToken: masterMpConfig.accessToken,
          publicKey: masterMpConfig.publicKey,
          webhookSecret: masterMpConfig.webhookSecret
        })
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `Falha ao salvar configuração Mercado Pago (HTTP ${resp.status}).`);
      }

      const savedCfg = await resp.json().catch(() => null);
      if (savedCfg) {
        setMasterMpConfig({
          isActive: Boolean(savedCfg.isActive),
          accessToken: '',
          publicKey: savedCfg.publicKey || '',
          webhookSecret: '',
          hasAccessToken: Boolean(savedCfg.hasAccessToken),
          accessTokenPreview: savedCfg.accessTokenPreview || '',
          hasWebhookSecret: Boolean(savedCfg.hasWebhookSecret)
        });
      }

      if (dbChanged) {
        alert('Configurações globais salvas com sucesso! A página será recarregada.');
        window.location.reload();
      } else {
        alert('Configurações globais e Mercado Pago salvas com sucesso!');
        setShowGlobalSettings(false);
      }
    } catch (err: any) {
      alert(err?.message || 'Erro ao salvar configurações globais.');
    } finally {
      setIsSavingGlobal(false);
    }
  };

  useEffect(() => {
    fetchStores();
  }, []);

  const fetchStores = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('store_profiles')
        .select('id, name, slug, isActive, isactive, createdat, createdAt, address, whatsapp, dbUrl, dbAuthToken, logoUrl, logourl, settings')
        .order('createdAt', { ascending: false });
      
      if (data) {
        const mapped = (data as any[]).map(s => {
          let parsedSettings = {};
          if (typeof s.settings === 'string') {
              try {
                  parsedSettings = JSON.parse(s.settings);
              } catch (e) {
                  console.error("Error parsing settings for store", s.id, e);
              }
          } else if (s.settings) {
              parsedSettings = s.settings;
          }
          
          const mergedSettings = { ...INITIAL_SETTINGS, ...parsedSettings };
          
          return {
            ...s,
            id: s.id,
            isActive: s.isactive ?? s.isActive ?? true,
            logoUrl: mergedSettings.logoUrl || s.logourl || s.logoUrl || '',
            createdAt: Number(s.createdat ?? s.createdAt ?? Date.now()),
            settings: mergedSettings
          };
        });
        setStores(mapped);
        setLoading(false); // Renderiza a lista de lojas imediatamente
        
        // Busca a contagem de pedidos em segundo plano (assincronamente) para não travar o carregamento
        setTimeout(async () => {
          const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
          
          for (const store of mapped) {
              try {
                  if (store.dbUrl && store.dbAuthToken) {
                      (supabase as any).connectToStore(store.dbUrl, store.dbAuthToken);
                  } else {
                      (supabase as any).disconnectStore();
                  }
                  
                  const { data: countData, error: oError } = await supabase
                      .from('orders')
                      .select('COUNT(*) as count')
                      .eq('store_id', store.id)
                      .gte('createdAt', startOfMonth);
                      
                  if (countData && countData[0] && !oError) {
                      setStoreOrdersCount(prev => ({
                          ...prev,
                          [store.id]: countData[0].count
                      }));
                  }
              } catch (err) {
                  console.error("Error fetching orders for store", store.slug, err);
              }
          }
          
          // Reseta a conexão para o banco principal
          (supabase as any).disconnectStore();
        }, 100);
      }
    } catch (err) {
      console.error("Erro ao buscar lojas:", err);
      setLoading(false);
    }
  };

  const handleManageContent = async (store: StoreProfile) => {
    setLoading(true);
    try {
      // Fetch the full store profile including logoUrl and settings
      const { data: fullStoreData, error } = await supabase
        .from('store_profiles')
        .select('id, name, slug, address, whatsapp, logoUrl, logourl, settings, dbUrl, dbAuthToken, isActive, isactive, createdAt, createdat')
        .eq('id', store.id)
        .maybeSingle();

      if (error || !fullStoreData) {
        alert("Erro ao carregar dados completos da loja.");
        setLoading(false);
        return;
      }

      const parsedSettings = typeof fullStoreData.settings === 'string'
        ? (() => { try { return JSON.parse(fullStoreData.settings); } catch (e) { return {}; } })()
        : (fullStoreData.settings || {});
        
      const mergedSettings = { ...INITIAL_SETTINGS, ...parsedSettings };

      const fullStore = {
        ...fullStoreData,
        id: fullStoreData.id,
        isActive: fullStoreData.isactive ?? fullStoreData.isActive ?? true,
        logoUrl: mergedSettings.logoUrl || fullStoreData.logourl || fullStoreData.logoUrl || '',
        createdAt: Number(fullStoreData.createdat ?? fullStoreData.createdAt ?? Date.now()),
        settings: mergedSettings
      } as StoreProfile;

      setEditingStore(fullStore);
      setEditProfileData({
        name: fullStore.name,
        slug: fullStore.slug,
        address: fullStore.address,
        whatsapp: fullStore.whatsapp,
        logoUrl: fullStore.logoUrl,
        dbUrl: (fullStore as any).dbUrl || '',
        dbAuthToken: (fullStore as any).dbAuthToken || '',
        syncIntervals: fullStore.settings?.syncIntervals || {
            pos: 20,
            waitress: 20,
            kitchen: 20,
            delivery: 20,
            tv: 20,
            admin: 20
        },
        maxOrdersPerMonth: fullStore.settings?.maxOrdersPerMonth,
        maxProducts: fullStore.settings?.maxProducts,
        maxUsers: fullStore.settings?.maxUsers,
        dataRetentionDays: fullStore.settings?.dataRetentionDays,
        lockedFeatures: fullStore.settings?.lockedFeatures || [],
        billing: (() => {
          const norm = normalizeBillingConfig(fullStore.settings?.billing);
          const fallbackDue = norm.nextDueAt || computeInitialNextDueAt(norm.dueDay, norm.billingCycle);
          return {
            ...norm,
            nextDueDate: timestampToDateInput(fallbackDue)
          };
        })()
      });
      setIsManagingContent(true);
      setActiveSubTab('perfil');
      
      // Connect to store DB if it has one
      if ((fullStore as any).dbUrl && (fullStore as any).dbAuthToken) {
          (supabase as any).connectToStore((fullStore as any).dbUrl, (fullStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }
      
      fetchStoreData(fullStore.id);
    } catch (err) {
      console.error("Erro ao gerenciar conteúdo:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchStoreData = async (storeId: string) => {
    try {
      const { data } = await supabase
        .from('waitstaff')
        .eq('store_id', storeId)
        .select('id, store_id, name, password, role, phone');

      setStoreWaitstaff(data || []);
    } catch (err) {
      console.error("Erro ao carregar dados da unidade:", err);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;

    const cleanName = editProfileData.name.trim();
    const cleanSlug = editProfileData.slug
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '');

    if (!cleanSlug) {
      alert("Informe um Slug (URL) válido com letras minúsculas, números ou hífens.");
      return;
    }

    setIsSaving(true);

    const parsedNextDueAt =
      dateInputToEndOfDayTimestamp(editProfileData.billing.nextDueDate) ||
      editProfileData.billing.nextDueAt ||
      computeInitialNextDueAt(editProfileData.billing.dueDay, editProfileData.billing.billingCycle);

    const normalizedBilling = normalizeBillingConfig({
      ...editProfileData.billing,
      nextDueAt: parsedNextDueAt
    });
    
    const updatedSettings = {
        ...editingStore.settings,
        storeName: cleanName,
        logoUrl: editProfileData.logoUrl,
        address: editProfileData.address,
        whatsapp: editProfileData.whatsapp,
        syncIntervals: editProfileData.syncIntervals,
        maxOrdersPerMonth: editProfileData.maxOrdersPerMonth,
        maxProducts: editProfileData.maxProducts,
        maxUsers: editProfileData.maxUsers,
        dataRetentionDays: editProfileData.dataRetentionDays,
        lockedFeatures: editProfileData.lockedFeatures,
        billing: normalizedBilling
    };

    const oldSlug = editingStore.slug?.toLowerCase();
    const { error } = await supabase
      .from('store_profiles')
      .eq('id', editingStore.id)
      .update({
        name: cleanName,
        slug: cleanSlug,
        address: editProfileData.address,
        whatsapp: editProfileData.whatsapp,
        logoUrl: editProfileData.logoUrl,
        settings: JSON.stringify(updatedSettings),
        dbUrl: editProfileData.dbUrl,
        dbAuthToken: editProfileData.dbAuthToken
      });
    
    if (error) {
      alert("Erro ao atualizar perfil: " + (error.message || "verifique se o slug já está em uso."));
    } else {
      try {
        if (oldSlug) localStorage.removeItem(`store_profile_${oldSlug}`);
        localStorage.removeItem(`store_profile_${cleanSlug}`);
      } catch {}
      setEditProfileData(prev => ({ ...prev, name: cleanName, slug: cleanSlug }));
      setEditingStore(prev => prev ? {
        ...prev,
        name: cleanName,
        slug: cleanSlug,
        address: editProfileData.address,
        whatsapp: editProfileData.whatsapp,
        logoUrl: editProfileData.logoUrl,
        settings: updatedSettings
      } : null);
      alert("Perfil atualizado com sucesso!");
      fetchStores();
    }
    setIsSaving(false);
  };

  const handleManualCleanup = async () => {
    const days = editProfileData.dataRetentionDays || 40;
    if (!editingStore) return;
    if (!window.confirm(`Deseja executar a limpeza manual de dados agora para a loja "${editingStore.name}"? Isso removerá permanentemente todos os pedidos, sessões de caixa fechadas e movimentações de caixa anteriores a ${days} dias para liberar espaço no banco de dados.`)) {
      return;
    }

    setIsCleaning(true);
    try {
      if ((editingStore as any).dbUrl && (editingStore as any).dbAuthToken) {
          (supabase as any).connectToStore((editingStore as any).dbUrl, (editingStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }

      await (supabase as any).cleanupOldData(editingStore.id, days);
      alert(`Limpeza concluída com sucesso! Históricos antigos anteriores a ${days} dias foram removidos para a loja "${editingStore.name}".`);
    } catch (err: any) {
      console.error("Erro na limpeza manual:", err);
      alert("Falha ao executar a limpeza manual: " + err.message);
    } finally {
      setIsCleaning(false);
      if ((editingStore as any).dbUrl && (editingStore as any).dbAuthToken) {
          (supabase as any).connectToStore((editingStore as any).dbUrl, (editingStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }
    }
  };

  const handleAnalyzeInactiveCustomers = async () => {
    if (!editingStore) return;
    setIsAnalyzing(true);
    setAnalyzedCount(null);
    setInactiveCustIds([]);
    try {
      if ((editingStore as any).dbUrl && (editingStore as any).dbAuthToken) {
          (supabase as any).connectToStore((editingStore as any).dbUrl, (editingStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }

      const cutoffTimestamp = Date.now() - inactivityDays * 24 * 60 * 60 * 1000;

      // 1. Fetch all customers of the store created before cutoff
      const { data: potentialInactive, error: custError } = await supabase
        .from('customers')
        .select('id, name, phone, createdAt')
        .eq('store_id', editingStore.id)
        .lt('createdAt', cutoffTimestamp);

      if (custError) throw custError;

      if (!potentialInactive || potentialInactive.length === 0) {
        setAnalyzedCount(0);
        setInactiveCustIds([]);
        return;
      }

      // 2. Fetch active customer ids from orders created after cutoff
      const { data: recentOrders, error: orderError } = await supabase
        .from('orders')
        .select('customerId')
        .eq('store_id', editingStore.id)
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
      // Clean up connection
      if ((editingStore as any).dbUrl && (editingStore as any).dbAuthToken) {
          (supabase as any).connectToStore((editingStore as any).dbUrl, (editingStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }
    }
  };

  const handleDeleteInactiveCustomers = async () => {
    if (!editingStore || inactiveCustIds.length === 0) return;
    if (!window.confirm(`AVISO: Deseja realmente excluir permanentemente ${inactiveCustIds.length} clientes inativos da unidade "${editingStore.name}"? Esta ação é irreversível e apagará seus cadastros para liberar espaço.`)) {
      return;
    }

    setIsDeleting(true);
    try {
      if ((editingStore as any).dbUrl && (editingStore as any).dbAuthToken) {
          (supabase as any).connectToStore((editingStore as any).dbUrl, (editingStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }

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
      if ((editingStore as any).dbUrl && (editingStore as any).dbAuthToken) {
          (supabase as any).connectToStore((editingStore as any).dbUrl, (editingStore as any).dbAuthToken);
      } else {
          (supabase as any).disconnectStore();
      }
    }
  };

  const handleAddCategory = async () => {
    if (!newCatName.trim() || !editingStore) return;
    const { error } = await supabase.from('categories').insert([{
      store_id: editingStore.id,
      name: newCatName.trim()
    }]);
    if (error) alert("Erro ao adicionar categoria (já existe ou erro de conexão)");
    else {
      setNewCatName('');
      fetchStoreData(editingStore.id);
    }
  };

  const handleDeleteCategory = async (id: number) => {
    if (!window.confirm("Remover esta categoria?")) return;
    await supabase.from('categories').eq('id', id).delete();
    fetchStoreData(editingStore!.id);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;
    
    const productToSave = {
      id: Math.random().toString(36).substr(2, 9),
      store_id: editingStore.id,
      name: productFormData.name,
      description: productFormData.description,
      price: Number(productFormData.price),
      category: productFormData.category,
      imageUrl: productFormData.imageUrl,
      isActive: true
    };

    const { error } = await supabase.from('products').insert([productToSave]);
    if (error) alert("Erro ao salvar produto");
    else {
      setShowProductForm(false);
      setProductFormData({ name: '', description: '', price: 0, category: '', imageUrl: '', isActive: true });
      fetchStoreData(editingStore.id);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    if (!window.confirm("Excluir este produto?")) return;
    await supabase.from('products').eq('id', id).delete();
    fetchStoreData(editingStore!.id);
  };

  const handleAddWaitstaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore || !newUserFormData.name || !newUserFormData.password) return;
    
    const { error } = await supabase.from('waitstaff').insert([{
      store_id: editingStore.id,
      name: newUserFormData.name,
      password: newUserFormData.password,
      role: newUserFormData.role
    }]);

    if (error) {
      alert("Erro ao criar usuário: " + (error.message || "Verifique os dados."));
    } else {
      setNewUserFormData({ name: '', password: '', role: 'ATENDENTE' });
      fetchStoreData(editingStore.id);
    }
  };

  const handleDeleteWaitstaff = async (id: string) => {
    if (!window.confirm("Excluir este acesso definitivamente?")) return;
    await supabase.from('waitstaff').eq('id', id).delete();
    fetchStoreData(editingStore!.id);
  };

  const togglePasswordVisibility = (id: string) => {
    setShowPasswords(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    
    const slug = formData.slug || formData.name.toLowerCase().replace(/[^a-z0-9]/g, '-');
    const initialNextDueAt =
      dateInputToEndOfDayTimestamp(formData.billing.nextDueDate) ||
      computeInitialNextDueAt(formData.billing.dueDay, formData.billing.billingCycle);
    const normalizedBilling = normalizeBillingConfig({
      ...formData.billing,
      nextDueAt: initialNextDueAt
    });
    
    const newStore = {
      name: formData.name,
      slug: slug,
      address: formData.address,
      whatsapp: formData.whatsapp,
      logoUrl: formData.logoUrl || INITIAL_SETTINGS.logoUrl,
      isActive: true,
      createdAt: Date.now(),
      dbUrl: formData.dbUrl ? formData.dbUrl.trim() : '',
      dbAuthToken: formData.dbAuthToken ? formData.dbAuthToken.trim() : '',
      settings: JSON.stringify({ 
        ...INITIAL_SETTINGS, 
        storeName: formData.name,
        logoUrl: formData.logoUrl || INITIAL_SETTINGS.logoUrl,
        address: formData.address,
        whatsapp: formData.whatsapp,
        billing: normalizedBilling
      })
    };

    const { data: storeData, error } = await supabase.from('store_profiles').insert([newStore]);
    
    if (error) {
        alert("Erro ao criar loja");
    } else {
      const createdStore = storeData?.[0];
      
      if (createdStore) {
          // Connect to the new store's DB if it has one
          if (createdStore.dbUrl && createdStore.dbAuthToken) {
              (supabase as any).connectToStore(createdStore.dbUrl, createdStore.dbAuthToken);
              // Wait a moment for schema initialization
              await new Promise(resolve => setTimeout(resolve, 1500));
          }

          // Create default admin user
          const adminPayload = {
              store_id: createdStore.id,
              name: 'admin',
              password: 'admin',
              role: 'GERENTE'
          };
          
          await supabase.from('waitstaff').insert([adminPayload]);
          
          // Disconnect to return to Main DB
          (supabase as any).disconnectStore();
      }

      setShowModal(false);
      setFormData({
        name: '',
        slug: '',
        address: '',
        whatsapp: '',
        logoUrl: '',
        dbUrl: '',
        dbAuthToken: '',
        billing: {
          isAutoBillingActive: false,
          paymentMethod: 'BOTH',
          monthlyFee: 0,
          billingCycle: 'MONTHLY',
          annualDiscountPercent: 10,
          dueDay: 10,
          nextDueDate: timestampToDateInput(computeInitialNextDueAt(10, 'MONTHLY'))
        }
      });
      fetchStores();
    }
    setIsSaving(false);
  };

  const handleDeleteStore = async (id: string) => {
    if (!window.confirm("ATENÇÃO: Tem certeza que deseja excluir esta loja?\n\nIsso apagará TODOS os dados (produtos, pedidos, equipe) permanentemente.")) return;
    
    setLoading(true);
    try {
        const targetStore = stores.find(s => s.id === id) as any;
        if (targetStore?.dbUrl && targetStore?.dbAuthToken) {
            (supabase as any).connectToStore(targetStore.dbUrl, targetStore.dbAuthToken);
        } else {
            (supabase as any).disconnectStore();
        }

        // Clean up related data in parallel
        await Promise.all([
            supabase.from('products').eq('store_id', id).delete(),
            supabase.from('categories').eq('store_id', id).delete(),
            supabase.from('waitstaff').eq('store_id', id).delete(),
            supabase.from('orders').eq('store_id', id).delete(),
            supabase.from('customers').eq('store_id', id).delete(),
            supabase.from('cash_movements').eq('store_id', id).delete(),
            supabase.from('register_sessions').eq('store_id', id).delete()
        ]);

        // Ensure we are back on Master DB to remove the store profile
        (supabase as any).disconnectStore();
        
        const { error } = await supabase.from('store_profiles').eq('id', id).delete();
        
        if (error) {
            alert("Erro ao excluir loja: " + (error.message || "Erro desconhecido"));
        } else {
            fetchStores();
        }
    } catch (err) {
        console.error("Erro ao excluir:", err);
        alert("Erro ao processar exclusão.");
    } finally {
        (supabase as any).disconnectStore();
        setLoading(false);
    }
  };

  const toggleStoreStatus = async (store: StoreProfile) => {
    const billingStatus = getStoreBillingStatus(store.settings, store.isActive);
    if (!store.isActive && billingStatus.isAutoBillingActive && billingStatus.isOverdue) {
      const renew = window.confirm(
        `A assinatura da loja "${store.name}" venceu em ${billingStatus.formattedDueDate}. Deseja reativar renovando automaticamente +1 ciclo (${billingStatus.cycleLabel})?`
      );
      if (renew) {
        const nextDueAt = computeNextDueAtAfterPayment(
          billingStatus.billing.dueDay,
          billingStatus.billing.billingCycle,
          billingStatus.billing.nextDueAt,
          Date.now()
        );
        const updatedSettings = {
          ...store.settings,
          billing: { ...billingStatus.billing, nextDueAt, lastPaidAt: Date.now() }
        };
        await supabase.from('store_profiles').eq('id', store.id).update({
          isActive: true,
          settings: JSON.stringify(updatedSettings)
        });
        fetchStores();
        return;
      }
    }
    await supabase.from('store_profiles').eq('id', store.id).update({ isActive: !store.isActive });
    fetchStores();
  };

  const toggleStoreAutoBilling = async (store: StoreProfile) => {
    const current = normalizeBillingConfig(store.settings?.billing);
    if (!current.isAutoBillingActive && current.monthlyFee <= 0) {
      alert('Defina o valor da mensalidade e o dia do vencimento antes de ativar a cobrança automática.');
      handleManageContent(store);
      return;
    }

    const nextActive = !current.isAutoBillingActive;
    const nextDueAt =
      nextActive && (!current.nextDueAt || current.nextDueAt <= 0)
        ? computeInitialNextDueAt(current.dueDay, current.billingCycle)
        : current.nextDueAt;

    const updatedBilling: StoreBillingConfig = {
      ...current,
      isAutoBillingActive: nextActive,
      nextDueAt
    };

    const updatedSettings = {
      ...store.settings,
      billing: updatedBilling
    };

    const { error } = await supabase
      .from('store_profiles')
      .eq('id', store.id)
      .update({ settings: JSON.stringify(updatedSettings) });

    if (error) {
      alert('Erro ao atualizar cobrança automática da loja.');
      return;
    }

    setStores(prev =>
      prev.map(s => (s.id === store.id ? { ...s, settings: updatedSettings } : s))
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>, target: 'store' | 'product' | 'edit-perfil') => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = await compressImageFile(file, { maxWidth: 400, maxHeight: 400, quality: 0.7 });
      if (target === 'store') setFormData(prev => ({ ...prev, logoUrl: result }));
      else if (target === 'edit-perfil') setEditProfileData(prev => ({ ...prev, logoUrl: result }));
      else setProductFormData(prev => ({ ...prev, imageUrl: result }));
    } catch (err) {
      console.error('Erro ao processar imagem:', err);
    }
  };

  const copyLink = (slug: string) => {
    const clean = encodeURIComponent(slug.trim().toLowerCase());
    const url = `${window.location.origin}/#/cardapio?loja=${clean}`;
    navigator.clipboard.writeText(url);
    setCopiedId(slug);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const storeMetrics = stores.reduce(
    (acc, s) => {
      const bs = getStoreBillingStatus(s.settings, s.isActive);
      const locked = !s.isActive || bs.isBlockedByBilling;
      acc.total += 1;
      if (locked) acc.blocked += 1;
      else acc.active += 1;
      acc.orders += Number(storeOrdersCount[s.id] || 0);
      return acc;
    },
    { total: 0, active: 0, blocked: 0, orders: 0 }
  );

  const filteredStores = stores.filter((s) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q || s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (statusFilter === 'all') return true;
    const bs = getStoreBillingStatus(s.settings, s.isActive);
    const locked = !s.isActive || bs.isBlockedByBilling;
    return statusFilter === 'blocked' ? locked : !locked;
  });

  if (isAuthenticating) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="animate-spin text-slate-900" size={32} />
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6 text-slate-900">
        <div className="bg-white p-8 sm:p-10 rounded-2xl border border-slate-200 shadow-sm max-w-md w-full animate-scale-up">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-11 h-11 bg-slate-900 rounded-xl flex items-center justify-center text-white shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight leading-tight">Painel Master</h1>
              <p className="text-xs text-slate-500">Administração de lojas</p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Entre com sua conta Google autorizada para gerenciar as unidades, assinaturas e configurações globais.
          </p>

          {loginError && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-medium flex items-start gap-2.5">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <span>{loginError}</span>
            </div>
          )}

          <button
            onClick={handleGoogleLogin}
            className="w-full min-h-[48px] px-5 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2.5"
          >
            <LogIn size={18} /> Entrar com Google
          </button>
        </div>
      </div>
    );
  }

  if (isManagingContent && editingStore) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => {
                  setIsManagingContent(false);
                  (supabase as any).disconnectStore();
                }}
                className="min-h-[40px] min-w-[40px] -ml-2 px-2 flex items-center gap-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <ChevronLeft size={18} />
                <span className="hidden sm:inline">Voltar</span>
              </button>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 truncate text-sm sm:text-base">
                {editingStore.name}
              </span>
            </div>
            <button
              onClick={handleLogout}
              className="min-h-[40px] px-3 text-sm font-medium text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </header>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          <div className="bg-white rounded-xl p-5 sm:p-6 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              {editingStore.logoUrl ? (
                <img
                  src={editingStore.logoUrl}
                  className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                  alt={editingStore.name}
                />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                  <Store size={24} />
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                  {editingStore.name}
                </h1>
                <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">
                  /{editingStore.slug}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto no-scrollbar shrink-0">
              <button
                onClick={() => setActiveSubTab('perfil')}
                className={`min-h-[40px] px-4 py-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                  activeSubTab === 'perfil'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Perfil da loja
              </button>
              <button
                onClick={() => setActiveSubTab('equipe')}
                className={`min-h-[40px] px-4 py-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                  activeSubTab === 'equipe'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Usuários e acesso
              </button>
            </div>
          </div>

           {activeSubTab === 'perfil' ? (
             <div className="bg-white rounded-xl p-5 sm:p-8 border border-slate-200 animate-scale-up">
                <h2 className="text-lg font-bold text-slate-900 mb-6 pb-4 border-b border-slate-100 flex items-center gap-2"><Settings size={18} className="text-slate-500" /> Editar perfil da loja</h2>
                <form onSubmit={handleUpdateProfile} className="space-y-6 max-w-3xl">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Nome da Loja</label>
                            <input required type="text" value={editProfileData.name} onChange={e => setEditProfileData({...editProfileData, name: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Slug (URL)</label>
                            <input
                              required
                              type="text"
                              autoCapitalize="none"
                              autoCorrect="off"
                              spellCheck={false}
                              value={editProfileData.slug}
                              onChange={e => {
                                const val = e.target.value
                                  .toLowerCase()
                                  .normalize('NFD')
                                  .replace(/[\u0300-\u036f]/g, '')
                                  .replace(/\s+/g, '-')
                                  .replace(/[^a-z0-9-]/g, '');
                                setEditProfileData({...editProfileData, slug: val});
                              }}
                              className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200"
                            />
                            <p className="text-[10px] text-slate-400 ml-4">Use apenas letras minúsculas, números e hífens.</p>
                        </div>
                    </div>
                    
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Logotipo</label>
                        <div className="flex items-center gap-6">
                            <img src={editProfileData.logoUrl || undefined} className="w-24 h-24 rounded-2xl object-cover border-4 border-slate-100 shadow-sm" alt="Preview" />
                            <button type="button" onClick={() => fileInputRef.current?.click()} className="px-6 py-3 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-all flex items-center gap-2">
                                <Camera size={16} /> Alterar Imagem
                            </button>
                            <input type="file" ref={fileInputRef} onChange={e => handleFileChange(e, 'edit-perfil')} className="hidden" accept="image/*" />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">WhatsApp</label>
                            <input type="text" value={editProfileData.whatsapp} onChange={e => setEditProfileData({...editProfileData, whatsapp: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Endereço</label>
                            <input type="text" value={editProfileData.address} onChange={e => setEditProfileData({...editProfileData, address: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" />
                        </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-slate-100">
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                             <Clock size={16} className="text-secondary" /> Tempos de Sincronismo (Segundos)
                        </h3>
                        <p className="text-[10px] text-slate-400 ml-6">Defina o tempo de atualização automática para cada painel.</p>
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                            {[
                                { id: 'pos', label: 'PDV / Terminal' },
                                { id: 'waitress', label: 'Atendente' },
                                { id: 'kitchen', label: 'Produção (KDS)' },
                                { id: 'delivery', label: 'Entregas' },
                                { id: 'tv', label: 'Painel TV' },
                                { id: 'admin', label: 'Gerência' }
                            ].map(item => (
                                <div key={item.id} className="space-y-1">
                                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-1">{item.label}</label>
                                    <input 
                                        type="number" 
                                        min="5"
                                        max="3600"
                                        value={(editProfileData.syncIntervals as any)?.[item.id] || 20} 
                                        onChange={e => setEditProfileData({
                                            ...editProfileData, 
                                            syncIntervals: {
                                                ...editProfileData.syncIntervals,
                                                [item.id]: Number(e.target.value)
                                            }
                                        })} 
                                        className="w-full px-4 py-3 bg-slate-50 rounded-xl outline-none font-bold text-xs border border-transparent focus:border-slate-200" 
                                    />
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-slate-100">
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2"><Zap size={16} /> Configuração de Banco de Dados (Opcional)</h3>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Database URL (Turso)</label>
                            <input type="text" value={editProfileData.dbUrl} onChange={e => setEditProfileData({...editProfileData, dbUrl: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-mono text-xs border border-transparent focus:border-slate-200" placeholder="libsql://..." />
                        </div>
                        <div className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Auth Token</label>
                            <input type="password" value={editProfileData.dbAuthToken} onChange={e => setEditProfileData({...editProfileData, dbAuthToken: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-mono text-xs border border-transparent focus:border-slate-200" placeholder="ey..." />
                        </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-slate-100">
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2"><Settings className="text-secondary" /> Limites do Ecossistema</h3>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Máx Pedidos/Mês</label>
                                <input type="number" value={editProfileData.maxOrdersPerMonth || ''} onChange={e => setEditProfileData({...editProfileData, maxOrdersPerMonth: e.target.value ? Number(e.target.value) : undefined})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" placeholder="Sem limite" />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Máx Produtos</label>
                                <input type="number" value={editProfileData.maxProducts || ''} onChange={e => setEditProfileData({...editProfileData, maxProducts: e.target.value ? Number(e.target.value) : undefined})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" placeholder="Sem limite" />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Máx Usuários</label>
                                <input type="number" value={editProfileData.maxUsers || ''} onChange={e => setEditProfileData({...editProfileData, maxUsers: e.target.value ? Number(e.target.value) : undefined})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" placeholder="Sem limite" />
                            </div>
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Retenção de Dados (Dias)</label>
                                <input type="number" value={editProfileData.dataRetentionDays || ''} onChange={e => setEditProfileData({...editProfileData, dataRetentionDays: e.target.value ? Number(e.target.value) : undefined})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" placeholder="Ex: 40" />
                            </div>
                        </div>
                        <div className="space-y-2 mt-4">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Recursos Bloqueados</label>
                            <div className="flex gap-4">
                                <label className="flex items-center gap-2">
                                    <input type="checkbox" checked={editProfileData.lockedFeatures?.includes('ONLINE_PAYMENT') || false} onChange={e => {
                                        const current = editProfileData.lockedFeatures || [];
                                        if (e.target.checked) setEditProfileData({...editProfileData, lockedFeatures: [...current, 'ONLINE_PAYMENT']});
                                        else setEditProfileData({...editProfileData, lockedFeatures: current.filter(f => f !== 'ONLINE_PAYMENT')});
                                    }} />
                                    <span className="text-sm font-bold text-slate-700">Pagamento Online</span>
                                </label>
                                <label className="flex items-center gap-2">
                                    <input type="checkbox" checked={editProfileData.lockedFeatures?.includes('NFE') || false} onChange={e => {
                                        const current = editProfileData.lockedFeatures || [];
                                        if (e.target.checked) setEditProfileData({...editProfileData, lockedFeatures: [...current, 'NFE']});
                                        else setEditProfileData({...editProfileData, lockedFeatures: current.filter(f => f !== 'NFE')});
                                    }} />
                                    <span className="text-sm font-bold text-slate-700">Emissão de Notas Fiscais</span>
                                </label>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-slate-100">
                        <div className="flex items-center justify-between gap-4">
                            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                                <CreditCard size={16} className="text-emerald-600" /> Automação de Pagamento / Assinatura
                            </h3>
                            <label className="flex items-center gap-2 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={editProfileData.billing.isAutoBillingActive}
                                    onChange={e => setEditProfileData({
                                        ...editProfileData,
                                        billing: { ...editProfileData.billing, isAutoBillingActive: e.target.checked }
                                    })}
                                    className="w-4 h-4 accent-emerald-600"
                                />
                                <span className="text-xs font-black uppercase text-slate-700">Ativar na loja</span>
                            </label>
                        </div>

                        <div className="p-6 bg-slate-50 rounded-2xl border border-slate-100 space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Forma de Pagamento</label>
                                    <select
                                        value={editProfileData.billing.paymentMethod}
                                        onChange={e => setEditProfileData({
                                            ...editProfileData,
                                            billing: { ...editProfileData.billing, paymentMethod: e.target.value as EcosystemPaymentMethod }
                                        })}
                                        className="w-full px-4 py-3 bg-white rounded-xl border border-slate-200 font-bold text-xs outline-none"
                                    >
                                        <option value="BOTH">PIX + Cartão / Link Mercado Pago</option>
                                        <option value="PIX">Somente PIX (QR Code Automático)</option>
                                        <option value="LINK_CHECKOUT">Somente Cartão / Checkout Mercado Pago</option>
                                    </select>
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Periodicidade</label>
                                    <select
                                        value={editProfileData.billing.billingCycle}
                                        onChange={e => {
                                            const cycle = e.target.value as EcosystemBillingCycle;
                                            const recalc = computeInitialNextDueAt(editProfileData.billing.dueDay, cycle);
                                            setEditProfileData({
                                                ...editProfileData,
                                                billing: {
                                                    ...editProfileData.billing,
                                                    billingCycle: cycle,
                                                    nextDueDate: timestampToDateInput(recalc)
                                                }
                                            });
                                        }}
                                        className="w-full px-4 py-3 bg-white rounded-xl border border-slate-200 font-bold text-xs outline-none"
                                    >
                                        <option value="MONTHLY">Mensal</option>
                                        <option value="ANNUAL">Anual (com desconto)</option>
                                    </select>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Valor Mensalidade (R$)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={editProfileData.billing.monthlyFee || ''}
                                        onChange={e => setEditProfileData({
                                            ...editProfileData,
                                            billing: { ...editProfileData.billing, monthlyFee: Number(e.target.value) || 0 }
                                        })}
                                        className="w-full px-4 py-3 bg-white rounded-xl border border-slate-200 font-bold text-xs outline-none"
                                        placeholder="Ex: 99.90"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Desconto Anual (%)</label>
                                    <input
                                        type="number"
                                        step="0.5"
                                        min="0"
                                        max="100"
                                        value={editProfileData.billing.annualDiscountPercent || ''}
                                        onChange={e => setEditProfileData({
                                            ...editProfileData,
                                            billing: { ...editProfileData.billing, annualDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }
                                        })}
                                        className="w-full px-4 py-3 bg-white rounded-xl border border-slate-200 font-bold text-xs outline-none"
                                        placeholder="Ex: 15"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Dia do Vencimento (1-31)</label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="31"
                                        value={editProfileData.billing.dueDay || 10}
                                        onChange={e => {
                                            const day = Math.min(31, Math.max(1, Number(e.target.value) || 1));
                                            const recalc = computeInitialNextDueAt(day, editProfileData.billing.billingCycle);
                                            setEditProfileData({
                                                ...editProfileData,
                                                billing: {
                                                    ...editProfileData.billing,
                                                    dueDay: day,
                                                    nextDueDate: timestampToDateInput(recalc)
                                                }
                                            });
                                        }}
                                        className="w-full px-4 py-3 bg-white rounded-xl border border-slate-200 font-bold text-xs outline-none"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                                <div className="space-y-1.5">
                                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Próximo Vencimento</label>
                                    <input
                                        type="date"
                                        value={editProfileData.billing.nextDueDate}
                                        onChange={e => setEditProfileData({
                                            ...editProfileData,
                                            billing: { ...editProfileData.billing, nextDueDate: e.target.value }
                                        })}
                                        className="w-full px-4 py-3 bg-white rounded-xl border border-slate-200 font-bold text-xs outline-none"
                                    />
                                </div>
                                <div className="p-3 bg-emerald-50 border border-emerald-100 rounded-xl text-xs text-emerald-900">
                                    {(() => {
                                        const c = calculateBillingCharge(editProfileData.billing);
                                        return (
                                            <div className="space-y-0.5">
                                                <div className="font-black">
                                                    Cobrança {c.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensal'}: R$ {c.finalAmount.toFixed(2).replace('.', ',')}
                                                </div>
                                                {c.billingCycle === 'ANNUAL' && c.discountAmount > 0 && (
                                                    <div className="text-[10px] text-emerald-700">
                                                        12x R$ {c.monthlyFee.toFixed(2).replace('.', ',')} com {c.annualDiscountPercent}% de desconto (-R$ {c.discountAmount.toFixed(2).replace('.', ',')})
                                                    </div>
                                                )}
                                                {editProfileData.billing.lastPaidAt && (
                                                    <div className="text-[10px] text-emerald-700">
                                                        Último pagamento: {new Date(editProfileData.billing.lastPaidAt).toLocaleDateString('pt-BR')}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-4 pt-4 border-t border-slate-100">
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2">
                            <Trash2 size={16} className="text-red-500" /> Limpeza e Manutenção de Históricos
                        </h3>
                        <div className="p-6 bg-slate-50 rounded-2xl border border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                            <div className="space-y-1">
                                <span className="block text-xs font-bold text-slate-700">Limpeza de Dados Antigos</span>
                                <span className="block text-[11px] text-slate-400 leading-relaxed max-w-xl">
                                    Remove permanentemente pedidos finalizados, sessões de caixa fechadas e movimentações de caixa anteriores a <strong>{editProfileData.dataRetentionDays || 40} dias</strong> para liberar espaço e otimizar a performance desta unidade. O saldo de cashback dos clientes será preservado intacto.
                                </span>
                            </div>
                            <button
                                type="button"
                                onClick={handleManualCleanup}
                                disabled={isCleaning}
                                className="flex items-center justify-center gap-2 px-6 py-4 bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50 transition-colors rounded-xl text-xs font-bold whitespace-nowrap self-stretch md:self-auto"
                            >
                                {isCleaning ? (
                                    <Loader2 size={16} className="animate-spin" />
                                ) : (
                                    <Trash2 size={16} />
                                )}
                                Limpar Históricos Agora
                            </button>
                        </div>

                        {/* Limpeza de Clientes Inativos */}
                        <div className="p-6 bg-slate-50 rounded-2xl border border-slate-100 space-y-4">
                            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                                <div className="space-y-1">
                                    <span className="block text-xs font-bold text-slate-700">Limpeza de Clientes Inativos</span>
                                    <span className="block text-[11px] text-slate-400 leading-relaxed max-w-xl">
                                        Exclua permanentemente clientes cadastrados que não realizam compras ou movimentações no sistema pelo tempo selecionado para reduzir o uso de armazenamento.
                                    </span>
                                </div>
                                <div className="w-full md:w-auto flex flex-col sm:flex-row gap-3 items-stretch sm:items-center self-stretch md:self-auto">
                                    <select
                                        value={inactivityDays}
                                        onChange={(e) => {
                                            setInactivityDays(Number(e.target.value));
                                            setAnalyzedCount(null);
                                            setInactiveCustIds([]);
                                        }}
                                        className="px-4 py-3 bg-white rounded-xl border border-slate-200 outline-none font-bold text-xs text-slate-700 focus:border-slate-400"
                                    >
                                        <option value={30}>30 dias (1 mês)</option>
                                        <option value={60}>60 dias (2 meses)</option>
                                        <option value={90}>90 dias (3 meses)</option>
                                        <option value={180}>180 dias (6 meses)</option>
                                        <option value={365}>365 dias (1 ano)</option>
                                    </select>
                                    <button
                                        type="button"
                                        onClick={handleAnalyzeInactiveCustomers}
                                        disabled={isAnalyzing || isDeleting}
                                        className="flex items-center justify-center gap-2 px-6 py-4 bg-slate-200 hover:bg-slate-300 disabled:opacity-50 transition-colors rounded-xl text-xs font-bold whitespace-nowrap"
                                    >
                                        {isAnalyzing ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                                        {isAnalyzing ? "Analisando..." : "Analisar Inativos"}
                                    </button>
                                </div>
                            </div>

                            {analyzedCount !== null && (
                                <div className="p-4 rounded-xl border animate-scale-up space-y-3 bg-rose-50 border-rose-100 text-rose-950">
                                    <div className="flex items-start gap-2 text-xs leading-relaxed">
                                        <ShieldAlert className="text-rose-500 shrink-0 mt-0.5" size={16} />
                                        <div>
                                            <p className="font-bold">Análise Concluída</p>
                                            <p className="text-rose-700 mt-1">
                                                {analyzedCount === 0 ? (
                                                    "Nenhum cliente inativo foi encontrado para o período de tempo selecionado."
                                                ) : (
                                                    `Encontramos ${analyzedCount} ${analyzedCount === 1 ? 'cliente inativo' : 'clientes inativos'} que não fazem nenhuma movimentação há mais de ${inactivityDays} dias.`
                                                )}
                                            </p>
                                        </div>
                                    </div>

                                    {analyzedCount > 0 && (
                                        <button
                                            type="button"
                                            onClick={handleDeleteInactiveCustomers}
                                            disabled={isDeleting}
                                            className="w-full py-4 bg-rose-600 text-white rounded-xl font-black text-xs uppercase tracking-wider hover:bg-rose-700 transition-colors shadow-lg shadow-rose-600/10 flex items-center justify-center gap-2"
                                        >
                                            {isDeleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                                            {isDeleting ? "Excluindo..." : `Confirmar Exclusão de ${analyzedCount} Clientes`}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="pt-6">
                        <button disabled={isSaving} type="submit" className="px-10 py-4 bg-primary text-white rounded-2xl font-bold shadow-xl flex items-center justify-center gap-2 hover:bg-black transition-all">
                            {isSaving ? <Loader2 className="animate-spin" size={20} /> : <Save size={20} />} Salvar Alterações
                        </button>
                    </div>
                </form>
             </div>
           ) : activeSubTab === 'equipe' ? (
             <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 animate-scale-up">
               <div className="lg:col-span-5 bg-white rounded-xl p-5 sm:p-6 border border-slate-200 h-fit">
                 <h2 className="text-base font-bold text-slate-900 mb-5 pb-3 border-b border-slate-100 flex items-center gap-2">
                   <UserPlus size={18} className="text-slate-500" /> Novo acesso administrativo
                 </h2>
                 <form onSubmit={handleAddWaitstaff} className="space-y-6">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Nome do Usuário</label>
                      <input required type="text" value={newUserFormData.name} onChange={e => setNewUserFormData({...newUserFormData, name: e.target.value})} className="w-full px-5 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" placeholder="ex: gerente.unidade" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Senha de Acesso</label>
                      <input required type="text" value={newUserFormData.password} onChange={e => setNewUserFormData({...newUserFormData, password: e.target.value})} className="w-full px-5 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" placeholder="Defina a senha" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Cargo / Nível</label>
                      <div className="grid grid-cols-2 gap-3 bg-slate-50 p-1.5 rounded-2xl">
                        <button type="button" onClick={() => setNewUserFormData({...newUserFormData, role: 'ATENDENTE'})} className={`py-3 rounded-xl text-[10px] font-black uppercase transition-all ${newUserFormData.role === 'ATENDENTE' ? 'bg-white shadow-sm text-primary' : 'text-slate-400'}`}>Atendente</button>
                        <button type="button" onClick={() => setNewUserFormData({...newUserFormData, role: 'GERENTE'})} className={`py-3 rounded-xl text-[10px] font-black uppercase transition-all ${newUserFormData.role === 'GERENTE' ? 'bg-white shadow-sm text-primary' : 'text-slate-400'}`}>Gerente</button>
                      </div>
                    </div>
                    <button type="submit" className="w-full py-5 bg-primary text-white rounded-[1.8rem] font-bold shadow-xl hover:bg-black transition-all mt-4">
                      Criar Acesso Unidade
                    </button>
                 </form>
               </div>

               <div className="lg:col-span-7 bg-white rounded-xl p-5 sm:p-6 border border-slate-200 min-h-[360px]">
                 <h2 className="text-base font-bold text-slate-900 mb-5 pb-3 border-b border-slate-100 flex items-center gap-2">
                    <Users size={18} className="text-slate-500" /> Acessos cadastrados
                 </h2>
                 <div className="space-y-4">
                    {(storeWaitstaff || []).length === 0 ? (
                      <div className="py-20 text-center text-slate-300 italic">Nenhum usuário administrativo para esta loja.</div>
                    ) : storeWaitstaff.map((user, idx) => (
                      <div key={user.id || idx} className="p-6 bg-slate-50 rounded-3xl border border-slate-100 flex items-center gap-5 group">
                        <div className={`p-4 rounded-2xl ${user.role === 'GERENTE' ? 'bg-orange-100 text-orange-600' : 'bg-blue-100 text-blue-600'}`}>
                          <Key size={24} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-slate-800">{user.name}</h4>
                          <div className="flex items-center gap-3 mt-1">
                            <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">{user.role}</span>
                            <span className="text-[9px] font-bold text-slate-300">|</span>
                            <div className="flex items-center gap-1.5">
                               <span className="text-[10px] font-mono font-bold text-slate-500">
                                 {showPasswords[user.id] ? user.password : '••••••••'}
                               </span>
                               <button onClick={() => togglePasswordVisibility(user.id)} className="p-1 text-slate-300 hover:text-primary">
                                 {showPasswords[user.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                               </button>
                            </div>
                          </div>
                        </div>
                        <button onClick={() => handleDeleteWaitstaff(user.id)} className="p-4 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all">
                          <Trash2 size={20} />
                        </button>
                      </div>
                    ))}
                 </div>
               </div>
             </div>
           ) : (activeSubTab as any) === 'inventario' ? (
             <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-scale-up">
               <div className="lg:col-span-4 bg-white rounded-[3rem] p-8 shadow-xl border border-slate-100 h-fit">
                 <h2 className="text-xl font-bold text-slate-800 mb-6 flex items-center gap-2">
                   <Layers className="text-secondary" /> Categorias
                 </h2>
                 <div className="flex gap-2 mb-6">
                   <input 
                     type="text" 
                     value={newCatName} 
                     onChange={e => setNewCatName(e.target.value)}
                     placeholder="Nova categoria..."
                     className="flex-1 px-4 py-3 bg-slate-50 rounded-xl outline-none font-medium border border-slate-100 focus:border-secondary transition-all"
                   />
                   <button onClick={handleAddCategory} className="p-3 bg-secondary text-primary rounded-xl font-bold">
                     <Plus />
                   </button>
                 </div>
                 <div className="space-y-2">
                   {(storeCategories || []).map((cat, idx) => (
                     <div key={cat.id || idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl group">
                       <span className="font-bold text-slate-700">{cat.name}</span>
                       <button onClick={() => handleDeleteCategory(cat.id)} className="p-2 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all">
                         <Trash2 size={16} />
                       </button>
                     </div>
                   ))}
                 </div>
               </div>

               <div className="lg:col-span-8 bg-white rounded-[3rem] p-8 shadow-xl border border-slate-100 min-h-[500px]">
                  <div className="flex items-center justify-between mb-8">
                    <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                      <Package className="text-secondary" /> Produtos da Loja
                    </h2>
                    <button onClick={() => setShowProductForm(true)} className="px-5 py-2.5 bg-primary text-white rounded-xl font-bold text-xs flex items-center gap-2">
                      <Plus size={16} /> Novo Produto
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(storeProducts || []).length === 0 ? (
                      <div className="col-span-full py-20 text-center text-slate-300 italic">Nenhum produto cadastrado nesta loja.</div>
                    ) : storeProducts.map((prod, idx) => (
                      <div key={prod.id || idx} className="p-4 bg-slate-50 rounded-2xl border border-slate-100 flex items-center gap-4 group">
                        {prod.imageUrl ? (
                           <img src={prod.imageUrl || undefined} className="w-16 h-16 rounded-xl object-cover" alt={prod.name} />
                        ) : (
                           <div className="w-16 h-16 rounded-xl bg-slate-200 flex items-center justify-center text-slate-400"><Package size={24} /></div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-slate-800 truncate">{prod.name}</h4>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{prod.category}</p>
                          <p className="text-sm font-bold text-secondary">R$ {Number(prod.price || 0).toFixed(2)}</p>
                        </div>
                        <button onClick={() => handleDeleteProduct(prod.id)} className="p-3 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all">
                          <Trash2 size={18} />
                        </button>
                      </div>
                    ))}
                  </div>
               </div>
             </div>
           ) : null}
        </div>

        {showProductForm && (
          <div className="fixed inset-0 z-[110] bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-6 text-zinc-900">
            <div className="bg-white w-full max-w-lg rounded-[3rem] shadow-2xl animate-scale-up overflow-hidden">
               <div className="p-8 border-b bg-slate-50 flex items-center justify-between">
                 <h3 className="text-2xl font-bold text-slate-800">Novo Produto</h3>
                 <button onClick={() => setShowProductForm(false)} className="text-slate-300 hover:text-slate-500"><X /></button>
               </div>
               <form 
                 onSubmit={handleSaveProduct} 
                 onKeyDown={(e) => {
                   if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
                     e.preventDefault();
                   }
                 }}
                 className="p-8 space-y-4"
               >
                 <div className="flex gap-4 items-center mb-4">
                    <div 
                      onClick={() => productImgInputRef.current?.click()}
                      className="w-24 h-24 bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200 flex flex-col items-center justify-center cursor-pointer overflow-hidden relative shadow-inner"
                    >
                      {productFormData.imageUrl ? <img src={productFormData.imageUrl || undefined} className="w-full h-full object-cover" alt="Thumb" /> : <Camera className="text-slate-300" />}
                      <input type="file" ref={productImgInputRef} onChange={(e) => handleFileChange(e, 'product')} className="hidden" accept="image/*" />
                    </div>
                    <div className="flex-1 space-y-4">
                       <input required type="text" placeholder="Nome do Produto" value={productFormData.name} onChange={e => setProductFormData({...productFormData, name: e.target.value})} className="w-full px-4 py-3 bg-slate-50 rounded-xl outline-none border border-slate-100 font-bold" />
                       <input required type="number" step="0.01" placeholder="Preço (R$)" value={productFormData.price || ''} onChange={e => setProductFormData({...productFormData, price: Number(e.target.value)})} className="w-full px-4 py-3 bg-slate-50 rounded-xl outline-none border border-slate-100 font-bold" />
                    </div>
                 </div>
                 <div className="space-y-4">
                   <textarea placeholder="Descrição curta..." value={productFormData.description} onChange={e => setProductFormData({...productFormData, description: e.target.value})} className="w-full px-4 py-3 bg-slate-50 rounded-xl outline-none border border-slate-100 h-24 resize-none font-medium" />
                   <select required value={productFormData.category} onChange={e => setProductFormData({...productFormData, category: e.target.value})} className="w-full px-4 py-4 bg-slate-50 rounded-xl outline-none border border-slate-100 font-bold">
                     <option value="">Selecione a Categoria</option>
                     {(storeCategories || []).map((cat, idx) => <option key={cat.id || idx} value={cat.name}>{cat.name}</option>)}
                   </select>
                 </div>
                 <div className="pt-6 flex gap-4">
                   <button type="button" onClick={() => setShowProductForm(false)} className="flex-1 font-bold text-slate-400">Cancelar</button>
                   <button type="submit" className="flex-[2] py-4 bg-primary text-white rounded-2xl font-bold shadow-xl">Salvar Produto</button>
                 </div>
               </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-slate-900 text-white sticky top-0 z-40 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-white/10 rounded-lg flex items-center justify-center text-white shrink-0">
              <ShieldCheck size={18} />
            </div>
            <span className="font-bold text-base tracking-tight whitespace-nowrap shrink-0">
              Painel Master
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {firebaseUser?.email && (
              <span className="hidden lg:inline text-xs text-slate-400 truncate max-w-[200px]">
                {firebaseUser.email}
              </span>
            )}
            <button
              onClick={openGlobalSettings}
              className="min-h-[40px] px-3 sm:px-3.5 text-xs sm:text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Settings size={16} />
              <span className="hidden sm:inline">Configurações</span>
            </button>
            <button
              onClick={handleLogout}
              className="min-h-[40px] px-3 text-xs sm:text-sm font-medium text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Page Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Lojas cadastradas
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Gerencie acessos, cobranças e manutenção de cada unidade.
            </p>
          </div>
          <button
            onClick={() => setShowModal(true)}
            className="min-h-[44px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus size={18} /> Nova loja
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="bg-white rounded-xl border border-slate-200 grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200 overflow-hidden">
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Total de lojas</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{storeMetrics.total}</p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Ativas</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{storeMetrics.active}</p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Bloqueadas ou vencidas</p>
            <p className="text-2xl font-bold text-red-700 mt-1 tabular-nums">{storeMetrics.blocked}</p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-xs font-medium text-slate-500">Pedidos no mês</p>
            <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{storeMetrics.orders}</p>
          </div>
        </div>

        {/* Search & Controls Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Buscar por nome ou slug da loja..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-slate-400 focus:ring-2 focus:ring-slate-900/5 transition-colors"
            />
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto no-scrollbar">
              {[
                { id: 'all', label: 'Todas' },
                { id: 'active', label: 'Ativas' },
                { id: 'blocked', label: 'Bloqueadas' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id as 'all' | 'active' | 'blocked')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="hidden sm:flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                title="Visualização em grade"
                className={`p-2 rounded-md transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <LayoutGrid size={16} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="Visualização em lista"
                className={`p-2 rounded-md transition-colors ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* Store List / Grid */}
        {loading ? (
          <div className="bg-white rounded-xl border border-slate-200 py-24 flex flex-col items-center justify-center gap-3">
            <Loader2 className="animate-spin text-slate-400" size={28} />
            <p className="text-sm text-slate-500">Carregando lojas...</p>
          </div>
        ) : filteredStores.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 py-20 px-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Store size={22} />
            </div>
            <p className="text-sm font-semibold text-slate-800">Nenhuma loja encontrada</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {searchTerm || statusFilter !== 'all'
                ? 'Ajuste os filtros ou o termo de busca para visualizar outras unidades.'
                : 'Cadastre a primeira loja parceira para começar.'}
            </p>
            {!searchTerm && statusFilter === 'all' && (
              <button
                onClick={() => setShowModal(true)}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white rounded-lg text-sm font-medium hover:bg-slate-800 transition-colors"
              >
                <Plus size={16} /> Nova loja
              </button>
            )}
          </div>
        ) : viewMode === 'list' ? (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Loja</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Pedidos/mês</th>
                    <th className="py-3 px-4">Assinatura</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredStores.map((store) => {
                    const billingStatus = getStoreBillingStatus(store.settings, store.isActive);
                    const isCardLocked = !store.isActive || billingStatus.isBlockedByBilling;
                    return (
                      <tr key={store.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3 min-w-0">
                            {store.logoUrl ? (
                              <img
                                src={store.logoUrl}
                                className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                                alt={store.name}
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                <Store size={18} />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{store.name}</p>
                              <p className="text-xs font-mono text-slate-500 truncate">/{store.slug}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${
                              isCardLocked ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {isCardLocked
                              ? billingStatus.isOverdue
                                ? 'Vencida / Bloqueada'
                                : 'Suspensa'
                              : 'Ativa'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {storeOrdersCount[store.id] || 0}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="text-xs">
                              <p className="font-medium text-slate-800 tabular-nums">
                                {billingStatus.isAutoBillingActive
                                  ? `${billingStatus.cycleLabel} · R$ ${billingStatus.charge.finalAmount.toFixed(2).replace('.', ',')}`
                                  : 'Inativa'}
                              </p>
                              <p className="text-slate-500">
                                {billingStatus.isAutoBillingActive
                                  ? billingStatus.isOverdue
                                    ? `Venceu ${billingStatus.formattedDueDate}`
                                    : `Vence ${billingStatus.formattedDueDate}`
                                  : billingStatus.charge.finalAmount > 0
                                    ? `R$ ${billingStatus.charge.finalAmount.toFixed(2).replace('.', ',')}`
                                    : 'Sem plano'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleStoreAutoBilling(store)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                                billingStatus.isAutoBillingActive
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {billingStatus.isAutoBillingActive ? 'Ativa' : 'Ativar'}
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                            <a
                              href={`/#/login?loja=${encodeURIComponent(store.slug)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5"
                            >
                              Painel <ExternalLink size={12} />
                            </a>
                            <button
                              onClick={() => handleManageContent(store)}
                              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Gerenciar unidade"
                            >
                              <Edit2 size={15} />
                            </button>
                            <button
                              onClick={() => toggleStoreStatus(store)}
                              className={`p-2 rounded-lg transition-colors ${
                                store.isActive
                                  ? 'text-slate-600 hover:text-red-600 hover:bg-red-50'
                                  : 'text-emerald-600 hover:bg-emerald-50'
                              }`}
                              title={store.isActive ? 'Bloquear loja' : 'Reativar loja'}
                            >
                              {store.isActive ? <Lock size={15} /> : <Unlock size={15} />}
                            </button>
                            <button
                              onClick={() => handleBackupStore(store)}
                              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Fazer backup"
                            >
                              <Download size={15} />
                            </button>
                            <button
                              onClick={() => handleDeleteStore(store.id)}
                              className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="Excluir loja"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {filteredStores.map((store) => {
              const billingStatus = getStoreBillingStatus(store.settings, store.isActive);
              const isCardLocked = !store.isActive || billingStatus.isBlockedByBilling;
              return (
                <article
                  key={store.id}
                  className={`bg-white rounded-xl border transition-colors flex flex-col overflow-hidden ${
                    isCardLocked
                      ? 'border-red-200'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="p-5 flex flex-col flex-1">
                    {/* Identity header */}
                    <div className="flex items-start gap-3.5">
                      {store.logoUrl ? (
                        <img
                          src={store.logoUrl}
                          className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                          alt={store.name}
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                          <Store size={20} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-base text-slate-900 truncate leading-snug">
                          {store.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                          <span className="font-mono truncate max-w-[140px]">/{store.slug}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums whitespace-nowrap">
                            {storeOrdersCount[store.id] || 0} pedidos/mês
                          </span>
                        </div>
                        {isCardLocked && (
                          <p className="text-xs font-semibold text-red-700 mt-1 flex items-center gap-1">
                            <AlertTriangle size={12} />
                            {billingStatus.isOverdue ? 'Vencida / Bloqueada' : 'Loja suspensa'}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Billing row */}
                    <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800 truncate tabular-nums">
                          {billingStatus.isAutoBillingActive
                            ? `${billingStatus.cycleLabel} · R$ ${billingStatus.charge.finalAmount.toFixed(2).replace('.', ',')}`
                            : 'Cobrança automática inativa'}
                        </p>
                        <p
                          className={`text-xs mt-0.5 ${
                            !billingStatus.isAutoBillingActive
                              ? 'text-slate-500'
                              : billingStatus.isOverdue
                                ? 'text-red-600 font-medium'
                                : billingStatus.isExpiringSoon
                                  ? 'text-amber-700 font-medium'
                                  : 'text-slate-500'
                          }`}
                        >
                          {!billingStatus.isAutoBillingActive
                            ? billingStatus.charge.finalAmount > 0
                              ? `Plano: R$ ${billingStatus.charge.finalAmount.toFixed(2).replace('.', ',')}`
                              : 'Sem valor configurado'
                            : billingStatus.isOverdue
                              ? `Venceu em ${billingStatus.formattedDueDate}`
                              : billingStatus.isExpiringSoon
                                ? `Vence em ${billingStatus.daysRemaining}d (${billingStatus.formattedDueDate})`
                                : `Vence ${billingStatus.formattedDueDate} (dia ${billingStatus.billing.dueDay})`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleStoreAutoBilling(store)}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 transition-colors border whitespace-nowrap ${
                          billingStatus.isAutoBillingActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                        title={
                          billingStatus.isAutoBillingActive
                            ? 'Desativar cobrança automática desta loja'
                            : 'Ativar cobrança automática desta loja'
                        }
                      >
                        {billingStatus.isAutoBillingActive ? 'Ativa' : 'Ativar'}
                      </button>
                    </div>

                    {/* Primary & Secondary Actions */}
                    <div className="mt-4 pt-4 border-t border-slate-100 space-y-2 mt-auto">
                      <a
                        href={`/#/login?loja=${encodeURIComponent(store.slug)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold text-sm transition-colors"
                      >
                        <LayoutDashboard size={16} /> Acessar painel da loja
                      </a>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => handleManageContent(store)}
                          className="min-h-[42px] flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-slate-200 text-slate-700 rounded-lg font-medium text-xs hover:bg-slate-50 transition-colors whitespace-nowrap"
                        >
                          <Edit2 size={14} /> Gerenciar
                        </button>
                        <button
                          onClick={() => toggleStoreStatus(store)}
                          className={`min-h-[42px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg font-medium text-xs transition-colors border whitespace-nowrap ${
                            store.isActive
                              ? 'bg-white border-slate-200 text-red-600 hover:bg-red-50 hover:border-red-200'
                              : 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {store.isActive ? <Lock size={14} /> : <Unlock size={14} />}
                          {store.isActive ? 'Bloquear' : 'Reativar'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Compact Maintenance Footer */}
                  <div className="bg-slate-50 border-t border-slate-200 px-3 py-2 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleBackupStore(store)}
                        className="min-h-[36px] px-2.5 py-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <Download size={13} /> Backup
                      </button>
                      <label className="min-h-[36px] px-2.5 py-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap">
                        <Upload size={13} /> Restaurar
                        <input
                          type="file"
                          className="hidden"
                          accept=".json"
                          onChange={(e) => handleRestoreStore(e, store)}
                        />
                      </label>
                    </div>
                    <button
                      onClick={() => handleDeleteStore(store.id)}
                      className="min-h-[36px] px-2.5 py-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap"
                      title="Excluir loja permanentemente"
                    >
                      <Trash2 size={13} /> Excluir
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {showModal && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 text-slate-900">
          <div className="bg-white w-full max-w-2xl rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl animate-scale-up overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <h2 className="text-lg font-bold text-slate-900">Cadastrar nova loja</h2>
              <button onClick={() => setShowModal(false)} className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors"><X size={20}/></button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar">
              <form onSubmit={handleCreateStore} className="p-5 sm:p-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Nome Fantasia</label>
                    <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Slug Identificador</label>
                    <input 
                        type="text" 
                        value={formData.slug} 
                        onChange={e => {
                            const val = e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
                            setFormData({...formData, slug: val});
                        }} 
                        className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-bold border border-transparent focus:border-slate-200" 
                        placeholder="ex: unidade-centro" 
                    />
                    <p className="text-[10px] text-slate-400 ml-4">Use apenas letras minúsculas, números e hífens.</p>
                  </div>
                </div>

                <div className="space-y-4 pt-4 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-4">
                        <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2"><CreditCard size={16} className="text-emerald-600" /> Plano e Automação de Pagamento</h3>
                        <label className="flex items-center gap-2 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={formData.billing.isAutoBillingActive}
                                onChange={e => setFormData({ ...formData, billing: { ...formData.billing, isAutoBillingActive: e.target.checked } })}
                                className="w-4 h-4 accent-emerald-600"
                            />
                            <span className="text-xs font-black uppercase text-slate-700">Ativar</span>
                        </label>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Forma de Pagamento</label>
                            <select
                                value={formData.billing.paymentMethod}
                                onChange={e => setFormData({ ...formData, billing: { ...formData.billing, paymentMethod: e.target.value as EcosystemPaymentMethod } })}
                                className="w-full px-4 py-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-xs border border-transparent focus:border-slate-200"
                            >
                                <option value="BOTH">PIX + Cartão / Link Mercado Pago</option>
                                <option value="PIX">Somente PIX</option>
                                <option value="LINK_CHECKOUT">Somente Cartão / Link Mercado Pago</option>
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Periodicidade do Plano</label>
                            <select
                                value={formData.billing.billingCycle}
                                onChange={e => {
                                    const cycle = e.target.value as EcosystemBillingCycle;
                                    const recalc = computeInitialNextDueAt(formData.billing.dueDay, cycle);
                                    setFormData({
                                        ...formData,
                                        billing: {
                                            ...formData.billing,
                                            billingCycle: cycle,
                                            nextDueDate: timestampToDateInput(recalc)
                                        }
                                    });
                                }}
                                className="w-full px-4 py-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-xs border border-transparent focus:border-slate-200"
                            >
                                <option value="MONTHLY">Mensal</option>
                                <option value="ANNUAL">Anual (com desconto)</option>
                            </select>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Valor Mensalidade (R$)</label>
                            <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={formData.billing.monthlyFee || ''}
                                onChange={e => setFormData({ ...formData, billing: { ...formData.billing, monthlyFee: Number(e.target.value) || 0 } })}
                                className="w-full px-4 py-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-xs border border-transparent focus:border-slate-200"
                                placeholder="Ex: 99.90"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Desconto Anual (%)</label>
                            <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="100"
                                value={formData.billing.annualDiscountPercent || ''}
                                onChange={e => setFormData({ ...formData, billing: { ...formData.billing, annualDiscountPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) } })}
                                className="w-full px-4 py-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-xs border border-transparent focus:border-slate-200"
                                placeholder="Ex: 15"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">Dia Vencimento (1-31)</label>
                            <input
                                type="number"
                                min="1"
                                max="31"
                                value={formData.billing.dueDay || 10}
                                onChange={e => {
                                    const day = Math.min(31, Math.max(1, Number(e.target.value) || 1));
                                    const recalc = computeInitialNextDueAt(day, formData.billing.billingCycle);
                                    setFormData({
                                        ...formData,
                                        billing: {
                                            ...formData.billing,
                                            dueDay: day,
                                            nextDueDate: timestampToDateInput(recalc)
                                        }
                                    });
                                }}
                                className="w-full px-4 py-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-xs border border-transparent focus:border-slate-200"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                        <div className="space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-2">1º Vencimento</label>
                            <input
                                type="date"
                                value={formData.billing.nextDueDate}
                                onChange={e => setFormData({ ...formData, billing: { ...formData.billing, nextDueDate: e.target.value } })}
                                className="w-full px-4 py-3.5 bg-slate-50 rounded-2xl outline-none font-bold text-xs border border-transparent focus:border-slate-200"
                            />
                        </div>
                        <div className="p-3.5 bg-emerald-50 border border-emerald-100 rounded-2xl text-xs text-emerald-900">
                            {(() => {
                                const c = calculateBillingCharge(formData.billing);
                                return (
                                    <div>
                                        <span className="font-black block">
                                            Total {c.billingCycle === 'ANNUAL' ? 'Anual' : 'Mensal'}: R$ {c.finalAmount.toFixed(2).replace('.', ',')}
                                        </span>
                                        {c.billingCycle === 'ANNUAL' && c.discountAmount > 0 && (
                                            <span className="text-[10px] text-emerald-700">
                                                Desconto de {c.annualDiscountPercent}% aplicado (-R$ {c.discountAmount.toFixed(2).replace('.', ',')})
                                            </span>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                </div>

                <div className="space-y-4 pt-4 border-t border-slate-100">
                    <h3 className="text-sm font-bold text-slate-500 uppercase tracking-widest flex items-center gap-2"><Zap size={16} /> Banco de Dados Dedicado (Opcional)</h3>
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Database URL</label>
                        <input type="text" value={formData.dbUrl} onChange={e => setFormData({...formData, dbUrl: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-mono text-xs border border-transparent focus:border-slate-200" placeholder="libsql://..." />
                    </div>
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Auth Token</label>
                        <input type="password" value={formData.dbAuthToken} onChange={e => setFormData({...formData, dbAuthToken: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-mono text-xs border border-transparent focus:border-slate-200" placeholder="ey..." />
                    </div>
                </div>
                <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Logotipo</label>
                    <div onClick={() => fileInputRef.current?.click()} className="w-full h-32 bg-slate-50 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center cursor-pointer relative overflow-hidden shadow-inner border-slate-200">
                      {formData.logoUrl ? <img src={formData.logoUrl || undefined} className="w-full h-full object-cover" alt="Logo" /> : <Camera className="text-slate-300" />}
                      <input type="file" ref={fileInputRef} onChange={e => handleFileChange(e, 'store')} className="hidden" accept="image/*" />
                    </div>
                </div>
                <div className="pt-8 flex gap-4">
                  <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-4 text-slate-400 font-bold hover:bg-slate-50 rounded-2xl transition-colors">Cancelar</button>
                  <button disabled={isSaving} type="submit" className="flex-[2] py-4 bg-[#001F3F] text-white rounded-2xl font-bold shadow-xl hover:brightness-110 transition-all">
                    {isSaving ? <Loader2 className="animate-spin mx-auto" size={24}/> : 'Confirmar Cadastro'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {showGlobalSettings && (
        <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 text-slate-900">
          <div className="bg-white w-full max-w-2xl rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl animate-scale-up overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <h2 className="text-lg font-bold text-slate-900">Configurações globais</h2>
              <button onClick={() => setShowGlobalSettings(false)} className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors"><X size={20}/></button>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar">
              <form onSubmit={handleSaveGlobalSettings} className="p-5 sm:p-6 space-y-5">
                <div className="space-y-4 p-5 bg-blue-50/50 rounded-3xl border border-blue-100">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-blue-600 text-white rounded-xl">
                        <CreditCard size={20} />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-blue-950">Mercado Pago — Cobrança das Lojas</h3>
                        <p className="text-[11px] text-blue-800">Use suas credenciais do Mercado Pago para receber mensalidades e anuidades automaticamente.</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMasterMpConfig(prev => ({ ...prev, isActive: !prev.isActive }))}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${masterMpConfig.isActive ? 'bg-blue-600' : 'bg-gray-300'}`}
                    >
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${masterMpConfig.isActive ? 'translate-x-6' : 'translate-x-1'}`} />
                    </button>
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-blue-900 uppercase tracking-widest ml-2">Access Token (Chave Privada)</label>
                    <input
                      type="password"
                      value={masterMpConfig.accessToken}
                      onChange={e => setMasterMpConfig(prev => ({ ...prev, accessToken: e.target.value }))}
                      className="w-full px-5 py-3.5 bg-white rounded-2xl outline-none font-mono text-xs border border-blue-100 focus:border-blue-400"
                      placeholder={masterMpConfig.hasAccessToken ? `Salvo (${masterMpConfig.accessTokenPreview}) — cole novo para alterar` : 'APP_USR-...'}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-blue-900 uppercase tracking-widest ml-2">Public Key (Chave Pública)</label>
                    <input
                      type="text"
                      value={masterMpConfig.publicKey}
                      onChange={e => setMasterMpConfig(prev => ({ ...prev, publicKey: e.target.value }))}
                      className="w-full px-5 py-3.5 bg-white rounded-2xl outline-none font-mono text-xs border border-blue-100 focus:border-blue-400"
                      placeholder="APP_USR-..."
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-blue-900 uppercase tracking-widest ml-2">Assinatura Secreta do Webhook (Secret)</label>
                    <input
                      type="password"
                      value={masterMpConfig.webhookSecret}
                      onChange={e => setMasterMpConfig(prev => ({ ...prev, webhookSecret: e.target.value }))}
                      className="w-full px-5 py-3.5 bg-white rounded-2xl outline-none font-mono text-xs border border-blue-100 focus:border-blue-400"
                      placeholder={masterMpConfig.hasWebhookSecret ? 'Assinatura salva — cole nova para alterar' : 'Gerada no painel de Webhooks do Mercado Pago'}
                    />
                  </div>

                  <div className="p-3.5 bg-white rounded-2xl border border-blue-200 space-y-1.5">
                    <div className="text-[10px] font-black uppercase text-blue-900">URL de Webhook (Ecossistema)</div>
                    <div className="flex items-center gap-2">
                      <code className="text-[10px] font-mono break-all flex-1 text-blue-800">
                        {window.location.origin}/api/webhooks/ecosystem-mercadopago
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(`${window.location.origin}/api/webhooks/ecosystem-mercadopago`);
                          setCopiedWebhook(true);
                          setTimeout(() => setCopiedWebhook(false), 2000);
                        }}
                        className="p-2 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-xl"
                      >
                        {copiedWebhook ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-4 pt-4 border-t border-slate-100">
                    <div className="text-xs font-bold text-slate-600">Banco de Dados Principal (Master) — Opcional</div>
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Database URL (Turso)</label>
                        <input type="text" value={globalSettingsData.dbUrl} onChange={e => setGlobalSettingsData({...globalSettingsData, dbUrl: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-mono text-xs border border-transparent focus:border-slate-200" placeholder="libsql://..." />
                    </div>
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-4">Auth Token</label>
                        <input type="password" value={globalSettingsData.dbAuthToken} onChange={e => setGlobalSettingsData({...globalSettingsData, dbAuthToken: e.target.value})} className="w-full px-6 py-4 bg-slate-50 rounded-2xl outline-none font-mono text-xs border border-transparent focus:border-slate-200" placeholder="ey..." />
                    </div>
                </div>
                
                <div className="pt-4 flex gap-4">
                  <button type="button" onClick={() => setShowGlobalSettings(false)} className="flex-1 py-4 text-slate-400 font-bold hover:bg-slate-50 rounded-2xl transition-colors">Cancelar</button>
                  <button disabled={isSavingGlobal} type="submit" className="flex-[2] py-4 bg-[#001F3F] text-white rounded-2xl font-bold shadow-xl hover:brightness-110 transition-all">
                    {isSavingGlobal ? <Loader2 className="animate-spin mx-auto" size={24} /> : 'Salvar Configurações'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
