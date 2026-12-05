import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Lock,
  Clock,
  QrCode,
  CreditCard,
  Copy,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  X,
  ShieldCheck
} from 'lucide-react';
import { StoreProfile } from '../types';
import { StoreBillingStatus } from '../lib/billing';

interface StoreBillingModalProps {
  store: StoreProfile;
  billingStatus: StoreBillingStatus;
  embedded?: boolean;
  onClose?: () => void;
  onPaymentConfirmed: (updatedStore: StoreProfile) => void;
}

const formatBRL = (val: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

export const StoreBillingModal: React.FC<StoreBillingModalProps> = ({
  store,
  billingStatus,
  embedded = false,
  onClose,
  onPaymentConfirmed
}) => {
  const { billing, charge, isBlockedByBilling, isExpiringSoon, daysRemaining, formattedDueDate, cycleLabel } = billingStatus;
  const allowPix = billing.paymentMethod === 'PIX' || billing.paymentMethod === 'BOTH';
  const allowLink = billing.paymentMethod === 'LINK_CHECKOUT' || billing.paymentMethod === 'BOTH';

  const [selectedTab, setSelectedTab] = useState<'PIX' | 'LINK_CHECKOUT'>(
    allowPix ? 'PIX' : 'LINK_CHECKOUT'
  );
  const [loadingPix, setLoadingPix] = useState(false);
  const [loadingLink, setLoadingLink] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [pixData, setPixData] = useState<{
    id: string;
    qr_code: string;
    qr_code_base64: string;
    amount: number;
  } | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [confirmedSuccess, setConfirmedSuccess] = useState(false);
  const [isMasterConfigured, setIsMasterConfigured] = useState<boolean>(true);
  const confirmedRef = useRef(false);

  const handleConfirmSuccess = useCallback((updatedStore?: StoreProfile) => {
    if (confirmedRef.current) return;
    confirmedRef.current = true;
    setConfirmedSuccess(true);
    setErrorMsg(null);
    setStatusMessage('Pagamento aprovado! Liberando acesso da unidade...');

    const nextStore: StoreProfile = updatedStore
      ? updatedStore
      : {
          ...store,
          isActive: true
        };

    try {
      const slug = (nextStore.slug || store.slug || '').toLowerCase();
      if (slug) {
        localStorage.setItem(`store_profile_${slug}`, JSON.stringify(nextStore));
      }
    } catch {}

    setTimeout(() => {
      onPaymentConfirmed(nextStore);
    }, 900);
  }, [onPaymentConfirmed, store]);

  // Check if Master Mercado Pago integration is active when modal mounts
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/ecosystem-billing/public-status/${encodeURIComponent(store.id)}`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        setIsMasterConfigured(Boolean(data.isMasterPaymentConfigured));
        if (data.isActive && data.billing?.nextDueAt && data.billing.nextDueAt > Date.now() && isBlockedByBilling) {
          handleConfirmSuccess({
            ...store,
            isActive: true,
            settings: {
              ...store.settings,
              billing: data.billing
            }
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [store, isBlockedByBilling, handleConfirmSuccess]);

  const verifyPaymentById = useCallback(async (paymentId: string, silent = false) => {
    if (!paymentId || confirmedRef.current) return false;
    if (!silent) {
      setCheckingPayment(true);
      setErrorMsg(null);
    }
    try {
      const resp = await fetch(
        `/api/ecosystem-billing/verify-payment/${encodeURIComponent(paymentId)}?storeId=${encodeURIComponent(store.id)}`
      );
      const data = await resp.json();
      if (data?.approved && data?.store) {
        handleConfirmSuccess(data.store);
        return true;
      }
      if (!silent) {
        setStatusMessage(
          data?.status === 'pending' || data?.status === 'in_process'
            ? 'Pagamento ainda aguardando compensação no Mercado Pago.'
            : (data?.message || 'Pagamento ainda não confirmado.')
        );
      }
      return false;
    } catch {
      if (!silent) setErrorMsg('Erro ao verificar status do pagamento.');
      return false;
    } finally {
      if (!silent) setCheckingPayment(false);
    }
  }, [handleConfirmSuccess, store.id]);

  // Auto-poll PIX confirmation every 4s ONLY while tab is visible and QR code is active
  useEffect(() => {
    if (!pixData?.id || confirmedSuccess) return;

    const poll = () => {
      if (document.hidden || confirmedRef.current) return;
      verifyPaymentById(pixData.id, true);
    };

    const interval = setInterval(poll, 4000);
    return () => clearInterval(interval);
  }, [pixData?.id, confirmedSuccess, verifyPaymentById]);

  const handleGeneratePix = async () => {
    setLoadingPix(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const resp = await fetch('/api/ecosystem-billing/create-pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ storeId: store.id })
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data?.error || 'Não foi possível gerar o código PIX.');
        return;
      }
      setPixData({
        id: String(data.id),
        qr_code: data.qr_code || '',
        qr_code_base64: data.qr_code_base64 || '',
        amount: Number(data.amount || charge.finalAmount)
      });
    } catch {
      setErrorMsg('Falha de conexão ao gerar PIX.');
    } finally {
      setLoadingPix(false);
    }
  };

  const handleGenerateCheckoutLink = async () => {
    setLoadingLink(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      const resp = await fetch('/api/ecosystem-billing/create-preference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeId: store.id,
          returnOrigin: window.location.origin
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data?.init_point) {
        setErrorMsg(data?.error || 'Não foi possível gerar o link de pagamento.');
        return;
      }
      setCheckoutUrl(data.init_point);
    } catch {
      setErrorMsg('Falha de conexão ao gerar checkout.');
    } finally {
      setLoadingLink(false);
    }
  };

  const handleCheckStoreActivation = async () => {
    setCheckingPayment(true);
    setErrorMsg(null);
    setStatusMessage(null);
    try {
      if (pixData?.id) {
        const ok = await verifyPaymentById(pixData.id, false);
        if (ok) return;
      }
      const resp = await fetch(`/api/ecosystem-billing/public-status/${encodeURIComponent(store.id)}`);
      const data = await resp.json();
      if (data?.isActive && (!data.billing?.nextDueAt || data.billing.nextDueAt > Date.now())) {
        handleConfirmSuccess({
          ...store,
          isActive: true,
          settings: {
            ...store.settings,
            billing: data.billing
          }
        });
      } else {
        setStatusMessage('Ainda aguardando confirmação do pagamento para liberar a loja.');
      }
    } catch {
      setErrorMsg('Erro ao consultar status da assinatura.');
    } finally {
      setCheckingPayment(false);
    }
  };

  const handleCopyPix = async () => {
    if (!pixData?.qr_code) return;
    try {
      await navigator.clipboard.writeText(pixData.qr_code);
      setCopiedPix(true);
      setTimeout(() => setCopiedPix(false), 2500);
    } catch {}
  };

  const cardContent = (
    <div className="bg-white rounded-[2.5rem] shadow-2xl border border-slate-100 w-full max-w-lg overflow-hidden text-left">
      {/* Header */}
      <div className={`p-6 text-white relative ${isBlockedByBilling ? 'bg-gradient-to-r from-red-600 to-rose-700' : 'bg-gradient-to-r from-amber-500 to-orange-600'}`}>
        {!isBlockedByBilling && onClose && (
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-xl bg-white/15 hover:bg-white/25 transition-colors text-white"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        )}
        <div className="flex items-center gap-4 pr-8">
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            {isBlockedByBilling ? <Lock size={24} /> : <Clock size={24} />}
          </div>
          <div>
            <p className="text-[11px] font-black uppercase tracking-widest text-white/80">
              {store.name}
            </p>
            <h2 className="text-xl font-black leading-tight">
              {isBlockedByBilling
                ? 'Assinatura Vencida — Loja Bloqueada'
                : isExpiringSoon
                  ? `Vencimento em ${daysRemaining === 1 ? '1 dia' : `${daysRemaining ?? 0} dias`}`
                  : 'Renovação de Assinatura'}
            </h2>
          </div>
        </div>
        <p className="text-xs text-white/90 font-medium mt-3 leading-relaxed">
          {isBlockedByBilling
            ? 'O plano desta unidade venceu. Realize o pagamento abaixo para reativar automaticamente o sistema e o cardápio.'
            : 'Evite o bloqueio automático da unidade renovando sua assinatura antecipadamente.'}
        </p>
      </div>

      <div className="p-6 space-y-5">
        {/* Plan Summary */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Plano ({cycleLabel})</span>
            <span>Vencimento: <strong className="text-slate-800">{formattedDueDate}</strong></span>
          </div>
          {charge.discountAmount > 0 && (
            <div className="flex items-center justify-between text-xs text-emerald-700 font-bold">
              <span>Desconto Anual ({charge.annualDiscountPercent}%)</span>
              <span>- {formatBRL(charge.discountAmount)}</span>
            </div>
          )}
          <div className="flex items-center justify-between pt-2 border-t border-slate-200">
            <span className="text-xs font-black uppercase tracking-wider text-slate-600">Total a Pagar</span>
            <span className="text-2xl font-black text-slate-900">{formatBRL(charge.finalAmount)}</span>
          </div>
        </div>

        {confirmedSuccess ? (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center space-y-3">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 size={32} />
            </div>
            <h3 className="text-lg font-black text-emerald-900">Pagamento Confirmado!</h3>
            <p className="text-xs font-bold text-emerald-700">
              Unidade desbloqueada e renovada com sucesso.
            </p>
          </div>
        ) : !isMasterConfigured ? (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
            <AlertTriangle size={20} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-1">
              <p className="font-bold">Gateway de cobrança não configurado pelo administrador Master.</p>
              <p className="text-amber-700">Entre em contato com o administrador do ecossistema para regularizar ou configurar as credenciais do Mercado Pago.</p>
            </div>
          </div>
        ) : (
          <>
            {/* Payment Method Tabs */}
            {allowPix && allowLink && (
              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1.5 rounded-2xl">
                <button
                  type="button"
                  onClick={() => { setSelectedTab('PIX'); setErrorMsg(null); }}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                    selectedTab === 'PIX'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <QrCode size={16} className="text-emerald-600" />
                  PIX Instantâneo
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedTab('LINK_CHECKOUT'); setErrorMsg(null); }}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                    selectedTab === 'LINK_CHECKOUT'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  }`}
                >
                  <CreditCard size={16} className="text-sky-600" />
                  Link / Cartão
                </button>
              </div>
            )}

            {/* PIX Section */}
            {selectedTab === 'PIX' && allowPix && (
              <div className="space-y-4">
                {!pixData ? (
                  <button
                    type="button"
                    onClick={handleGeneratePix}
                    disabled={loadingPix || charge.finalAmount <= 0}
                    className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-2xl font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg transition-all"
                  >
                    {loadingPix ? <Loader2 size={18} className="animate-spin" /> : <QrCode size={18} />}
                    {loadingPix ? 'Gerando PIX...' : `Gerar QR Code PIX (${formatBRL(charge.finalAmount)})`}
                  </button>
                ) : (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4 text-center">
                    {pixData.qr_code_base64 && (
                      <img
                        src={`data:image/png;base64,${pixData.qr_code_base64}`}
                        alt="QR Code PIX"
                        className="w-48 h-48 mx-auto rounded-2xl border border-slate-200 bg-white p-2 object-contain"
                      />
                    )}
                    <div className="space-y-2 text-left">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 block">
                        PIX Copia e Cola
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          readOnly
                          value={pixData.qr_code}
                          className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono text-slate-700 select-all"
                        />
                        <button
                          type="button"
                          onClick={handleCopyPix}
                          className="px-4 py-2 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                          {copiedPix ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                          {copiedPix ? 'Copiado' : 'Copiar'}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-emerald-700 bg-emerald-50 py-2 px-3 rounded-xl">
                      <Loader2 size={14} className="animate-spin" />
                      Aguardando confirmação automática do PIX...
                    </div>

                    <button
                      type="button"
                      onClick={() => verifyPaymentById(pixData.id, false)}
                      disabled={checkingPayment}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
                    >
                      {checkingPayment ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                      Já paguei — Verificar Agora
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Checkout Link Section */}
            {selectedTab === 'LINK_CHECKOUT' && allowLink && (
              <div className="space-y-3">
                {!checkoutUrl ? (
                  <button
                    type="button"
                    onClick={handleGenerateCheckoutLink}
                    disabled={loadingLink || charge.finalAmount <= 0}
                    className="w-full py-4 bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white rounded-2xl font-black text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg transition-all"
                  >
                    {loadingLink ? <Loader2 size={18} className="animate-spin" /> : <CreditCard size={18} />}
                    {loadingLink ? 'Gerando Link Seguro...' : `Pagar com Cartão ou Link (${formatBRL(charge.finalAmount)})`}
                  </button>
                ) : (
                  <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4 space-y-3">
                    <p className="text-xs font-bold text-sky-900">
                      Link de pagamento Mercado Pago gerado com sucesso. Conclua o pagamento no ambiente seguro e retorne para liberar sua loja:
                    </p>
                    <a
                      href={checkoutUrl}
                      target="_top"
                      rel="noopener noreferrer"
                      className="w-full py-3.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-md transition-colors"
                    >
                      <ExternalLink size={16} />
                      Ir para Checkout Mercado Pago
                    </a>
                    <button
                      type="button"
                      onClick={handleCheckStoreActivation}
                      disabled={checkingPayment}
                      className="w-full py-3 bg-white border border-sky-200 hover:bg-sky-100 text-sky-900 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                    >
                      {checkingPayment ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                      Já conclui o pagamento — Atualizar Acesso
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {errorMsg && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-700 flex items-center gap-2">
            <AlertTriangle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMessage && !errorMsg && !confirmedSuccess && (
          <div className="p-3 bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 text-center">
            {statusMessage}
          </div>
        )}

        <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-slate-400 pt-1">
          <ShieldCheck size={14} className="text-emerald-600" />
          Pagamento processado com segurança via Mercado Pago
        </div>
      </div>
    </div>
  );

  if (embedded) {
    return cardContent;
  }

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      {cardContent}
    </div>
  );
};

export default StoreBillingModal;
