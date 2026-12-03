import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Search,
  Pencil,
  Trash2,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle,
  AlertTriangle
} from 'lucide-react';
import { supabase, isSupabaseConfigured, createIsolatedAuthClient } from '../../services/supabase';
import { useAuth } from '../../context/AuthContext';

export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  phone?: string;
  active: boolean;
  createdAt?: string;
}

const ADMINS_STORAGE_KEY = 'am_laudos_admins_v1';

interface AdminsTabProps {
  onCountChange?: (count: number) => void;
}

export const AdminsTab: React.FC<AdminsTabProps> = ({ onCountChange }) => {
  const { currentUser, role } = useAuth();
  const isAdminUser = role === 'ADMIN';

  const [admins, setAdmins] = useState<AdminAccount[]>(() => {
    try {
      const saved = localStorage.getItem(ADMINS_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [];
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Modal: Novo Administrador
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);
  const [newError, setNewError] = useState('');

  // Modal: Editar Administrador / Alterar Senha
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<AdminAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  // Modal: Excluir Administrador
  const [deleteTarget, setDeleteTarget] = useState<{
    admin: AdminAccount;
    canDelete: boolean;
    reason?: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const persistAdmins = useCallback((list: AdminAccount[]) => {
    setAdmins(list);
    if (onCountChange) onCountChange(list.length);
    try {
      localStorage.setItem(ADMINS_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }, [onCountChange]);

  const showToast = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 5000);
  };

  // Carregar lista de administradores do Supabase
  const fetchAdmins = useCallback(async (showNotification = false) => {
    if (!isSupabaseConfigured || !supabase) return;
    setIsRefreshing(true);

    try {
      const savedCache: AdminAccount[] = (() => {
        try {
          return JSON.parse(localStorage.getItem(ADMINS_STORAGE_KEY) || '[]');
        } catch {
          return [];
        }
      })();

      // 1. Tentar RPC admin_listar_administradores (traz e-mail real direto de auth.users)
      let loadedList: AdminAccount[] | null = null;
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('admin_listar_administradores');
        if (!rpcErr && Array.isArray(rpcData)) {
          loadedList = rpcData.map((row: any) => ({
            id: row.id,
            name: row.nome_completo || 'Administrador',
            email: (row.email || '').toLowerCase(),
            phone: row.telefone || undefined,
            active: row.ativo !== false,
            createdAt: row.created_at
          }));
        }
      } catch {
        // Fallback abaixo caso a RPC ainda não tenha sido executada
      }

      // 2. Fallback: consultar tabela public.perfis com tipo = 'ADMIN'
      if (!loadedList) {
        const { data, error } = await supabase
          .from('perfis')
          .select('id, nome_completo, tipo, telefone, ativo, created_at')
          .eq('tipo', 'ADMIN')
          .order('nome_completo', { ascending: true });

        if (!error && data) {
          loadedList = data.map((p: any) => {
            const cached = savedCache.find(c => c.id === p.id);
            let resolvedEmail = cached?.email || '';
            if (!resolvedEmail && currentUser && currentUser.id === p.id) {
              resolvedEmail = currentUser.email;
            }
            if (!resolvedEmail && p.nome_completo?.toLowerCase().includes('g2autodev')) {
              resolvedEmail = 'g2autodev@gmail.com';
            }
            return {
              id: p.id,
              name: p.nome_completo || 'Administrador',
              email: resolvedEmail,
              phone: p.telefone || cached?.phone,
              active: p.ativo !== false,
              createdAt: p.created_at
            };
          });
        }
      }

      if (loadedList) {
        // Garantir que o admin logado esteja presente
        if (currentUser && role === 'ADMIN' && !loadedList.some(a => a.id === currentUser.id)) {
          loadedList.unshift({
            id: currentUser.id,
            name: currentUser.name,
            email: currentUser.email,
            phone: currentUser.phone,
            active: true
          });
        }
        persistAdmins(loadedList);
        if (showNotification) {
          showToast(`Lista atualizada! ${loadedList.length} administrador(es) sincronizado(s).`);
        }
      }
    } catch (err) {
      console.warn('Erro ao carregar administradores:', err);
    } finally {
      setIsRefreshing(false);
    }
  }, [currentUser, role, persistAdmins]);

  useEffect(() => {
    fetchAdmins(false);
  }, [fetchAdmins]);

  // Cadastrar novo Administrador
  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUser) return;

    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();
    const cleanPassword = newPassword.trim();
    const cleanPhone = newPhone.trim();

    if (!cleanName || !cleanEmail || !cleanPassword) {
      setNewError('Preencha nome, e-mail e senha para cadastrar o administrador.');
      return;
    }

    if (cleanPassword.length < 6) {
      setNewError('A senha deve conter no mínimo 6 caracteres.');
      return;
    }

    setNewError('');
    setIsSubmittingNew(true);

    let createdId = `adm-${Date.now()}`;

    if (isSupabaseConfigured && supabase) {
      try {
        let userCreated = false;

        // 1. Criar via RPC admin_salvar_usuario (confirmação imediata + GoTrue identities)
        try {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('admin_salvar_usuario', {
            p_email: cleanEmail,
            p_senha: cleanPassword,
            p_nome: cleanName,
            p_tipo: 'ADMIN'
          });

          if (!rpcErr && rpcData && (rpcData as any)?.success) {
            userCreated = true;
            if ((rpcData as any).user_id) {
              createdId = (rpcData as any).user_id;
            }
          } else if (rpcData && (rpcData as any)?.error) {
            setIsSubmittingNew(false);
            setNewError((rpcData as any).error);
            return;
          }
        } catch (rpcCatch) {
          console.warn('Tentando fallback de criação de administrador:', rpcCatch);
        }

        // 2. Fallback: signUp em cliente isolado
        if (!userCreated) {
          const authClient = createIsolatedAuthClient();
          const { data: authData, error: authErr } = await authClient.auth.signUp({
            email: cleanEmail,
            password: cleanPassword,
            options: {
              data: {
                nome_completo: cleanName,
                tipo: 'ADMIN',
                telefone: cleanPhone || undefined
              }
            }
          });

          if (authErr) {
            setIsSubmittingNew(false);
            const isAlready =
              authErr.message?.toLowerCase().includes('already registered') ||
              (authErr as any)?.status === 422;
            setNewError(
              isAlready
                ? `O e-mail "${cleanEmail}" já está cadastrado no sistema.`
                : `Falha ao criar administrador: ${authErr.message}`
            );
            return;
          }

          if (authData?.user) {
            createdId = authData.user.id;
            await supabase.from('perfis').upsert({
              id: createdId,
              nome_completo: cleanName,
              tipo: 'ADMIN',
              telefone: cleanPhone || undefined,
              ativo: true
            });
          }
        } else if (cleanPhone && createdId.length === 36) {
          // Atualizar telefone no perfil criado pela RPC
          await supabase
            .from('perfis')
            .update({ telefone: cleanPhone })
            .eq('id', createdId);
        }
      } catch (err: any) {
        console.warn('Erro ao criar administrador:', err);
        setIsSubmittingNew(false);
        setNewError(err?.message || 'Erro de conexão ao cadastrar administrador.');
        return;
      }
    }

    const createdAdmin: AdminAccount = {
      id: createdId,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone || undefined,
      active: true,
      createdAt: new Date().toISOString()
    };

    const nextList = [
      createdAdmin,
      ...admins.filter(a => a.id !== createdId && a.email.toLowerCase() !== cleanEmail)
    ];
    persistAdmins(nextList);

    setNewName('');
    setNewEmail('');
    setNewPassword('');
    setNewPhone('');
    setShowNewPassword(false);
    setIsSubmittingNew(false);
    setIsNewModalOpen(false);
    showToast(`Administrador "${cleanName}" (${cleanEmail}) cadastrado com acesso imediato!`);
  };

  // Abrir modal de edição / alteração de senha
  const handleOpenEdit = (admin: AdminAccount) => {
    if (!isAdminUser) return;
    setEditingAdmin(admin);
    setEditName(admin.name);
    setEditEmail(admin.email || '');
    setEditPhone(admin.phone || '');
    setEditActive(admin.active !== false);
    setEditNewPassword('');
    setShowEditPassword(false);
    setEditError('');
    setIsEditModalOpen(true);
  };

  // Salvar edição e/ou nova senha do Administrador
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAdmin || !isAdminUser) return;

    const cleanName = editName.trim();
    const cleanEmail = editEmail.trim().toLowerCase();
    const cleanPhone = editPhone.trim();
    const trimmedPass = editNewPassword.trim();

    if (!cleanName) {
      setEditError('O nome do administrador é obrigatório.');
      return;
    }

    if (trimmedPass && trimmedPass.length < 6) {
      setEditError('A nova senha deve conter no mínimo 6 caracteres.');
      return;
    }

    if (trimmedPass && !cleanEmail) {
      setEditError('Informe o e-mail de acesso deste administrador para poder redefinir a senha.');
      return;
    }

    setEditError('');
    setIsSubmittingEdit(true);

    let passwordUpdated = false;

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase
          .from('perfis')
          .update({
            nome_completo: cleanName,
            telefone: cleanPhone || null,
            ativo: editActive
          })
          .eq('id', editingAdmin.id);

        if (trimmedPass && cleanEmail) {
          // 1. Atualizar senha via admin_salvar_usuario
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('admin_salvar_usuario', {
            p_email: cleanEmail,
            p_senha: trimmedPass,
            p_nome: cleanName,
            p_tipo: 'ADMIN'
          });

          if (!rpcErr && rpcRes && (rpcRes as any)?.success) {
            passwordUpdated = true;
          } else {
            // 2. Fallback: admin_alterar_senha_usuario
            const { data: altRes, error: altErr } = await supabase.rpc('admin_alterar_senha_usuario', {
              email_usuario: cleanEmail,
              nova_senha: trimmedPass
            });

            if (!altErr && altRes && (altRes as any)?.success) {
              passwordUpdated = true;
            } else {
              setIsSubmittingEdit(false);
              setEditError(
                (altRes as any)?.error ||
                (rpcRes as any)?.error ||
                'Não foi possível atualizar a senha no Supabase. Verifique se o e-mail está correto.'
              );
              return;
            }
          }
        }
      } catch (err: any) {
        console.warn('Erro ao atualizar administrador:', err);
        setIsSubmittingEdit(false);
        setEditError(err?.message || 'Erro ao salvar alterações no Supabase.');
        return;
      }
    }

    const updated: AdminAccount = {
      ...editingAdmin,
      name: cleanName,
      email: cleanEmail || editingAdmin.email,
      phone: cleanPhone || undefined,
      active: editActive
    };

    persistAdmins(admins.map(a => (a.id === updated.id ? updated : a)));

    setIsSubmittingEdit(false);
    setIsEditModalOpen(false);
    setEditingAdmin(null);
    showToast(
      passwordUpdated
        ? `Dados e senha de acesso do administrador "${updated.name}" atualizados com sucesso!`
        : `Dados do administrador "${updated.name}" atualizados com sucesso!`
    );
  };

  // Solicitar exclusão de Administrador (com proteções de segurança)
  const handleRequestDelete = (admin: AdminAccount) => {
    if (!isAdminUser) return;
    setDeleteError('');

    const isSelf = currentUser?.id === admin.id || (currentUser?.email && admin.email && currentUser.email.toLowerCase() === admin.email.toLowerCase());
    const isMaster = admin.email?.toLowerCase() === 'g2autodev@gmail.com' || admin.name?.toLowerCase() === 'g2autodev';
    const isLastAdmin = admins.length <= 1;

    if (isMaster) {
      setDeleteTarget({
        admin,
        canDelete: false,
        reason: 'O Administrador Master principal do sistema não pode ser excluído para evitar perda de acesso de governança.'
      });
      return;
    }

    if (isSelf) {
      setDeleteTarget({
        admin,
        canDelete: false,
        reason: 'Você não pode excluir o seu próprio usuário enquanto está logado nele. Entre com outro administrador se precisar remover esta conta.'
      });
      return;
    }

    if (isLastAdmin) {
      setDeleteTarget({
        admin,
        canDelete: false,
        reason: 'Não é possível excluir o único administrador cadastrado no sistema.'
      });
      return;
    }

    setDeleteTarget({
      admin,
      canDelete: true
    });
  };

  // Confirmar exclusão do Administrador
  const handleConfirmDelete = async () => {
    if (!deleteTarget || !deleteTarget.canDelete || !isAdminUser) return;

    setIsDeleting(true);
    setDeleteError('');
    const targetId = deleteTarget.admin.id;

    if (isSupabaseConfigured && supabase) {
      try {
        let deletedViaRpc = false;
        try {
          const { data: rpcRes, error: rpcErr } = await supabase.rpc('admin_excluir_administrador', {
            p_user_id: targetId
          });
          if (!rpcErr && rpcRes) {
            if ((rpcRes as any).success) {
              deletedViaRpc = true;
            } else if ((rpcRes as any).error) {
              setIsDeleting(false);
              setDeleteError((rpcRes as any).error);
              return;
            }
          }
        } catch {
          // Fallback abaixo caso a RPC não exista
        }

        if (!deletedViaRpc) {
          const { error: delErr } = await supabase.from('perfis').delete().eq('id', targetId);
          if (delErr) {
            setIsDeleting(false);
            setDeleteError(`Erro ao remover perfil no Supabase: ${delErr.message}`);
            return;
          }
        }
      } catch (err: any) {
        setIsDeleting(false);
        setDeleteError(err?.message || 'Erro de conexão ao excluir administrador.');
        return;
      }
    }

    const nextList = admins.filter(a => a.id !== targetId);
    persistAdmins(nextList);
    setIsDeleting(false);
    setDeleteTarget(null);
    showToast(`Administrador "${deleteTarget.admin.name}" removido com sucesso.`);
  };

  const filteredAdmins = admins.filter(a => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      a.name.toLowerCase().includes(q) ||
      (a.email && a.email.toLowerCase().includes(q)) ||
      (a.phone && a.phone.toLowerCase().includes(q))
    );
  });

  return (
    <>
      <div className="table-card animate-fade-in">
        {successMessage && (
          <div
            style={{
              backgroundColor: '#ecfdf5',
              border: '1px solid #a7f3d0',
              color: '#065f46',
              padding: '0.75rem 1.25rem',
              borderRadius: '8px',
              margin: '1rem 1.25rem 0 1.25rem',
              fontSize: '0.875rem',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem'
            }}
          >
            <CheckCircle size={16} />
            <span>{successMessage}</span>
          </div>
        )}

        <div className="table-header-toolbar">
          <div className="search-input-wrap">
            <Search size={18} className="search-icon" />
            <input
              type="text"
              placeholder="Buscar administrador por nome, e-mail ou telefone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => fetchAdmins(true)}
              disabled={isRefreshing}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <RefreshCw size={16} className={isRefreshing ? 'spin' : ''} />
              <span>{isRefreshing ? 'Atualizando...' : 'Atualizar Lista'}</span>
            </button>

            {isAdminUser && (
              <button
                type="button"
                className="btn-new-clinic"
                onClick={() => {
                  setNewError('');
                  setIsNewModalOpen(true);
                }}
              >
                <UserPlus size={18} />
                <span>Novo Administrador</span>
              </button>
            )}
          </div>
        </div>

        <div className="table-responsive">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Administrador</th>
                <th>E-mail de Acesso</th>
                <th>Telefone / Contato</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredAdmins.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                    Nenhum administrador encontrado.
                  </td>
                </tr>
              ) : (
                filteredAdmins.map(admin => {
                  const isCurrent = currentUser?.id === admin.id;
                  const isMaster =
                    admin.email?.toLowerCase() === 'g2autodev@gmail.com' ||
                    admin.name?.toLowerCase() === 'g2autodev';
                  const cannotDelete = isCurrent || isMaster || admins.length <= 1;

                  return (
                    <tr key={admin.id}>
                      <td>
                        <div className="clinic-name-cell">
                          <ShieldCheck size={16} className="text-primary" />
                          <strong>{admin.name}</strong>
                          {isMaster && (
                            <span
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                backgroundColor: '#eff6ff',
                                color: '#1d4ed8',
                                border: '1px solid #bfdbfe',
                                padding: '0.1rem 0.45rem',
                                borderRadius: '999px',
                                marginLeft: '0.35rem'
                              }}
                            >
                              Master
                            </span>
                          )}
                          {isCurrent && (
                            <span
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                backgroundColor: '#f0fdf4',
                                color: '#15803d',
                                border: '1px solid #bbf7d0',
                                padding: '0.1rem 0.45rem',
                                borderRadius: '999px',
                                marginLeft: '0.25rem'
                              }}
                            >
                              Você
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        {admin.email ? (
                          <code>{admin.email}</code>
                        ) : (
                          <span style={{ color: '#94a3b8', fontSize: '0.82rem' }}>
                            Informe ao editar para alterar senha
                          </span>
                        )}
                      </td>
                      <td>{admin.phone || '-'}</td>
                      <td>
                        {admin.active !== false ? (
                          <span className="badge-status-ready">
                            <CheckCircle size={12} /> Ativo
                          </span>
                        ) : (
                          <span className="badge-status-waiting">Inativo</span>
                        )}
                      </td>
                      <td>
                        <div className="table-actions-cell">
                          <button
                            type="button"
                            className="btn-table-edit"
                            onClick={() => handleOpenEdit(admin)}
                            title="Editar dados ou redefinir senha do administrador"
                          >
                            <Pencil size={14} />
                            <span>Editar / Senha</span>
                          </button>

                          <button
                            type="button"
                            className={`btn-table-delete ${cannotDelete ? 'blocked' : ''}`}
                            onClick={() => handleRequestDelete(admin)}
                            title={
                              isMaster
                                ? 'O Administrador Master não pode ser excluído'
                                : isCurrent
                                  ? 'Não é possível excluir a sua própria conta ativa'
                                  : 'Excluir usuário administrador'
                            }
                          >
                            <Trash2 size={14} />
                            <span>Excluir</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Cadastrar Novo Administrador */}
      {isNewModalOpen && (
        <div className="modal-backdrop animate-fade-in">
          <div className="modal-dialog" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div className="modal-title-wrap">
                <ShieldCheck size={22} className="text-primary" />
                <h3>Cadastrar Novo Administrador (ADM)</h3>
              </div>
              <button className="btn-close" onClick={() => setIsNewModalOpen(false)}>×</button>
            </div>

            <form onSubmit={handleCreateAdmin} className="modal-body-form">
              {newError && (
                <div className="login-error-banner animate-fade-in" style={{ marginBottom: '1rem' }}>
                  {newError}
                </div>
              )}

              <div className="form-group">
                <label>Nome Completo *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Carlos Eduardo Silva"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="form-control"
                />
              </div>

              <div className="form-group">
                <label>E-mail de Acesso (Login) *</label>
                <input
                  type="email"
                  required
                  placeholder="Ex: carlos.adm@amlaudos.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="form-control"
                />
              </div>

              <div className="form-group">
                <label>Senha Inicial de Acesso *</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder="Mínimo 6 caracteres"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="form-control"
                    style={{ paddingRight: '2.5rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(v => !v)}
                    style={{
                      position: 'absolute',
                      right: '0.7rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                    title={showNewPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label>Telefone / WhatsApp (opcional)</label>
                <input
                  type="text"
                  placeholder="Ex: (88) 99999-0000"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="form-control"
                />
              </div>

              <div
                style={{
                  backgroundColor: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  borderRadius: '8px',
                  padding: '0.75rem 0.9rem',
                  fontSize: '0.8rem',
                  color: '#1e40af',
                  lineHeight: 1.4
                }}
              >
                <strong>Privilégios de Administrador:</strong> Este usuário terá acesso total ao Painel de Gestão (clínicas, médicos, administradores, monitor global e exclusão de laudos).
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setIsNewModalOpen(false)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingNew}
                  className="btn-primary-action"
                >
                  {isSubmittingNew ? 'Cadastrando...' : 'Criar Administrador'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Editar Administrador & Redefinir Senha */}
      {isEditModalOpen && editingAdmin && (
        <div className="modal-backdrop animate-fade-in">
          <div className="modal-dialog" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div className="modal-title-wrap">
                <Pencil size={20} className="text-primary" />
                <h3>Editar Administrador</h3>
              </div>
              <button className="btn-close" onClick={() => setIsEditModalOpen(false)}>×</button>
            </div>

            <form onSubmit={handleSaveEdit} className="modal-body-form">
              {editError && (
                <div className="login-error-banner animate-fade-in" style={{ marginBottom: '1rem' }}>
                  {editError}
                </div>
              )}

              <div className="form-group">
                <label>Nome Completo *</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="form-control"
                />
              </div>

              <div className="form-group">
                <label>E-mail de Acesso (Login)</label>
                <input
                  type="email"
                  placeholder="E-mail cadastrado no login do administrador"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="form-control"
                />
              </div>

              <div className="form-row">
                <div className="form-group flex-1">
                  <label>Telefone / WhatsApp</label>
                  <input
                    type="text"
                    placeholder="(88) 99999-0000"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="form-control"
                  />
                </div>

                <div className="form-group" style={{ width: '140px' }}>
                  <label>Status</label>
                  <select
                    value={editActive ? 'ATIVO' : 'INATIVO'}
                    onChange={(e) => setEditActive(e.target.value === 'ATIVO')}
                    className="form-control"
                  >
                    <option value="ATIVO">Ativo</option>
                    <option value="INATIVO">Inativo</option>
                  </select>
                </div>
              </div>

              {/* Bloco dedicado de Redefinição de Senha */}
              <div
                style={{
                  backgroundColor: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  padding: '0.9rem 1rem',
                  marginTop: '0.25rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.5rem', color: '#0f172a', fontWeight: 600, fontSize: '0.875rem' }}>
                  <KeyRound size={16} className="text-primary" />
                  <span>Alterar Senha de Acesso (Opcional)</span>
                </div>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showEditPassword ? 'text' : 'password'}
                    placeholder="Deixe em branco para manter a senha atual..."
                    value={editNewPassword}
                    onChange={(e) => setEditNewPassword(e.target.value)}
                    className="form-control"
                    style={{ paddingRight: '2.5rem' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowEditPassword(v => !v)}
                    style={{
                      position: 'absolute',
                      right: '0.7rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                    title={showEditPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showEditPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                <small style={{ color: '#64748b', fontSize: '0.75rem', display: 'block', marginTop: '0.35rem' }}>
                  Informe no mínimo 6 caracteres caso queira redefinir a senha deste administrador.
                </small>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setIsEditModalOpen(false)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  className="btn-primary-action"
                >
                  {isSubmittingEdit ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmação / Bloqueio de Exclusão de Administrador */}
      {deleteTarget && (
        <div className="modal-backdrop animate-fade-in">
          <div className="modal-dialog" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <div className="modal-title-wrap">
                {deleteTarget.canDelete ? (
                  <Trash2 size={22} style={{ color: '#dc2626' }} />
                ) : (
                  <AlertTriangle size={22} style={{ color: '#d97706' }} />
                )}
                <h3>
                  {deleteTarget.canDelete
                    ? 'Confirmar Exclusão de Administrador'
                    : 'Exclusão Não Permitida'}
                </h3>
              </div>
              <button className="btn-close" onClick={() => setDeleteTarget(null)}>×</button>
            </div>

            <div className="modal-body-form" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {!deleteTarget.canDelete ? (
                <>
                  <div
                    style={{
                      backgroundColor: '#fffbeb',
                      border: '1px solid #fde68a',
                      borderRadius: '8px',
                      padding: '1rem',
                      color: '#92400e',
                      fontSize: '0.875rem',
                      lineHeight: 1.45
                    }}
                  >
                    {deleteTarget.reason}
                  </div>
                  <div className="modal-footer" style={{ padding: 0 }}>
                    <button
                      type="button"
                      className="btn-primary-action"
                      style={{ width: '100%' }}
                      onClick={() => setDeleteTarget(null)}
                    >
                      Entendido
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div
                    style={{
                      backgroundColor: '#fef2f2',
                      border: '1px solid #fecaca',
                      borderRadius: '8px',
                      padding: '1rem',
                      color: '#991b1b',
                      fontSize: '0.875rem',
                      lineHeight: 1.45
                    }}
                  >
                    Tem certeza que deseja excluir o administrador <strong>{deleteTarget.admin.name}</strong>
                    {deleteTarget.admin.email ? ` (${deleteTarget.admin.email})` : ''}?
                  </div>

                  <p style={{ fontSize: '0.825rem', color: '#64748b', margin: 0, lineHeight: 1.4 }}>
                    Esta ação removerá o perfil administrativo e impedirá o acesso desta conta ao painel de governança.
                  </p>

                  {deleteError && (
                    <div className="login-error-banner animate-fade-in" style={{ margin: 0 }}>
                      {deleteError}
                    </div>
                  )}

                  <div className="modal-footer" style={{ padding: 0 }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setDeleteTarget(null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      className="btn-primary-action"
                      style={{ backgroundColor: '#dc2626', borderColor: '#b91c1c' }}
                      onClick={handleConfirmDelete}
                    >
                      {isDeleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
