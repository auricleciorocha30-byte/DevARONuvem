
import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { 
  Lock, 
  LogIn, 
  Loader2, 
  AlertCircle, 
  ShieldCheck, 
  Mail, 
  Smartphone,
  ChefHat,
  UserRound,
  Tv,
  Store,
  ArrowRight,
  Monitor,
  Download,
  Share,
  PlusSquare,
  QrCode,
  Truck
} from 'lucide-react';

interface Props {
  onLoginSuccess: (user: any) => void;
}

export default function LoginPage({ onLoginSuccess }: Props) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'hub' | 'login'>('hub');
  
  useEffect(() => {
    if (searchParams.get('view') === 'login') {
      setView('login');
    }
    const target = searchParams.get('target');
    if (target) {
      setView('login');
      setIntendedDestination(target);
    }
    if (searchParams.get('role') === 'entregador') {
      setView('login');
      if (!target) setIntendedDestination('/entregas');
    }
    if (searchParams.get('role') === 'atendente') {
      setView('login');
      if (!target) setIntendedDestination('/atendimento');
    }
    if (searchParams.get('role') === 'pdv') {
      setView('login');
      if (!target) setIntendedDestination('/pdv');
    }
  }, [searchParams]);

  const [intendedDestination, setIntendedDestination] = useState<string | null>(null);
  
  const storeSlug = searchParams.get('loja');
  const lojaParam = storeSlug ? `?loja=${storeSlug}` : '';

  // PWA Install Logic
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [currentStoreId, setCurrentStoreId] = useState<string | null>(null);
  const [storeSettings, setStoreSettings] = useState<any>(null);

  useEffect(() => {
    const fetchSettings = async () => {
      if (storeSlug) {
        const { data } = await supabase.from('store_profiles').select('id, settings').eq('slug', storeSlug).maybeSingle();
        if (data) {
          setCurrentStoreId(data.id);
          if (data.settings) {
            setStoreSettings(data.settings);
          }
        }
      }
    };
    fetchSettings();
  }, [storeSlug]);

  useEffect(() => {
    const isIOSDevice = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    setIsIOS(isIOSDevice);

    if ((window as any).deferredPWAInstallPrompt) {
      setDeferredPrompt((window as any).deferredPWAInstallPrompt);
      setIsInstallable(true);
    }

    const onPromptAvailable = (e: any) => {
      setDeferredPrompt(e.detail || (window as any).deferredPWAInstallPrompt);
      setIsInstallable(true);
    };

    const handleBeforeInstallPrompt = (e: any) => {
      e.preventDefault();
      (window as any).deferredPWAInstallPrompt = e;
      setDeferredPrompt(e);
      setIsInstallable(true);
    };

    window.addEventListener('pwa-prompt-available', onPromptAvailable);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      window.removeEventListener('pwa-prompt-available', onPromptAvailable);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const handleInstallClick = async () => {
    const promptEvent = deferredPrompt || (window as any).deferredPWAInstallPrompt;
    if (promptEvent && typeof promptEvent.prompt === 'function') {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          setIsInstallable(false);
          setDeferredPrompt(null);
          (window as any).deferredPWAInstallPrompt = null;
        }
      } catch (err) {
        console.error(err);
      }
    } else {
      window.open(`${window.location.origin}/?auto_install=1`, '_blank');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      let currentStoreId = null;
      if (storeSlug) {
        // Ensure we are on Main DB to fetch profile
        (supabase as any).disconnectStore();
        
        const { data: storeData } = await supabase.from('store_profiles').select('id, dbUrl, dbAuthToken').eq('slug', storeSlug).maybeSingle();
        
        if (storeData) {
            currentStoreId = storeData.id;
            // Connect to specific DB if configured
            if (storeData.dbUrl && storeData.dbAuthToken) {
                (supabase as any).connectToStore(storeData.dbUrl, storeData.dbAuthToken);
            }
        }
      }

      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password.trim(),
        store_id: currentStoreId
      });

      if (authError) throw authError;

      if (authData.user) {
        const userData = {
          id: authData.user.id,
          name: authData.user.email || 'Usuário',
          role: authData.user.role,
          store_id: (authData.user as any).store_id
        };
        
        onLoginSuccess(userData);

        if (intendedDestination) {
          navigate(`${intendedDestination}${lojaParam}`);
        } else {
          if (userData.role === 'GERENTE') navigate(`/${lojaParam}`);
          else if (userData.role === 'ENTREGADOR') navigate(`/entregas${lojaParam}`);
          else navigate(`/atendimento${lojaParam}`);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao realizar login');
    } finally {
      setLoading(false);
    }
  };

  const handlePortalAction = (target: string, requiresAuth: boolean) => {
    if (requiresAuth) {
      const session = localStorage.getItem('gc-conveniencia-session-v2');
      if (session) {
        try {
            const user = JSON.parse(session);
            
            // Security: Check if user belongs to this store
            if (currentStoreId && user.store_id !== currentStoreId) {
                // Wrong store session. Treat as not logged in for this portal.
                setIntendedDestination(target);
                setView('login');
                return;
            }
            
            // PDV: Apenas Gerente e Atendente
            if (target === '/pdv') {
                if (user.role !== 'GERENTE' && user.role !== 'ATENDENTE') {
                    alert('Acesso ao PDV restrito a Gerentes e Atendentes.');
                    return;
                }
            }
            
            // Entregas: Apenas Gerente e Entregador
            if (target === '/entregas') {
                if (user.role !== 'GERENTE' && user.role !== 'ENTREGADOR') {
                    alert('Acesso ao Painel de Entregas restrito a Gerentes e Entregadores.');
                    return;
                }
            }

            // Atendimento: Apenas Gerente e Atendente
            if (target === '/atendimento') {
                if (user.role !== 'GERENTE' && user.role !== 'ATENDENTE') {
                    alert('Acesso ao Painel de Atendimento restrito a Gerentes e Atendentes.');
                    return;
                }
            }

            navigate(`${target}${lojaParam}`);
        } catch (e) {
            localStorage.removeItem('gc-conveniencia-session-v2');
            setIntendedDestination(target);
            setView('login');
        }
      } else {
        setIntendedDestination(target);
        setView('login');
        if (target === '/entregas') {
          const newSearchParams = new URLSearchParams(searchParams);
          newSearchParams.set('role', 'entregador');
          navigate({ search: newSearchParams.toString() }, { replace: true });
        } else if (target === '/atendimento') {
          const newSearchParams = new URLSearchParams(searchParams);
          newSearchParams.set('role', 'atendente');
          navigate({ search: newSearchParams.toString() }, { replace: true });
        }
      }
    } else {
      navigate(`${target}${lojaParam}`);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-8 sm:px-6 text-slate-900">
      <div className="w-full max-w-md space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          {/* Header */}
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Store size={22} />
            </div>
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                {intendedDestination === '/entregas' ? 'Portal do Entregador' : 'Acesso ao Sistema'}
              </h1>
              <p className="text-sm text-slate-500">
                Unidade <span className="font-mono text-slate-700 font-medium">{storeSlug || 'master'}</span>
                {storeSettings?.storeName ? ` · ${storeSettings.storeName}` : ''}
              </p>
            </div>
          </div>

          {view === 'hub' ? (
            <div className="space-y-5">
              <button
                onClick={() => { setIntendedDestination('/'); setView('login'); }}
                className="group w-full min-h-[64px] flex items-center gap-4 px-5 py-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl transition-colors text-left active:scale-[0.99]"
              >
                <div className="w-10 h-10 rounded-lg bg-white/10 text-amber-400 flex items-center justify-center shrink-0">
                  <ShieldCheck size={20} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-base text-white leading-tight">Gerência</h3>
                  <p className="text-xs text-slate-300 mt-0.5">Acessar painel administrativo</p>
                </div>
                <ArrowRight size={18} className="text-slate-400 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>

              {/* Instalação PWA */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <p className="text-xs font-medium text-slate-500 text-center">Aplicativo no dispositivo</p>

                {isInstallable ? (
                  <button
                    onClick={handleInstallClick}
                    className="w-full min-h-[48px] flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 rounded-xl font-medium text-sm transition-colors active:scale-[0.99]"
                  >
                    <span className="flex items-center gap-3">
                      <Download size={18} className="text-slate-700" />
                      <span>Instalar aplicativo</span>
                    </span>
                    <ArrowRight size={16} className="text-slate-400" />
                  </button>
                ) : isIOS ? (
                  <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2.5 text-center">
                    <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-800">
                      <Smartphone size={15} className="text-slate-600" />
                      <span>Instalar no iPhone</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed flex items-center justify-center gap-1.5 flex-wrap">
                      <span>Toque em</span>
                      <Share size={14} className="text-slate-700 inline" />
                      <span>e depois em</span>
                      <PlusSquare size={14} className="text-slate-700 inline" />
                      <span className="font-medium text-slate-800">Adicionar à Tela de Início</span>
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 text-center leading-relaxed">
                    Pronto para uso em celular ou computador. Use o Chrome para instalar como app.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5 animate-scale-up">
              {error && (
                <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 rounded-xl flex items-start gap-2.5 text-sm animate-shake">
                  <AlertCircle size={17} className="shrink-0 mt-0.5" />
                  <span className="flex-1 font-medium leading-snug">{error}</span>
                </div>
              )}

              <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2.5 text-xs text-slate-600">
                <Lock size={14} className="text-slate-500 shrink-0" />
                <span>
                  Acesso restrito · <span className="font-mono font-medium text-slate-800">{storeSlug || 'master'}</span>
                </span>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">Usuário</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                    <input
                      type="text"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-white border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-colors text-slate-900 text-sm"
                      placeholder="Nome de usuário"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">Senha</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full min-h-[48px] pl-10 pr-4 py-3 bg-white border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-colors text-slate-900 text-sm"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                <div className="pt-1 space-y-2.5">
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] bg-slate-900 hover:bg-slate-800 text-white py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {loading ? <Loader2 className="animate-spin" size={18} /> : (
                      <>
                        <span>Entrar</span>
                        <LogIn size={16} />
                      </>
                    )}
                  </button>
                  {intendedDestination !== '/entregas' && (
                    <button
                      type="button"
                      onClick={() => { setView('hub'); setIntendedDestination(null); setError(null); }}
                      className="w-full min-h-[44px] py-2.5 text-slate-500 hover:text-slate-800 font-medium text-sm transition-colors"
                    >
                      Voltar
                    </button>
                  )}
                </div>
              </form>

              {/* Instalação PWA para Entregador */}
              {intendedDestination === '/entregas' && (
                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-medium text-slate-500 text-center">Aplicativo do entregador</p>

                  {isInstallable ? (
                    <button
                      onClick={handleInstallClick}
                      className="w-full min-h-[48px] flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 rounded-xl font-medium text-sm transition-colors"
                    >
                      <span className="flex items-center gap-3">
                        <Download size={18} className="text-slate-700" />
                        <span>Instalar aplicativo</span>
                      </span>
                      <ArrowRight size={16} className="text-slate-400" />
                    </button>
                  ) : isIOS ? (
                    <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2 text-center">
                      <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-800">
                        <Smartphone size={15} className="text-slate-600" />
                        <span>Instalar no iPhone</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed flex items-center justify-center gap-1.5 flex-wrap">
                        <span>Toque em</span>
                        <Share size={14} className="text-slate-700 inline" />
                        <span>e depois em</span>
                        <PlusSquare size={14} className="text-slate-700 inline" />
                        <span className="font-medium text-slate-800">Adicionar à Tela de Início</span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 text-center leading-relaxed">
                      Use o Chrome no celular para instalar o app na tela inicial.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-4 text-xs text-slate-500">
          <a
            href="https://wa.me/5585987582159"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-slate-800 transition-colors font-medium"
          >
            <Smartphone size={14} className="text-emerald-600" />
            <span>Suporte via WhatsApp</span>
          </a>
        </div>
      </div>

      <style>{`
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-4px); }
          75% { transform: translateX(4px); }
        }
        .animate-shake { animation: shake 0.2s ease-in-out 0s 2; }
      `}</style>
    </div>
  );
}
