import React, { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { Customer } from '../types';
import { Users, Plus, Edit2, Trash2, Search, Loader2, Award, X } from 'lucide-react';
import { formatPhoneMask, getPhoneDetails } from '../lib/formatters';

export function CustomerManagement({ storeId }: { storeId?: string }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Partial<Customer> | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 400); // 400ms debounce
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (storeId) {
      fetchCustomers(debouncedSearchTerm);
    } else {
      setIsLoading(false);
    }
  }, [storeId, debouncedSearchTerm]);

  const fetchCustomers = async (term = '') => {
    if (!storeId) return;
    setIsLoading(true);
    try {
      let query = supabase
        .from('customers')
        .select('id, store_id, name, phone, cpf, address, referencePoint, points, isLoyaltyParticipant, createdAt')
        .eq('store_id', storeId);
      
      if (term.trim()) {
        const cleanTerm = term.trim();
        query = query.or(`name.ilike.%${cleanTerm}%,phone.ilike.%${cleanTerm}%,cpf.ilike.%${cleanTerm}%`);
      }
      
      query = query.order('name');
      
      if (!term.trim()) {
        query = query.limit(50);
      } else {
        query = query.limit(100);
      }
      
      const { data, error } = await query;
      
      if (error) throw error;
      setCustomers(data || []);
    } catch (err) {
      console.error('Error fetching customers:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer || !storeId) return;
    setIsSaving(true);

    try {
      const { id, ...rest } = editingCustomer;
      const customerData = {
        name: rest.name || '',
        phone: rest.phone || '',
        cpf: rest.cpf || '',
        address: rest.address || '',
        referencePoint: rest.referencePoint || '',
        points: rest.points || 0,
        isLoyaltyParticipant: rest.isLoyaltyParticipant !== false,
        store_id: storeId,
        createdAt: rest.createdAt || Date.now()
      };

      if (id) {
        const { error } = await supabase
          .from('customers')
          .eq('id', id)
          .update(customerData);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('customers')
          .insert([customerData]);
        if (error) throw error;
      }

      await fetchCustomers(debouncedSearchTerm);
      setIsModalOpen(false);
      setEditingCustomer(null);
    } catch (err: any) {
      console.error('Error saving customer:', err);
      alert('Erro ao salvar cliente: ' + (err.message || 'Erro desconhecido'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Tem certeza que deseja excluir este cliente?')) return;
    
    try {
      const { error } = await supabase
        .from('customers')
        .eq('id', id)
        .delete();
      
      if (error) throw error;
      await fetchCustomers(debouncedSearchTerm);
    } catch (err) {
      console.error('Error deleting customer:', err);
      alert('Erro ao excluir cliente.');
    }
  };

  const handleClearAllCashback = async () => {
    if (!storeId) return;
    if (!confirm('Tem certeza que deseja ZERAR o cashback de TODOS os clientes? Esta ação não pode ser desfeita.')) return;
    
    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('customers')
        .eq('store_id', storeId)
        .gt('points', 0)
        .update({ points: 0 });
      
      if (error) throw error;
      await fetchCustomers(debouncedSearchTerm);
      alert('Cashback de todos os clientes foi zerado com sucesso.');
    } catch (err: any) {
      console.error('Error clearing all cashback:', err);
      alert('Erro ao zerar cashback: ' + (err.message || 'Erro desconhecido'));
    } finally {
      setIsSaving(false);
    }
  };

  const filteredCustomers = customers;

  return (
    <div className="space-y-5 max-w-6xl mx-auto text-slate-900">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Clientes</h1>
          <p className="text-slate-500 text-sm mt-0.5">Cadastro de clientes e saldo de cashback.</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <button
            onClick={handleClearAllCashback}
            disabled={isSaving || customers.length === 0}
            className="min-h-[42px] bg-white border border-slate-200 text-slate-700 hover:bg-red-50 hover:border-red-200 hover:text-red-700 px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors text-sm font-medium w-full sm:w-auto disabled:opacity-40"
          >
            <Trash2 size={16} />
            Zerar cashback
          </button>
          <button
            onClick={() => {
              setEditingCustomer({ name: '', phone: '', points: 0, isLoyaltyParticipant: true });
              setIsModalOpen(true);
            }}
            className="min-h-[42px] bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors text-sm font-medium w-full sm:w-auto"
          >
            <Plus size={16} />
            Novo cliente
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="p-4 border-b border-slate-200">
          <div className="relative max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
            <input
              type="text"
              placeholder="Buscar por nome, telefone ou CPF..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-white border border-slate-300 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none transition-colors"
            />
          </div>
          {searchTerm.trim() === '' && customers.length >= 50 && (
            <p className="text-xs text-slate-500 mt-2">
              Mostrando os primeiros 50 clientes. Use a busca para encontrar outros cadastros.
            </p>
          )}
        </div>

        {isLoading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="animate-spin text-slate-400" size={28} />
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className="py-16 px-4 text-center">
            <p className="text-sm font-medium text-slate-700">Nenhum cliente encontrado</p>
            <p className="text-xs text-slate-500 mt-1">Cadastre um novo cliente ou ajuste o termo de busca.</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredCustomers.map(customer => (
                <div key={customer.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-semibold text-slate-900 text-sm truncate">{customer.name || 'Sem nome'}</h3>
                      <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                        {customer.phone || 'Sem telefone'}
                        {customer.cpf ? ` · CPF ${customer.cpf}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => {
                          setEditingCustomer(customer);
                          setIsModalOpen(true);
                        }}
                        aria-label="Editar cliente"
                        className="w-10 h-10 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        onClick={() => handleDelete(customer.id)}
                        aria-label="Excluir cliente"
                        className="w-10 h-10 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  {customer.address && (
                    <p className="text-xs text-slate-600 leading-snug">{customer.address}</p>
                  )}
                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-slate-600 tabular-nums">
                      Cashback <strong className="text-slate-900 font-semibold">R$ {(customer.points || 0).toFixed(2)}</strong>
                    </span>
                    <span className={`font-medium ${customer.isLoyaltyParticipant !== false ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {customer.isLoyaltyParticipant !== false ? 'Fidelidade ativa' : 'Fidelidade inativa'}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto max-h-[600px] overflow-y-auto custom-scrollbar">
              <table className="w-full text-left border-collapse relative">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-slate-500 text-xs">
                    <th className="py-3 px-4 font-medium">Nome</th>
                    <th className="py-3 px-4 font-medium">Telefone</th>
                    <th className="py-3 px-4 font-medium">CPF</th>
                    <th className="py-3 px-4 font-medium">Endereço</th>
                    <th className="py-3 px-4 font-medium text-right">Cashback</th>
                    <th className="py-3 px-4 font-medium text-center">Fidelidade</th>
                    <th className="py-3 px-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredCustomers.map(customer => (
                    <tr key={customer.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900">{customer.name || '-'}</td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">{customer.phone || '-'}</td>
                      <td className="py-3 px-4 text-slate-600 tabular-nums">{customer.cpf || '-'}</td>
                      <td className="py-3 px-4 text-slate-600 truncate max-w-[180px]" title={customer.address || ''}>{customer.address || '-'}</td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-900 tabular-nums">
                        R$ {(customer.points || 0).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center text-xs font-medium">
                        <span className={customer.isLoyaltyParticipant !== false ? 'text-emerald-700' : 'text-slate-400'}>
                          {customer.isLoyaltyParticipant !== false ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex justify-end gap-1">
                          <button
                            onClick={() => {
                              setEditingCustomer(customer);
                              setIsModalOpen(true);
                            }}
                            title="Editar"
                            className="w-9 h-9 flex items-center justify-center text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            onClick={() => handleDelete(customer.id)}
                            title="Excluir"
                            className="w-9 h-9 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-xl w-full max-w-md max-h-[92vh] overflow-y-auto animate-sheet-up sm:animate-scale-up">
            <div className="px-5 py-4 border-b border-slate-200 flex justify-between items-center sticky top-0 bg-white">
              <h2 className="font-semibold text-slate-900 text-base">
                {editingCustomer?.id ? 'Editar cliente' : 'Novo cliente'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-9 h-9 flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nome</label>
                <input
                  type="text"
                  required
                  value={editingCustomer?.name || ''}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none"
                  placeholder="Nome do cliente"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Telefone</label>
                <input
                  type="tel"
                  required
                  value={editingCustomer?.phone || ''}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, phone: formatPhoneMask(e.target.value) }))}
                  onBlur={e => {
                    const { with55Formatted, cleanLocalDigits } = getPhoneDetails(e.target.value);
                    if (cleanLocalDigits.length >= 10) {
                      setEditingCustomer(prev => ({ ...prev, phone: with55Formatted }));
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm tabular-nums focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none"
                  placeholder="+55 (00) 00000-0000"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">CPF</label>
                <input
                  type="text"
                  value={editingCustomer?.cpf || ''}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, cpf: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm tabular-nums focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none"
                  placeholder="000.000.000-00"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Endereço</label>
                <input
                  type="text"
                  value={editingCustomer?.address || ''}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none"
                  placeholder="Rua, número e bairro"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ponto de referência</label>
                <input
                  type="text"
                  value={editingCustomer?.referencePoint || ''}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, referencePoint: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none"
                  placeholder="Próximo a..."
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cashback acumulado (R$)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editingCustomer?.points || 0}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, points: parseFloat(e.target.value) || 0 }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-lg text-sm tabular-nums focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500 outline-none"
                />
              </div>

              <label htmlFor="isLoyaltyParticipant" className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  id="isLoyaltyParticipant"
                  checked={editingCustomer?.isLoyaltyParticipant !== false}
                  onChange={e => setEditingCustomer(prev => ({ ...prev, isLoyaltyParticipant: e.target.checked }))}
                  className="w-4 h-4 accent-slate-900 rounded border-slate-300"
                />
                <span className="text-sm text-slate-700">Participa do programa de cashback</span>
              </label>

              <div className="pt-3 flex gap-2.5 pb-safe">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 min-h-[44px] px-4 py-2.5 border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 font-medium text-sm transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 min-h-[44px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-medium text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isSaving ? <Loader2 className="animate-spin" size={18} /> : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
