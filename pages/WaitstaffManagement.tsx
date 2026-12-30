
import React, { useState, useEffect } from 'react';
import { StoreSettings, Waitstaff, StoreProfile } from '../types';
import { Switch } from '../components/Switch';
import { 
  ShieldCheck, 
  CheckCircle2, 
  XCircle, 
  Printer, 
  UserPlus, 
  Trash2, 
  Users,
  Loader2,
  ShieldAlert,
  Crown,
  AlertCircle,
  Truck,
  Edit2,
  Save,
  X,
  RotateCcw,
  Percent
} from 'lucide-react';
import { supabase } from '../lib/supabase';

interface Props {
  currentStore: StoreProfile;
  settings: StoreSettings;
  onUpdateSettings: (s: StoreSettings) => void;
  ecosystemUsage?: { ordersThisMonth: number, productsCount: number, usersCount: number };
  refreshEcosystemUsage?: () => void;
}

const WaitstaffManagement: React.FC<Props> = ({ currentStore, settings, onUpdateSettings, ecosystemUsage, refreshEcosystemUsage }) => {
  const [staff, setStaff] = useState<Waitstaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<'GERENTE' | 'ATENDENTE' | 'ENTREGADOR'>('ATENDENTE');
  const [isSaving, setIsSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    fetchStaff();
  }, [currentStore.id]);

  const fetchStaff = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('waitstaff')
      .select('id, store_id, name, role, phone, password')
      .eq('store_id', currentStore.id)
      .order('role')
      .order('name');
    
    if (data) setStaff(data as Waitstaff[]);
    setLoading(false);
  };

  const togglePermission = (key: keyof StoreSettings) => {
    onUpdateSettings({ ...settings, [key]: !settings[key] });
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName || !newPass) return;
    
    if (!editingId && ecosystemUsage && settings?.maxUsers && ecosystemUsage.usersCount >= settings.maxUsers) {
        alert("Limite máximo de usuários atingido. Entre em contato com seu consultor para realizar um upgrade do seu plano.");
        return;
    }
    
    setIsSaving(true);
    try {
      if (editingId) {
        const { error } = await supabase.from('waitstaff').eq('id', editingId).update({
          name: newName, 
          password: newPass,
          phone: newPhone,
          role: newRole
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.from('waitstaff').insert([{ 
          store_id: currentStore.id,
          name: newName, 
          password: newPass,
          phone: newPhone,
          role: newRole 
        }]);
        if (error) throw error;
      }
      resetForm();
      fetchStaff();
      refreshEcosystemUsage?.();
    } catch (err: any) {
      alert(`Erro ao ${editingId ? 'editar' : 'adicionar'} colaborador: ` + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const resetForm = () => {
    setNewName('');
    setNewPass('');
    setNewPhone('');
    setNewRole('ATENDENTE');
    setEditingId(null);
  };

  const handleEditStaff = (member: Waitstaff) => {
    setNewName(member.name);
    setNewPass(member.password || '');
    setNewPhone(member.phone || '');
    setNewRole(member.role);
    setEditingId(member.id);
  };

  const handleDeleteStaff = async (id: string) => {
    if (!window.confirm("Remover este membro da equipe?")) return;
    await supabase.from('waitstaff').eq('id', id).delete();
    fetchStaff();
    refreshEcosystemUsage?.();
  };

  const handleUpdateCommission = (staffId: string, percentage: number) => {
    const currentCommissions = settings.waitstaffCommissions || {};
    onUpdateSettings({
      ...settings,
      waitstaffCommissions: {
        ...currentCommissions,
        [staffId]: percentage
      }
    });
  };

  return (
    <div className="space-y-6 max-w-5xl text-slate-900">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Equipe e Permissões</h1>
        <p className="text-slate-500 text-sm mt-0.5">Gerencie colaboradores, comissões e regras de alçada do atendimento.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Permissões */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Permissões de atendimento</h2>
              <p className="text-xs text-slate-500">Aplicáveis apenas ao cargo Atendente.</p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            <PermissionRow
              title="Finalizar pedidos"
              description="Permite marcar pedidos como entregues."
              checked={settings.canWaitstaffFinishOrder}
              onChange={() => togglePermission('canWaitstaffFinishOrder')}
            />
            <PermissionRow
              title="Cancelar ou excluir itens e pedidos"
              description="Permite cancelar, excluir pedidos ou remover itens."
              checked={settings.canWaitstaffCancelItems}
              onChange={() => togglePermission('canWaitstaffCancelItems')}
            />
            <PermissionRow
              title="Alterar pedidos lançados"
              description="Permite editar itens, quantidades ou dados de pedidos."
              checked={!!settings.canWaitstaffEditOrders}
              onChange={() => togglePermission('canWaitstaffEditOrders')}
            />
            <PermissionRow
              title="Devolução e estorno"
              description="Permite realizar devoluções ou estornos."
              checked={!!settings.canWaitstaffRefund}
              onChange={() => togglePermission('canWaitstaffRefund')}
            />

            <div className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="font-medium text-slate-900 text-sm">Desconto manual no PDV</h3>
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                    Permite aplicar desconto manual ao finalizar vendas no caixa.
                  </p>
                </div>
                <Switch
                  checked={!!settings.canWaitstaffGiveDiscount}
                  onChange={(checked) => {
                    const currentLimit = settings.waitstaffMaxDiscountPercent;
                    onUpdateSettings({
                      ...settings,
                      canWaitstaffGiveDiscount: checked,
                      waitstaffMaxDiscountPercent: checked
                        ? (currentLimit && currentLimit > 0 ? currentLimit : 10)
                        : currentLimit
                    });
                  }}
                />
              </div>

              {settings.canWaitstaffGiveDiscount ? (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-xs font-medium text-slate-700">
                      Limite sem senha de gerente
                    </label>
                    <div className="relative w-24 shrink-0">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        value={settings.waitstaffMaxDiscountPercent ?? 10}
                        onChange={(e) => {
                          const raw = parseFloat(e.target.value);
                          const clamped = isNaN(raw) ? 0 : Math.min(100, Math.max(0, raw));
                          onUpdateSettings({
                            ...settings,
                            waitstaffMaxDiscountPercent: clamped
                          });
                        }}
                        className="w-full min-h-[38px] py-1.5 pl-2.5 pr-7 text-sm font-semibold tabular-nums text-right bg-white border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 leading-snug">
                    {(settings.waitstaffMaxDiscountPercent ?? 0) >= 100
                      ? 'Liberado até 100% sem senha de gerente.'
                      : (settings.waitstaffMaxDiscountPercent ?? 0) > 0
                        ? `Até ${settings.waitstaffMaxDiscountPercent}% aplica direto; acima disso exige senha de gerente.`
                        : 'Limite em 0%: qualquer desconto exige senha de gerente.'}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-amber-800 bg-amber-50 px-3 py-2 rounded-lg border border-amber-200/70">
                  Bloqueado para atendentes: exige senha de gerente para descontos no PDV.
                </p>
              )}
            </div>
          </div>

          <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0 text-slate-400" />
            <span>Usuários com cargo Gerente têm acesso irrestrito.</span>
          </div>
        </section>

        {/* Equipe */}
        <section className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              {editingId ? <Edit2 size={18} /> : <UserPlus size={18} />}
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {editingId ? 'Editar colaborador' : 'Adicionar colaborador'}
              </h2>
              <p className="text-xs text-slate-500">Defina credenciais, função e comissão.</p>
            </div>
          </div>

          <form onSubmit={handleAddStaff} className="p-5 border-b border-slate-200 space-y-3.5">
            <input
              type="text"
              placeholder="Nome do colaborador"
              value={newName}
              onChange={e => setNewName(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 bg-white rounded-lg border border-slate-300 outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 text-sm"
              required
            />
            <input
              type="password"
              placeholder="Senha de acesso"
              value={newPass}
              onChange={e => setNewPass(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2.5 bg-white rounded-lg border border-slate-300 outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 text-sm"
              required
            />
            {newRole === 'ENTREGADOR' && (
              <input
                type="tel"
                placeholder="Telefone / WhatsApp do entregador"
                value={newPhone}
                onChange={e => setNewPhone(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 bg-white rounded-lg border border-slate-300 outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 text-sm tabular-nums"
              />
            )}
            <div className="inline-flex w-full bg-slate-100 p-1 rounded-lg border border-slate-200">
              {(['ATENDENTE', 'GERENTE', 'ENTREGADOR'] as const).map(role => {
                const label = role === 'GERENTE' ? 'Gerente' : role === 'ENTREGADOR' ? 'Entregador' : 'Atendente';
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setNewRole(role)}
                    className={`flex-1 min-h-[38px] py-1.5 px-2 rounded-md font-medium text-xs transition-colors flex items-center justify-center gap-1.5 ${
                      newRole === role
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {role === 'GERENTE' ? <Crown size={13} /> : role === 'ENTREGADOR' ? <Truck size={13} /> : <Users size={13} />}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={isSaving}
                className="flex-1 min-h-[44px] py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="animate-spin" size={17} /> : (editingId ? <Save size={16} /> : <UserPlus size={16} />)}
                {editingId ? 'Salvar alterações' : 'Adicionar à equipe'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="min-h-[44px] px-4 bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 rounded-lg font-medium flex items-center justify-center transition-colors"
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </form>

          <div className="flex-1">
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-100">
              <h3 className="text-xs font-medium text-slate-500">
                Equipe cadastrada ({staff.length})
              </h3>
            </div>
            {loading ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="animate-spin text-slate-400" />
              </div>
            ) : staff.length === 0 ? (
              <p className="text-center py-10 text-slate-400 text-sm">Nenhum membro cadastrado.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {staff.map(member => (
                  <div key={member.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                        {member.role === 'GERENTE' ? <Crown size={16} /> : member.role === 'ENTREGADOR' ? <Truck size={16} /> : <Users size={16} />}
                      </div>
                      <div className="min-w-0">
                        <span className="font-medium text-slate-900 text-sm block truncate">{member.name}</span>
                        <span className="text-xs text-slate-500">
                          {member.role === 'GERENTE' ? 'Gerente' : member.role === 'ENTREGADOR' ? 'Entregador' : 'Atendente'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-slate-500 hidden sm:inline">
                          {member.role === 'ENTREGADOR' ? 'Taxa fixa' : 'Comissão'}
                        </span>
                        <div className="relative w-24">
                          {member.role === 'ENTREGADOR' && (
                            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">R$</span>
                          )}
                          <input
                            type="number"
                            min="0"
                            max={member.role === 'ENTREGADOR' ? "1000" : "100"}
                            step="0.1"
                            value={settings.waitstaffCommissions?.[member.id] || ''}
                            onChange={(e) => handleUpdateCommission(member.id, parseFloat(e.target.value) || 0)}
                            placeholder="0"
                            className={`w-full min-h-[36px] py-1 px-2 text-sm tabular-nums text-right bg-white border border-slate-300 rounded-lg outline-none focus:border-slate-500 ${member.role === 'ENTREGADOR' ? 'pl-7' : 'pr-6'}`}
                          />
                          {member.role !== 'ENTREGADOR' && (
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => handleEditStaff(member)}
                        aria-label="Editar colaborador"
                        className="w-9 h-9 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                        <Edit2 size={15} />
                      </button>
                      <button
                        onClick={() => handleDeleteStaff(member.id)}
                        aria-label="Remover colaborador"
                        className="w-9 h-9 flex items-center justify-center text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

const PermissionRow = ({ title, description, checked, onChange }: { title: string; description: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <div className="px-5 py-4 flex items-center justify-between gap-4">
    <div>
      <h3 className="font-medium text-slate-900 text-sm">{title}</h3>
      <p className="text-xs text-slate-500 mt-0.5 leading-snug">{description}</p>
    </div>
    <Switch checked={checked} onChange={onChange} />
  </div>
);

export default WaitstaffManagement;
